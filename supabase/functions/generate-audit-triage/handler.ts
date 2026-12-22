/**
 * generate-audit-triage (LEAP-011): the written read of a scorecard result.
 * POST { action, ... }, an admin at aal2 only:
 *
 *   generate { result_id }                  draft one. Emails nothing.
 *   save     { draft_id, version, content } store an edit
 *   approve  { draft_id, version, content } store it, then send it, once
 *   discard  { draft_id }                   delete a draft that wasn't sent
 *   decline  { request_id }                 they don't want one after all
 *
 * Only a request with triage_consent may get one; everyone else was promised a
 * single email. Approving is a compare-and-set on status and version, so two
 * clicks, or an edit made in another tab, can't send twice or send text nobody
 * read. What follows the claim:
 *
 *   accepted          -> sent
 *   certainly refused -> draft again, with the reason
 *   no clear answer   -> stays approved. It may have arrived, so never resent.
 *
 * No remote imports; index.ts passes in everything live.
 */
import {
  blockingTerms,
  filterDraft,
  parseEdited,
  triageEmail,
  triagePrompt,
  type TriageContent,
} from '../_shared/audit-triage.ts';
import { getCorsHeaders, handleCors } from '../_shared/cors.ts';
import {
  EmailRefused,
  SEND_TIMEOUT_MS,
  withTimeout,
  type LeadDb,
  type LeadDeps,
} from '../_shared/leads.ts';
import { createEdgeFunctionLogger } from '../_shared/production-logger.ts';
import { checkRateLimit, createRateLimitResponse } from '../_shared/rate-limiter.ts';
import { parseAnswers } from '../_shared/scorecard.ts';

const baseLogger = createEdgeFunctionLogger('generate-audit-triage');

