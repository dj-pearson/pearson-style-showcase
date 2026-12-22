import { assert, assertEquals, assertStringIncludes } from '../_shared/test-asserts.ts';
import { fakeTableDb, type FakeTableRow } from '../_shared/fake-table-db.ts';
import { FetchHttpError, FetchTimeoutError } from '../_shared/fetch-with-timeout.ts';
import { type CitationDeps, createCitationHandler, QUERIES } from './handler.ts';

const KEYS: Record<string, string> = { OPENAI_API_KEY: 'openai-key', CLAUDE_API_KEY: 'claude-key' };
const HERE = 'https://danpearson.net/about';
const config = (provider: string, over: FakeTableRow = {}): FakeTableRow => ({
  provider,
  model_name: `${provider}-model`,
  api_key_secret_name: `${provider.toUpperCase()}_API_KEY`,
  use_case: 'citation_check',
  is_active: true,
  priority: 1,
  ...over,
});

const cites = (url: string) => ({
  status: 'completed',
  output: [
    {
      type: 'message',
      content: [
        { type: 'output_text', text: 'An answer.', annotations: [{ type: 'url_citation', url }] },
      ],
    },
  ],
});
const claudeSays = (text: string) => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text }],
});

let admin = 0;

function setup(configs = [config('openai'), config('claude')]) {
  const tables = {
    ai_model_configs: { rows: configs },
    ai_citation_runs: {
      rows: [] as FakeTableRow[],
      // Two open runs share a null, which is the partial index in the migration.
      unique: ['finished_at'],
      defaults: () => ({ finished_at: null }),
    },
    ai_citation_results: { rows: [] as FakeTableRow[] },
    ai_citation_scheduler: { rows: [] as FakeTableRow[] },
  };
  const fake = fakeTableDb(tables);
  const env: Record<string, string | undefined> = { ...KEYS };
  const calls: string[] = [];
  const live = {
    clock: Date.parse('2026-12-20T10:00:00Z'),
    internal: false,
    allowed: true,
    openai: (): unknown => cites(HERE),
    claude: (): unknown => claudeSays('An answer.'),
  };
  const userId = `admin-${++admin}`;
  const deps: CitationDeps = {
    db: fake.db,
    authorize: () =>
      Promise.resolve(
        !live.allowed
          ? { ok: false, response: new Response('{"error":"mfa_required"}', { status: 403 }) }
          : live.internal
            ? { ok: true, internal: true }
            : { ok: true, userId }
      ),
    getEnv: (name) => env[name],
    async post(url) {
      const who = url.includes('openai') ? 'openai' : 'claude';
      calls.push(who);
      live.clock += 100;
      await Promise.resolve();
      return live[who]();
    },
    resolve: () => Promise.resolve(null),
    now: () => live.clock,
  };
  const handler = createCitationHandler(() => deps);
  const call = async (body: unknown) => {
    const response = await handler(
      new Request('http://x/citation-check', { method: 'POST', body: JSON.stringify(body) })
    );
    return { status: response.status, body: await response.json() };
  };
  const tick = async () => {
    live.internal = true;
    const result = await call({ action: 'tick' });
    live.internal = false;
    return result;
  };
  const results = tables.ai_citation_results;
  const count = (assistant: string) => {
    const counts: Record<string, number> = {};
    for (const row of results.rows.filter((r) => r.assistant === assistant)) {
      counts[row.status as string] = (counts[row.status as string] ?? 0) + 1;
    }
    return counts;
  };
  return { ...fake, tables, env, calls, live, call, tick, results, count };
}

const N = QUERIES.length;

Deno.test('only an admin gets in, and the scheduler can only tick', async () => {
  const t = setup();
  t.live.allowed = false;
  assertEquals((await t.call({ action: 'overview' })).status, 403);
  t.live.allowed = true;
  assertEquals((await t.call({ action: 'tick' })).status, 400);
  t.live.internal = true;
  assertEquals((await t.call({ action: 'start', confirmed_calls: 2 * N })).status, 403);
  assertEquals(t.writes, []);
});

