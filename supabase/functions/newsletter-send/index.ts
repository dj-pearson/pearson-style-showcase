/**
 * newsletter-send (LEAP-007)
 *
 * POST { action, ... }. An admin at aal2:
 *   overview                 is sending on, what is missing, delivery counts
 *   audience  { issue_id }   how many people an issue would go to
 *   test      { issue_id }   mail this version to the signed-in admin only
 *   start     { issue_id, content_hash, confirmed_count, include_legacy }
 *   stop      { issue_id }   takes effect at the next recipient
 *   continue  { issue_id }   run the next batch now instead of at the next tick
 * The service role key, from the pg_cron job in 20261221000401:
 *   tick                     one batch of the sending issues and due nurture
 *
 * test, start, continue and tick send mail, and do nothing unless
 * loadSendConfig passes (NEWSLETTER_SEND_ENABLED is exactly 'true' and the
 * postal address, token secret and Resend key are set). See
 * _shared/newsletter-delivery.ts for how a repeat send is prevented.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.51.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { checkRateLimit } from '../_shared/rate-limiter.ts';
import { requireAdmin } from '../_shared/require-admin.ts';
import { loadSendConfig, type SendConfig } from '../_shared/newsletter-config.ts';
import {
  type BatchDeps,
  type BatchResult,
  type Claim,
  renderForSubscriber,
  runBatch,
  sendViaResend,
} from '../_shared/newsletter-delivery.ts';
import { dueNurtureSteps } from '../_shared/newsletter-nurture.ts';
import { audienceSize, decideStart } from './policy.ts';

const ADMIN_RATE_LIMIT = {
  windowMs: 10 * 60 * 1000,
  maxRequests: 200,
  burstAllowance: 0,
  keyPrefix: 'newsletter-send',
};

const BATCH_MAX = 50;
/** Under the server's 60 second default deadline with a 15 second send in flight. */
const RUN_BUDGET_MS = 40_000;
const NURTURE_BACKOFF_MS = 60 * 60 * 1000;
/** Signs the unsubscribe link in a test. No subscriber has this id. */
const TEST_SUBSCRIBER_ID = '00000000-0000-0000-0000-000000000000';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const newClient = () =>
  createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } }
  );
type Db = ReturnType<typeof newClient>;

/** Throws on a database error so a failed read can't pass for an empty one. */
function must<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

interface IssueRow {
  id: string;
  subject: string;
  body_markdown: string;
  content_hash: string;
  tested_hash: string | null;
  status: string;
  include_legacy: boolean;
  approved_at: string | null;
}

async function loadIssue(db: Db, id: string): Promise<IssueRow | null> {
  return must(
    await db
      .from('newsletter_issues')
      .select(
        'id, subject, body_markdown, content_hash, tested_hash, status, include_legacy, approved_at'
      )
      .eq('id', id)
      .maybeSingle()
  ) as IssueRow | null;
}

async function loadAudience(db: Db, issueId: string, cutoff: string) {
  const rows = must(
    await db.rpc('newsletter_issue_audience', { p_issue_id: issueId, p_cutoff: cutoff })
  ) as { double_opt_in: number; legacy: number }[];
  return { double_opt_in: Number(rows[0].double_opt_in), legacy: Number(rows[0].legacy) };
}

