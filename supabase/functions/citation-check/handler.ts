/**
 * citation-check (LEAP-013): asks each AI assistant the questions in
 * content/geo/queries.json and stores whether danpearson.net was cited.
 *
 * POST { action, ... }. An admin at aal2:
 *   overview                     which assistants can be asked, how many calls a
 *                                run makes, and the run in progress
 *   start    { confirmed_calls } open a run. Asks nothing yet; refused when the
 *                                number of calls is not the one that was shown
 *   continue { run_id }          ask the next few questions
 *   stop     { run_id }          ask nothing more
 * The service role key, from the pg_cron job in 20261221001401:
 *   tick                         open this month's run if there was none, or ask
 *                                the next few questions of the open one. Does
 *                                nothing unless CITATION_CHECK_ENABLED is
 *                                exactly 'true', because every call costs money
 *
 * One row per question and assistant:
 *   queued -> asking -> cited | not_cited | failed
 *   not_configured, not_measurable      from the start; nothing was asked
 * A row moves to asking by compare-and-set before its one call, so overlapping
 * batches can't pay for the same question twice, and a row whose worker died is
 * marked failed rather than asked again.
 *
 * No remote imports; index.ts passes in everything live.
 */
import queriesFile from '../../../content/geo/queries.json' with { type: 'json' };
import {
  ASK,
  ASSISTANT_FOR_PROVIDER,
  ASSISTANTS,
  type Assistant,
  describeFailure,
  namesUsed,
  NOT_MEASURABLE,
  type Post,
  siteCitation,
} from '../_shared/ai-citations.ts';
import { getCorsHeaders, handleCors } from '../_shared/cors.ts';
import { createEdgeFunctionLogger } from '../_shared/production-logger.ts';
import { checkRateLimit, createRateLimitResponse } from '../_shared/rate-limiter.ts';

const baseLogger = createEdgeFunctionLogger('citation-check');

const RATE_LIMIT = {
  windowMs: 10 * 60 * 1000,
  maxRequests: 200,
  burstAllowance: 0,
  keyPrefix: 'citation-check',
};

export const QUERIES: { id: string; prompt: string }[] = queriesFile.queries;
export const USE_CASE = 'citation_check';

/** No new question starts after this, so a batch ends within about 95 seconds. */
const BATCH_START_MS = 15_000;
export const CALL_TIMEOUT_MS = 75_000;
/** Longer than any batch can run, so an older claim has no worker left. */
const STALE_CLAIM_MS = 10 * 60 * 1000;
/** The job runs every ten minutes; three missed in a row is not a blip. */
const SCHEDULER_STALE_MS = 30 * 60 * 1000;

const RUNS = 'ai_citation_runs';
const RESULTS = 'ai_citation_results';
const SCHEDULER = 'ai_citation_scheduler';
const UNIQUE_VIOLATION = '23505';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CitationDeps {
  // The query builder's own types need the generated schema, which these
  // functions do not load.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: { from(table: string): any };
  authorize(
    req: Request,
    cors: Record<string, string>
  ): Promise<{ ok: boolean; response?: Response; userId?: string; internal?: boolean }>;
  getEnv(name: string): string | undefined;
  /** The only way out to an assistant. */
  post: Post;
  /** Where a redirect link points, or null. */
  resolve(url: string): Promise<string | null>;
  now(): number;
}

interface Log {
  error(message: string, error?: unknown): void;
}

class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

type DbError = { message: string; code?: string };