Deno.test('overview counts the calls and gives away no key', async () => {
  const t = setup();
  const { body } = await t.call({ action: 'overview' });
  assertEquals(body.calls, 2 * N);
  const states = body.assistants.map((a: FakeTableRow) => `${a.assistant} ${a.state}`);
  assertEquals(states, [
    'chatgpt ready',
    'claude ready',
    'gemini not_configured',
    'perplexity not_configured',
    'google_ai_overviews not_measurable',
  ]);
  assert(!JSON.stringify(body).includes('openai-key'));
  assertEquals(t.calls, []);
});

Deno.test('a run is refused until the number of calls is confirmed', async () => {
  const t = setup();
  assertEquals((await t.call({ action: 'start' })).status, 409);
  assertEquals((await t.call({ action: 'start', confirmed_calls: 1 })).status, 409);
  assertEquals(t.results.rows, []);
  assertEquals((await t.call({ action: 'start', confirmed_calls: 2 * N })).status, 200);
  assertEquals(t.calls, []);
  assertEquals((await t.call({ action: 'start', confirmed_calls: 2 * N })).status, 409);
  assertEquals(t.tables.ai_citation_runs.rows.length, 1);
});

Deno.test('a run stores cited, not cited, not configured and not measurable apart', async () => {
  const t = setup();
  t.live.claude = () => claudeSays('Try the Pipeline Automation Ladder.');
  const { body: run } = await t.call({ action: 'start', confirmed_calls: 2 * N });
  const { body } = await t.call({ action: 'continue', run_id: run.run_id });
  assertEquals(body, {
    run_id: run.run_id,
    waiting: 0,
    answered: 2 * N,
    failed: 0,
    finished: true,
  });
  assertEquals(t.count('chatgpt'), { cited: N });
  assertEquals(t.count('claude'), { not_cited: N });
  assertEquals(t.count('gemini'), { not_configured: N });
  assertEquals(t.count('google_ai_overviews'), { not_measurable: N });

  const cited = t.results.rows.find((r) => r.assistant === 'chatgpt')!;
  assertEquals(cited.cited_url, HERE);
  assertEquals(cited.prompt, QUERIES[0].prompt);
  assertEquals([cited.provider, cited.model], ['openai', 'openai-model']);
  assertStringIncludes(cited.checked_at as string, '2026-12-20T10:');
  const named = t.results.rows.find((r) => r.assistant === 'claude')!;
  assertEquals(named.named_unlinked, ['ladder']);
  assertEquals(named.searched, false);
  assert(t.tables.ai_citation_runs.rows[0].finished_at);
  assertEquals(t.calls.length, 2 * N);
});

Deno.test('a failed call is failed, never not cited', async () => {
  const failures: (() => unknown)[] = [
    () => {
      throw new FetchHttpError('x', 500, 'overloaded');
    },
    () => {
      throw new FetchTimeoutError('x', 1);
    },
    () => {
      throw new TypeError('network');
    },
    () => ({ status: 'incomplete' }),
    () => ({ unexpected: true }),
  ];
  for (const failure of failures) {
    const t = setup([config('openai')]);
    t.live.openai = failure;
    const { body: run } = await t.call({ action: 'start', confirmed_calls: N });
    const { body } = await t.call({ action: 'continue', run_id: run.run_id });
    assertEquals(t.count('chatgpt'), { failed: N });
    assertEquals([body.answered, body.failed], [0, N]);
    assert(t.results.rows.every((r) => r.status !== 'failed' || r.error));
  }
});

Deno.test('an assistant whose key is missing is not asked', async () => {
  const t = setup();
  t.env.OPENAI_API_KEY = ' ';
  assertEquals((await t.call({ action: 'overview' })).body.calls, N);
  await t.call({ action: 'start', confirmed_calls: N });
  assertEquals(t.count('chatgpt'), { not_configured: N });
});

Deno.test('a model not tagged for this is never used', async () => {
  const t = setup([
    config('openai', { use_case: 'general' }),
    config('claude', { use_case: null }),
  ]);
  assertEquals((await t.call({ action: 'overview' })).body.calls, 0);
  assertEquals((await t.call({ action: 'start', confirmed_calls: 0 })).status, 409);
});