function batchDeps(
  db: Db,
  config: SendConfig,
  content: { subject: string; bodyMarkdown: string },
  claimRpc: () => PromiseLike<{ data: unknown; error: { message: string } | null }>
): BatchDeps {
  return {
    async claim(): Promise<Claim | null> {
      const rows = must(await claimRpc()) as
        { delivery_id: string; subscriber_id: string; email: string }[] | null;
      const row = rows?.[0];
      return row
        ? { deliveryId: row.delivery_id, subscriberId: row.subscriber_id, email: row.email }
        : null;
    },
    async send(claim) {
      return await sendViaResend(
        await renderForSubscriber(content, claim, config),
        config,
        claim.deliveryId
      );
    },
    async record(deliveryId, result) {
      must(
        await db
          .from('newsletter_deliveries')
          .update({
            status: result.outcome,
            provider_id: result.outcome === 'sent' ? result.providerId : null,
            error: result.outcome === 'sent' ? null : result.error,
            finished_at: new Date().toISOString(),
          })
          .eq('id', deliveryId)
          .select('id')
          .single()
      );
    },
    async release(deliveryId) {
      must(
        await db
          .from('newsletter_deliveries')
          .delete()
          .eq('id', deliveryId)
          .eq('status', 'claimed')
          .select('id')
      );
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
  };
}

async function runIssue(
  db: Db,
  config: SendConfig,
  issueId: string,
  deadline: number
): Promise<BatchResult | null> {
  const issue = await loadIssue(db, issueId);
  if (!issue || issue.status !== 'sending' || !issue.approved_at) return null;

  const result = await runBatch(
    batchDeps(db, config, { subject: issue.subject, bodyMarkdown: issue.body_markdown }, () =>
      db.rpc('claim_newsletter_issue_recipient', { p_issue_id: issue.id })
    ),
    { max: BATCH_MAX, deadline }
  );

  if (result.end === 'halted') {
    must(
      await db
        .from('newsletter_issues')
        .update({ status: 'stopped', last_error: result.error })
        .eq('id', issue.id)
        .eq('status', 'sending')
        .select('id')
    );
  } else if (result.end === 'drained') {
    // "Nothing to claim" also happens when the issue was stopped, or when
    // another worker holds the last rows, so count before calling it done.
    const left = audienceSize(
      await loadAudience(db, issue.id, issue.approved_at),
      issue.include_legacy
    );
    const inFlight = must(
      await db
        .from('newsletter_deliveries')
        .select('id')
        .eq('issue_id', issue.id)
        .eq('status', 'claimed')
        .limit(1)
    ) as { id: string }[];
    if (left === 0 && inFlight.length === 0) {
      must(
        await db
          .from('newsletter_issues')
          .update({ status: 'sent', completed_at: new Date().toISOString() })
          .eq('id', issue.id)
          .eq('status', 'sending')
          .select('id')
      );
    }
  } else {
    must(
      await db
        .from('newsletter_issues')
        .update({ last_error: result.error })
        .eq('id', issue.id)
        .select('id')
    );
  }
  return result;
}

/** After a problem, wait an hour, so an outage can't use up everyone's one try. */
async function nurtureIsBackingOff(db: Db): Promise<boolean> {
  const last = must(
    await db
      .from('newsletter_deliveries')
      .select('status')
      .not('nurture_step', 'is', null)
      .neq('status', 'claimed')
      .gte('finished_at', new Date(Date.now() - NURTURE_BACKOFF_MS).toISOString())
      .order('finished_at', { ascending: false })
      .limit(1)
  ) as { status: string }[];
  return last.length > 0 && last[0].status !== 'sent';
}

async function runTick(db: Db, config: SendConfig) {
  const deadline = Date.now() + RUN_BUDGET_MS;
  const expired = must(await db.rpc('expire_newsletter_claims')) as number;
  const runs: Record<string, BatchResult | string> = {};

  const due = dueNurtureSteps(new Date());
  if (due.length > 0 && (await nurtureIsBackingOff(db))) {
    runs.nurture = 'waiting an hour after a failed or unanswered send';
  } else {
    for (const { step, previousStepId, after, before } of due) {
      const result = await runBatch(
        batchDeps(db, config, step, () =>
          db.rpc('claim_newsletter_nurture_recipient', {
            p_step: step.id,
            p_previous_step: previousStepId,
            p_after: after,
            p_before: before,
          })
        ),
        { max: BATCH_MAX, deadline }
      );
      runs[`nurture:${step.id}`] = result;
      if (result.error) break;
    }
  }

  const sending = must(
    await db
      .from('newsletter_issues')
      .select('id')
      .eq('status', 'sending')
      .order('approved_at', { ascending: true })
  ) as { id: string }[];
  for (const { id } of sending) {
    if (Date.now() >= deadline) break;
    const result = await runIssue(db, config, id, deadline);
    if (result) runs[`issue:${id}`] = result;
  }
  return { expired_claims: expired, runs };
}

const handler = async (req: Request): Promise<Response> => {
  const cors = getCorsHeaders(req.headers.get('origin'));
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, ...headers, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') {
    return json(405, { error: 'Method not allowed' }, { Allow: 'POST, OPTIONS' });
  }

  const auth = await requireAdmin(req, cors, { allowServiceRole: true });
  if (!auth.ok) return auth.response!;

  try {
    if (!auth.internal) {
      const limit = checkRateLimit(auth.userId!, ADMIN_RATE_LIMIT);
      if (!limit.allowed) {
        return json(429, { error: 'Too many requests. Please try again later.' }, limit.headers);
      }
    }

    const body = await req.json().catch(() => null);
    const action: unknown = body?.action;
    const gate = loadSendConfig();
    const db = newClient();

    if (action === 'tick') {
      if (!auth.internal) return json(403, { error: 'service role only' });
      if (!gate.ok)
        return json(200, { skipped: true, enabled: gate.enabled, missing: gate.missing });
      return json(200, await runTick(db, gate.config));
    }
    // Everything below is a person's decision, so the cron key can't make it.
    if (auth.internal) return json(403, { error: 'admin only' });

    if (action === 'overview') {
      return json(200, {
        enabled: gate.ok || gate.enabled,
        missing: gate.ok ? [] : gate.missing,
        counts: must(await db.rpc('newsletter_delivery_counts')),
      });
    }

    const issueId: unknown = body?.issue_id;
    if (typeof issueId !== 'string' || !UUID.test(issueId)) {
      return json(400, { error: 'issue_id must be a uuid' });
    }

    if (action === 'audience') {
      return json(200, await loadAudience(db, issueId, new Date().toISOString()));
    }
    if (action === 'stop') {
      const stopped = must(
        await db
          .from('newsletter_issues')
          .update({ status: 'stopped', last_error: null })
          .eq('id', issueId)
          .eq('status', 'sending')
          .select('id')
      ) as { id: string }[];
      if (stopped.length === 0) return json(409, { error: 'That issue is not sending.' });
      return json(200, { status: 'stopped' });
    }
    if (action !== 'test' && action !== 'start' && action !== 'continue') {
      return json(400, { error: 'Unknown action' });
    }

    if (!gate.ok) {
      return json(409, {
        error: gate.enabled
          ? `Not configured: ${gate.missing.join(', ')}`
          : 'Sending is turned off. Set NEWSLETTER_SEND_ENABLED to true on the edge functions server.',
      });
    }
    const { config } = gate;

    if (action === 'continue') {
      const result = await runIssue(db, config, issueId, Date.now() + RUN_BUDGET_MS);
      if (!result) return json(409, { error: 'That issue is not sending.' });
      return json(200, result);
    }

    const issue = await loadIssue(db, issueId);

    if (action === 'test') {
      if (!issue) return json(404, { error: 'That issue no longer exists.' });
      if (issue.status !== 'draft')
        return json(409, { error: `This issue is already ${issue.status}.` });
      if (!auth.email)
        return json(409, { error: 'Your account has no email address to test with.' });
      const email = await renderForSubscriber(
        { subject: issue.subject, bodyMarkdown: issue.body_markdown },
        { subscriberId: TEST_SUBSCRIBER_ID, email: auth.email },
        config
      );
      const result = await sendViaResend(
        { ...email, subject: `[Test] ${email.subject}` },
        config,
        crypto.randomUUID()
      );
      if (result.outcome !== 'sent') {
        console.error('Newsletter test send failed:', result.error);
        return json(502, { error: `The test was not accepted. ${result.error}` });
      }
      // The hash of what was mailed, not of what the row holds by now: an edit
      // made while this was in flight leaves the issue untested.
      must(
        await db
          .from('newsletter_issues')
          .update({
            tested_hash: issue.content_hash,
            tested_at: new Date().toISOString(),
            tested_to: auth.email,
          })
          .eq('id', issueId)
          .eq('status', 'draft')
          .select('id')
      );
      return json(200, { status: 'tested', to: auth.email });
    }

    // start
    const contentHash: unknown = body?.content_hash;
    const confirmedCount: unknown = body?.confirmed_count;
    if (
      typeof contentHash !== 'string' ||
      typeof confirmedCount !== 'number' ||
      !Number.isInteger(confirmedCount) ||
      typeof body?.include_legacy !== 'boolean'
    ) {
      return json(400, { error: 'content_hash, confirmed_count and include_legacy are required' });
    }
    const includeLegacy: boolean = body.include_legacy;
    const approvedAt = new Date().toISOString();
    const audience = audienceSize(await loadAudience(db, issueId, approvedAt), includeLegacy);
    const decision = decideStart(issue, { contentHash, confirmedCount }, audience);
    if (!decision.ok)
      return json(decision.status, { error: decision.error, count: decision.count });

    const started = must(
      await db
        .from('newsletter_issues')
        .update({
          status: 'sending',
          include_legacy: includeLegacy,
          recipient_count: audience,
          approved_by: auth.userId,
          approved_at: approvedAt,
          last_error: null,
        })
        .eq('id', issueId)
        .in('status', ['draft', 'stopped'])
        .eq('content_hash', contentHash)
        .eq('tested_hash', contentHash)
        .select('id')
    ) as { id: string }[];
    // A double click: the first request already started it.
    if (started.length === 0) return json(409, { error: 'This issue has already been started.' });

    return json(200, await runIssue(db, config, issueId, Date.now() + RUN_BUDGET_MS));
  } catch (error) {
    console.error('Error in newsletter-send:', error);
    return json(500, { error: 'Internal server error' });
  }
};

export default handler;