/** Throws on a database error so a failed read can't pass for an empty one. */
function must<T>(result: { data: T; error: DbError | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

interface Config {
  provider: string;
  model_name: string;
  api_key_secret_name: string;
  use_case: string | null;
}

type AssistantState = { assistant: Assistant; provider?: string; model?: string } & (
  | { state: 'ready'; provider: string; model: string; key: string }
  | { state: 'not_configured' | 'not_measurable'; reason: string }
);

/** Exactly `true`: unset, TRUE and 1 all mean off. */
const isScheduled = ({ getEnv }: CitationDeps) => getEnv('CITATION_CHECK_ENABLED') === 'true';

/**
 * How each assistant would be asked: by the highest-priority active model
 * tagged citation_check. No falling back to a general model, since that would
 * start paid searches on one nobody picked for this.
 */
async function assistantStates({ db, getEnv }: CitationDeps): Promise<AssistantState[]> {
  const configs = must(
    await db
      .from('ai_model_configs')
      .select('provider, model_name, api_key_secret_name, use_case')
      .eq('is_active', true)
      .order('priority', { ascending: false })
  ) as Config[];
  const tagged = configs.filter(({ use_case }) =>
    (use_case ?? '').split(',').some((token) => token.trim() === USE_CASE)
  );
  return ASSISTANTS.map((assistant): AssistantState => {
    const unmeasurable = NOT_MEASURABLE[assistant];
    if (unmeasurable) return { assistant, state: 'not_measurable', reason: unmeasurable };
    const config = tagged.find(({ provider }) => ASSISTANT_FOR_PROVIDER[provider] === assistant);
    if (!config) {
      return {
        assistant,
        state: 'not_configured',
        reason: 'No active model for this assistant is tagged citation_check.',
      };
    }
    const { provider, model_name: model, api_key_secret_name: secret } = config;
    const key = getEnv(secret)?.trim();
    if (!key) {
      return {
        assistant,
        provider,
        model,
        state: 'not_configured',
        reason: `The secret ${secret} is not set on the functions server.`,
      };
    }
    return { assistant, state: 'ready', provider, model, key };
  });
}

const callsFor = (states: AssistantState[]) =>
  QUERIES.length * states.filter(({ state }) => state === 'ready').length;

async function openRun({ db }: CitationDeps): Promise<string | null> {
  const row = must(await db.from(RUNS).select('id').is('finished_at', null).maybeSingle()) as {
    id: string;
  } | null;
  return row?.id ?? null;
}

/** Counts of an open run's rows, or null once it has finished. */
async function progress({ db }: CitationDeps, runId: string) {
  const rows = must(await db.from(RESULTS).select('status').eq('run_id', runId)) as {
    status: string;
  }[];
  const of = (...statuses: string[]) =>
    rows.filter(({ status }) => statuses.includes(status)).length;
  return {
    run_id: runId,
    waiting: of('queued', 'asking'),
    answered: of('cited', 'not_cited'),
    failed: of('failed'),
  };
}

async function overview(deps: CitationDeps) {
  const states = await assistantStates(deps);
  const tick = must(await deps.db.from(SCHEDULER).select('last_tick_at').maybeSingle()) as {
    last_tick_at: string;
  } | null;
  const runId = await openRun(deps);
  return {
    // Everything but the key.
    assistants: states.map((s) => ({
      assistant: s.assistant,
      state: s.state,
      provider: s.provider ?? null,
      model: s.model ?? null,
      reason: s.state === 'ready' ? null : s.reason,
    })),
    questions: QUERIES.length,
    calls: callsFor(states),
    schedule: {
      enabled: isScheduled(deps),
      last_tick_at: tick?.last_tick_at ?? null,
      stale: !tick || deps.now() - Date.parse(tick.last_tick_at) > SCHEDULER_STALE_MS,
    },
    open_run: runId ? await progress(deps, runId) : null,
  };
}

/** Open a run with a row for every question and assistant. Asks nothing. */
async function createRun(
  { db, now }: CitationDeps,
  states: AssistantState[],
  run: { trigger: 'manual' | 'schedule'; started_by: string | null }
): Promise<string> {
  const { data, error } = (await db
    .from(RUNS)
    .insert({ ...run, started_at: new Date(now()).toISOString() })
    .select('id')
    .single()) as { data: { id: string } | null; error: DbError | null };
  if (error?.code === UNIQUE_VIOLATION) throw new Refusal(409, 'A check is already running.');
  if (error || !data) throw new Error(error?.message ?? 'The run was not stored');

  const checkedAt = new Date(now()).toISOString();
  const rows = QUERIES.flatMap(({ id, prompt }) =>
    states.map((s) => ({
      run_id: data.id,
      query_id: id,
      prompt,
      assistant: s.assistant,
      provider: s.provider ?? null,
      model: s.model ?? null,
      status: s.state === 'ready' ? 'queued' : s.state,
      error: s.state === 'ready' ? null : s.reason,
      checked_at: s.state === 'ready' ? null : checkedAt,
    }))
  );
  const added = (await db.from(RESULTS).insert(rows).select('id')) as { error: DbError | null };
  if (added.error) {
    // A run with no rows would sit open and block the next one.
    await db.from(RUNS).delete().eq('id', data.id).select('id');
    throw new Error(added.error.message);
  }
  return data.id;
}

interface Claimed {
  id: string;
  prompt: string;
}

/** Take the next question for an assistant, or null when none is waiting. */
async function claim(
  { db, now }: CitationDeps,
  runId: string,
  assistant: Assistant
): Promise<Claimed | null> {
  for (;;) {
    const [next] = must(
      await db
        .from(RESULTS)
        .select('id, prompt')
        .eq('run_id', runId)
        .eq('assistant', assistant)
        .eq('status', 'queued')
        .order('query_id', { ascending: true })
        .limit(1)
    ) as Claimed[];
    if (!next) return null;
    const won = must(
      await db
        .from(RESULTS)
        .update({ status: 'asking', claimed_at: new Date(now()).toISOString() })
        .eq('id', next.id)
        .eq('status', 'queued')
        .select('id')
    ) as { id: string }[];
    // Otherwise another batch took it; look for the next one.
    if (won.length > 0) return next;
  }
}

/** One question to one assistant, as the columns to store. Never throws. */
async function check(deps: CitationDeps, state: AssistantState, prompt: string, log: Log) {
  if (state.state !== 'ready') return { status: state.state, error: state.reason };
  const deadline = deps.now() + CALL_TIMEOUT_MS;
  const ran = { provider: state.provider, model: state.model };
  try {
    const answer = await ASK[state.assistant]!({
      model: state.model,
      key: state.key,
      prompt,
      post: deps.post,
      timeLeft: () => Math.max(1, deadline - deps.now()),
    });
    const citedUrl = await siteCitation(answer.citations, deps.resolve);
    return {
      ...ran,
      status: citedUrl ? 'cited' : 'not_cited',
      cited_url: citedUrl,
      named_unlinked: citedUrl ? [] : namesUsed(answer.text),
      searched: answer.searched,
      citations: [...new Set(answer.citations.map(({ url }) => url))],
      answer: answer.text,
      error: null,
    };
  } catch (error) {
    const reason = describeFailure(error, state.key);
    log.error(`${state.assistant} could not be checked: ${reason}`);
    return { ...ran, status: 'failed', error: reason };
  }
}

async function runBatch(deps: CitationDeps, runId: string, log: Log) {
  const { db, now } = deps;
  const stamp = () => new Date(now()).toISOString();
  must(
    await db
      .from(RESULTS)
      .update({
        status: 'failed',
        checked_at: stamp(),
        error: 'The check stopped before an answer was stored. It may have been charged for.',
      })
      .eq('run_id', runId)
      .eq('status', 'asking')
      .lt('claimed_at', new Date(now() - STALE_CLAIM_MS).toISOString())
      .select('id')
  );

  const lastStart = now() + BATCH_START_MS;
  const lanes = await Promise.allSettled(
    (await assistantStates(deps)).map(async (state) => {
      while (now() < lastStart) {
        const question = await claim(deps, runId, state.assistant);
        if (!question) return;
        const result = await check(deps, state, question.prompt, log);
        must(
          await db
            .from(RESULTS)
            .update({ ...result, checked_at: stamp() })
            .eq('id', question.id)
            .eq('status', 'asking')
            .select('id')
        );
      }
    })
  );
  const broken = lanes.find((lane) => lane.status === 'rejected') as
    PromiseRejectedResult | undefined;
  if (broken) throw broken.reason;
  return await finishIfDone(deps, runId);
}

/** How long a run may have no questions before it counts as abandoned. */
const EMPTY_RUN_MS = 5 * 60_000;

async function finishIfDone(deps: CitationDeps, runId: string) {
  const state = await progress(deps, runId);
  if (state.waiting > 0) return { ...state, finished: false };
  const stored = must(await deps.db.from(RESULTS).select('id').eq('run_id', runId).limit(1));
  if ((stored as unknown[]).length === 0) {
    // createRun stores the run, then its questions. Between the two it is new,
    // not done. One that stays empty lost its worker and would block the next.
    const stale = new Date(deps.now() - EMPTY_RUN_MS).toISOString();
    must(await deps.db.from(RUNS).delete().eq('id', runId).lt('started_at', stale).select('id'));
    return { ...state, finished: false };
  }
  must(
    await deps.db
      .from(RUNS)
      .update({ finished_at: new Date(deps.now()).toISOString() })
      .eq('id', runId)
      .is('finished_at', null)
      .select('id')
  );
  return { ...state, finished: true };
}

async function start(deps: CitationDeps, confirmed: unknown, userId: string | null) {
  const states = await assistantStates(deps);
  const calls = callsFor(states);
  if (calls === 0)
    throw new Refusal(409, 'No assistant is configured, so there is nothing to ask.');
  if (confirmed !== calls) {
    throw new Refusal(409, `This run would now make ${calls} calls. Look at it again first.`);
  }
  const runId = await createRun(deps, states, { trigger: 'manual', started_by: userId });
  return { ...(await progress(deps, runId)), finished: false };
}

async function stop(deps: CitationDeps, runId: string) {
  must(
    await deps.db
      .from(RESULTS)
      .update({
        status: 'failed',
        checked_at: new Date(deps.now()).toISOString(),
        error: 'Stopped before this was asked.',
      })
      .eq('run_id', runId)
      .eq('status', 'queued')
      .select('id')
  );
  // A question already out finishes, and the next batch closes the run.
  return await finishIfDone(deps, runId);
}

async function tick(deps: CitationDeps, log: Log) {
  // Losing this only makes the admin warn for no reason, so it stops nothing.
  const { error } = await deps.db
    .from(SCHEDULER)
    .upsert({ id: true, last_tick_at: new Date(deps.now()).toISOString() });
  if (error) log.error('Recording the tick failed', error);
  if (!isScheduled(deps)) return { enabled: false };

  let runId = await openRun(deps);
  if (!runId) {
    const monthStart = `${new Date(deps.now()).toISOString().slice(0, 7)}-01T00:00:00.000Z`;
    const thisMonth = must(
      await deps.db.from(RUNS).select('id').gte('started_at', monthStart).limit(1)
    ) as { id: string }[];
    if (thisMonth.length > 0) return { enabled: true, done: 'this month' };
    const states = await assistantStates(deps);
    if (callsFor(states) === 0) return { enabled: true, done: 'no assistant is configured' };
    runId = await createRun(deps, states, { trigger: 'schedule', started_by: null });
  }
  return { enabled: true, ...(await runBatch(deps, runId, log)) };
}

export const createCitationHandler =
  (getDeps: () => CitationDeps) =>
  async (req: Request): Promise<Response> => {
    const cors = getCorsHeaders(req.headers.get('origin'));
    const log = baseLogger.forRequest(req);
    const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...cors, ...extra, 'Content-Type': 'application/json' },
      });

    const preflight = handleCors(req);
    if (preflight) return preflight;
    if (req.method !== 'POST')
      return json(405, { error: 'Method not allowed' }, { Allow: 'POST, OPTIONS' });

    try {
      const deps = getDeps();
      const auth = await deps.authorize(req, cors);
      if (!auth.ok) return auth.response!;

      const body = await req.json().catch(() => null);
      const action = body?.action;
      if (auth.internal) {
        if (action !== 'tick') return json(403, { error: 'The scheduler may only tick' });
        return json(200, await tick(deps, log));
      }

      const limit = checkRateLimit(auth.userId ?? 'admin', RATE_LIMIT);
      if (!limit.allowed) return createRateLimitResponse(limit, cors);

      if (action === 'overview') return json(200, await overview(deps));
      if (action === 'start') {
        return json(200, await start(deps, body.confirmed_calls, auth.userId ?? null));
      }
      if (action === 'continue' || action === 'stop') {
        if (typeof body.run_id !== 'string' || !UUID.test(body.run_id)) {
          throw new Refusal(400, 'run_id must be a uuid');
        }
        return json(
          200,
          action === 'stop' ? await stop(deps, body.run_id) : await runBatch(deps, body.run_id, log)
        );
      }
      return json(400, { error: 'action must be overview, start, continue or stop' });
    } catch (error) {
      if (error instanceof Refusal) return json(error.status, { error: error.message });
      log.error('citation-check failed', error);
      return json(500, { error: 'Internal server error' });
    }
  };