Deno.test('overlapping batches never ask the same question twice', async () => {
  const t = setup();
  const { body: run } = await t.call({ action: 'start', confirmed_calls: 2 * N });
  const step = { action: 'continue', run_id: run.run_id };
  await Promise.all([t.call(step), t.call(step), t.call(step)]);
  assertEquals(t.calls.length, 2 * N);
});

Deno.test('a question whose worker died fails and is not asked again', async () => {
  const t = setup([config('openai')]);
  const { body: run } = await t.call({ action: 'start', confirmed_calls: N });
  const row = t.results.rows.find((r) => r.assistant === 'chatgpt')!;
  Object.assign(row, { status: 'asking', claimed_at: '2026-12-20T09:55:00.000Z' });
  const first = await t.call({ action: 'continue', run_id: run.run_id });
  assertEquals([first.body.waiting, first.body.finished], [1, false]);
  t.live.clock += 10 * 60 * 1000;
  const second = await t.call({ action: 'continue', run_id: run.run_id });
  assertEquals([second.body.failed, second.body.finished], [1, true]);
  assertEquals(t.calls.length, N - 1);
});

Deno.test('stop asks nothing more and records no verdict', async () => {
  const t = setup();
  const { body: run } = await t.call({ action: 'start', confirmed_calls: 2 * N });
  assertEquals((await t.call({ action: 'stop', run_id: run.run_id })).body.finished, true);
  assertEquals(t.count('chatgpt'), { failed: N });
  assertEquals(t.calls, []);
});

Deno.test('the schedule is off unless the flag is exactly "true"', async () => {
  for (const flag of [undefined, '', 'TRUE', '1', 'yes', 'true ']) {
    const t = setup();
    t.env.CITATION_CHECK_ENABLED = flag;
    assertEquals((await t.tick()).body, { enabled: false });
    assertEquals(t.calls, []);
    assertEquals(t.tables.ai_citation_runs.rows, []);
    // It still shows that the scheduler is alive.
    assertEquals(t.tables.ai_citation_scheduler.rows.length, 1);
  }
});

Deno.test('the schedule runs once a month, counting a manual run', async () => {
  const t = setup();
  t.env.CITATION_CHECK_ENABLED = 'true';
  assertEquals((await t.tick()).body.finished, true);
  assertEquals(t.calls.length, 2 * N);
  assertEquals((await t.tick()).body.done, 'this month');
  t.live.clock = Date.parse('2027-01-01T00:05:00Z');
  await t.call({ action: 'start', confirmed_calls: 2 * N });
  // An open run is picked up and finished, whoever started it.
  assertEquals((await t.tick()).body.finished, true);
  assertEquals((await t.tick()).body.done, 'this month');
  assertEquals(t.calls.length, 4 * N);
});

Deno.test('a run whose questions are not stored yet is not finished', async () => {
  const t = setup();
  t.env.CITATION_CHECK_ENABLED = 'true';
  const started_at = new Date(t.live.clock).toISOString();
  t.tables.ai_citation_runs.rows.push({
    id: 'new',
    trigger: 'manual',
    started_at,
    finished_at: null,
  });
  assertEquals((await t.tick()).body.finished, false);
  assertEquals(t.tables.ai_citation_runs.rows[0].finished_at, null);
  // Its worker died: the empty run goes, and the next tick starts a real one.
  t.live.clock += 6 * 60_000;
  await t.tick();
  assertEquals(t.tables.ai_citation_runs.rows.length, 0);
  assertEquals((await t.tick()).body.finished, true);
  assertEquals(t.calls.length, 2 * N);
});

Deno.test('a database error is an error, not an empty run', async () => {
  const t = setup();
  t.state.failOn = 'select ai_model_configs';
  assertEquals((await t.call({ action: 'overview' })).status, 500);
  t.state.failOn = 'insert ai_citation_results';
  assertEquals((await t.call({ action: 'start', confirmed_calls: 2 * N })).status, 500);
  assertEquals(t.tables.ai_citation_runs.rows, []);
});