const RATE_LIMIT = {
  windowMs: 10 * 60 * 1000,
  maxRequests: 60,
  burstAllowance: 0,
  keyPrefix: 'audit-triage',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESULTS = 'crm_audit_results';
const REQUESTS = 'crm_audit_report_requests';
const DRAFTS = 'audit_triage_drafts';
const UNIQUE_VIOLATION = '23505';

const ACTIONS = ['generate', 'save', 'approve', 'discard', 'decline'] as const;
type Action = (typeof ACTIONS)[number];

export interface TriageDeps {
  db: LeadDb;
  sendEmail: LeadDeps['sendEmail'];
  authorize(
    req: Request,
    cors: Record<string, string>
  ): Promise<{ ok: boolean; response?: Response; userId?: string }>;
  /** The only call to an AI provider. `json` is whatever the model answered. */
  askModel(prompt: {
    system: string;
    user: string;
  }): Promise<{ json: unknown; provider: string; model: string }>;
  postalAddress: string;
  now(): Date;
}

interface Log {
  error(message: string, error?: unknown): void;
}

/** An answer for the admin, as opposed to a fault. */
class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

function must<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

const uuid = (value: unknown, name: string): string => {
  if (typeof value === 'string' && UUID.test(value)) return value;
  throw new Refusal(400, `${name} must be a uuid`);
};

async function answersOf(db: LeadDb, resultId: string) {
  const row = must(await db.from(RESULTS).select('answers').eq('id', resultId).maybeSingle()) as {
    answers: unknown;
  } | null;
  const answers = parseAnswers(row?.answers);
  if (!answers)
    throw new Refusal(404, 'No such result, or its answers no longer fit the scorecard');
  return answers;
}

async function generate({ db, askModel }: TriageDeps, resultId: string, log: Log) {
  const answers = await answersOf(db, resultId);
  const requests = must(
    await db
      .from(REQUESTS)
      .select('id, email')
      .eq('result_id', resultId)
      .neq('status', 'failed')
      .not('triage_consent', 'is', null)
      .order('created_at', { ascending: true })
  ) as { id: string; email: string }[];
  if (requests.length === 0) {
    throw new Refusal(409, 'Nobody asked for a written read of this result');
  }
  const drafted = new Set(
    (
      must(await db.from(DRAFTS).select('report_request_id').eq('result_id', resultId)) as {
        report_request_id: string;
      }[]
    ).map((row) => row.report_request_id)
  );
  // Asking twice from one address is still one read: only its first request
  // ever gets a draft. The unique index on report_request_id settles a race.
  const next = requests.find(
    ({ id, email }, index) =>
      !drafted.has(id) && requests.findIndex((other) => other.email === email) === index
  );
  if (!next) throw new Refusal(409, 'This result already has a draft');

  const { provider, model, content, dropped } = await askModel(triagePrompt(answers))
    .then((reply) => ({ ...reply, ...filterDraft(reply.json, answers) }))
    .catch((error) => {
      log.error('No usable draft from the model', error);
      throw new Refusal(502, 'The AI model gave no usable draft. Try again.');
    });
  const { data, error } = await db
    .from(DRAFTS)
    .insert({ result_id: resultId, report_request_id: next.id, content, dropped, provider, model })
    .select('*')
    .single();
  if (error?.code === UNIQUE_VIOLATION) throw new Refusal(409, 'This result already has a draft');
  return must({ data, error });
}

/** The draft, its answers and the edit, once all three hold up. */
async function readEdit({ db }: TriageDeps, body: Record<string, unknown>) {
  const id = uuid(body.draft_id, 'draft_id');
  if (!Number.isInteger(body.version)) throw new Refusal(400, 'version must be a whole number');
  const draft = must(
    await db.from(DRAFTS).select('id, result_id, report_request_id').eq('id', id).maybeSingle()
  ) as { id: string; result_id: string; report_request_id: string } | null;
  if (!draft) throw new Refusal(404, 'That draft no longer exists');
  const answers = await answersOf(db, draft.result_id);
  const edited = parseEdited(body.content, answers);
  if ('error' in edited) throw new Refusal(400, edited.error);
  return { draft, version: body.version as number, answers, content: edited.content };
}

/** Writes over exactly the version the caller read, and only while a draft. */
async function replaceDraft(
  db: LeadDb,
  id: string,
  version: number,
  values: { content: TriageContent } & Record<string, unknown>
) {
  const rows = must(
    await db
      .from(DRAFTS)
      .update({ ...values, version: version + 1 })
      .eq('id', id)
      .eq('status', 'draft')
      .eq('version', version)
      .select('*')
  ) as Record<string, unknown>[];
  if (rows.length === 0) {
    throw new Refusal(409, 'This draft was changed or approved in the meantime. Reload it.');
  }
  return rows[0];
}

async function approve(
  deps: TriageDeps,
  body: Record<string, unknown>,
  adminId: string,
  timeoutMs: number,
  log: Log
) {
  const { db } = deps;
  const { draft, version, answers, content } = await readEdit(deps, body);
  const terms = blockingTerms(content);
  if (terms.length) throw new Refusal(409, `Take these out first: ${terms.join(', ')}`);
  if (content.findings.length === 0 && !content.note) {
    throw new Refusal(409, 'There is no finding and no note, so there is nothing to send');
  }

  const request = must(
    await db
      .from(REQUESTS)
      .select('email, triage_consent')
      .eq('id', draft.report_request_id)
      .maybeSingle()
  ) as { email: string; triage_consent: string | null } | null;
  if (!request) throw new Refusal(409, 'Their address has been deleted, so this cannot be sent');
  if (!request.triage_consent) throw new Refusal(409, 'They did not ask for a written read');

  // Built before the claim, so a fault in it can't be taken for a doubtful send.
  const email = triageEmail(draft.result_id, answers, content, deps.postalAddress);

  await replaceDraft(db, draft.id, version, {
    content,
    status: 'approved',
    approved_by: adminId,
    approved_at: deps.now().toISOString(),
    last_error: null,
  });

  let after: Record<string, unknown>;
  try {
    await withTimeout(
      deps.sendEmail({ to: request.email, replyTo: 'dan@danpearson.net', ...email }),
      timeoutMs
    );
    after = { status: 'sent', sent_at: deps.now().toISOString() };
  } catch (error) {
    log.error(`Written read ${draft.id} was not confirmed as sent`, error);
    after =
      error instanceof EmailRefused
        ? {
            status: 'draft',
            approved_by: null,
            approved_at: null,
            last_error: 'The mail provider refused it. Nothing was sent.',
          }
        : { last_error: 'The mail provider did not answer. It may have arrived.' };
  }

  // Still approved if this fails, which is the safe side: it can't be resent.
  try {
    must(
      await db
        .from(DRAFTS)
        .update(after)
        .eq('id', draft.id)
        .eq('status', 'approved')
        .select('id')
        .single()
    );
  } catch (error) {
    log.error(`Could not record what happened to written read ${draft.id}`, error);
  }
  return { status: (after.status as string) ?? 'approved', error: after.last_error ?? null };
}

export const createTriageHandler =
  (getDeps: () => TriageDeps, sendTimeoutMs = SEND_TIMEOUT_MS) =>
  async (req: Request): Promise<Response> => {
    const cors = getCorsHeaders(req.headers.get('origin'));
    const preflight = handleCors(req);
    if (preflight) return preflight;

    const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...cors, ...extra, 'Content-Type': 'application/json' },
      });
    if (req.method !== 'POST') {
      return json({ error: 'Method not allowed' }, 405, { Allow: 'POST, OPTIONS' });
    }

    const log = baseLogger.forRequest(req);
    try {
      const deps = getDeps();
      const auth = await deps.authorize(req, cors);
      if (!auth.ok) return auth.response!;

      const limit = checkRateLimit(auth.userId!, RATE_LIMIT);
      if (!limit.allowed) return createRateLimitResponse(limit, cors);

      const body: Record<string, unknown> | null = await req.json().catch(() => null);
      const action = body?.action as Action;
      if (!body || !ACTIONS.includes(action)) return json({ error: 'Unknown action' }, 400);

      switch (action) {
        case 'generate':
          return json({ draft: await generate(deps, uuid(body.result_id, 'result_id'), log) });
        case 'save': {
          const { draft, version, content } = await readEdit(deps, body);
          return json({ draft: await replaceDraft(deps.db, draft.id, version, { content }) });
        }
        case 'approve':
          return json(await approve(deps, body, auth.userId!, sendTimeoutMs, log));
        case 'discard': {
          const gone = must(
            await deps.db
              .from(DRAFTS)
              .delete()
              .eq('id', uuid(body.draft_id, 'draft_id'))
              .eq('status', 'draft')
              .select('id')
          ) as { id: string }[];
          if (gone.length === 0) throw new Refusal(409, 'Only an unsent draft can be discarded');
          return json({ status: 'discarded' });
        }
        case 'decline': {
          const id = uuid(body.request_id, 'request_id');
          const asked = must(
            await deps.db.from(REQUESTS).select('result_id, email').eq('id', id).maybeSingle()
          ) as { result_id: string; email: string } | null;
          if (!asked) throw new Refusal(404, 'That request no longer exists');
          // Every time this address asked, or its next request takes over.
          // Consent first: from then on nothing can be sent, whatever fails.
          must(
            await deps.db
              .from(REQUESTS)
              .update({ triage_consent: null })
              .eq('result_id', asked.result_id)
              .eq('email', asked.email)
              .select('id')
          );
          must(
            await deps.db
              .from(DRAFTS)
              .delete()
              .eq('report_request_id', id)
              .eq('status', 'draft')
              .select('id')
          );
          return json({ status: 'declined' });
        }
      }
    } catch (error) {
      if (error instanceof Refusal) return json({ error: error.message }, error.status);
      log.error('generate-audit-triage failed', error);
      return json({ error: 'Something went wrong. Nothing was sent.' }, 500);
    }
  };
