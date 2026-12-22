import { assert, assertEquals, assertStringIncludes } from '../_shared/test-asserts.ts';
import { createSendHandler, type SendDeps } from './handler.ts';

const ISSUE_ID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const ADMIN = { ok: true, userId: 'admin-1', email: 'admin@example.com' };
const CRON = { ok: true, internal: true };

const ENV: Record<string, string> = {
  NEWSLETTER_SEND_ENABLED: 'true',
  NEWSLETTER_POSTAL_ADDRESS: '1 Test St, Testville',
  NEWSLETTER_TOKEN_SECRET: 'test-secret',
  RESEND_API: 're_test',
};

/** Run with exactly these settings, then put the environment back. */
async function withEnv(overrides: Record<string, string | undefined>, run: () => Promise<void>) {
  const wanted: Record<string, string | undefined> = { ...ENV, ...overrides };
  const before = Object.keys(ENV).map((name) => [name, Deno.env.get(name)] as const);
  const set = (name: string, value: string | undefined) =>
    value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  try {
    for (const name of Object.keys(ENV)) set(name, wanted[name]);
    await run();
  } finally {
    for (const [name, value] of before) set(name, value);
  }
}

/** A Tuesday at 15:00 UTC, inside the hours nurture may go out. */
const NOW = Date.parse('2026-12-22T15:00:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

type Row = Record<string, unknown>;

/**
 * An in-memory stand-in for the tables handler.ts reads and writes. It applies
 * every filter it is given, and a builder method it doesn't know is a
 * TypeError, so a query can't be wrong without a test noticing.
 */
function fakeTables(tables: Record<string, Row[]>, calls: string[]) {
  const from = (table: string) => {
    const filters: ((row: Row) => boolean)[] = [];
    let action: 'read' | 'update' | 'delete' = 'read';
    let patch: Row = {};
    let columns: string[] = [];
    let sort: { column: string; ascending: boolean } | null = null;
    let max = Infinity;
    let single: 'no' | 'maybe' | 'must' = 'no';

    const run = () => {
      const hits = tables[table].filter((row) => filters.every((f) => f(row)));
      if (action === 'update') hits.forEach((row) => Object.assign(row, patch));
      if (action === 'delete') tables[table] = tables[table].filter((row) => !hits.includes(row));
      if (sort) {
        const { column, ascending } = sort;
        hits.sort(
          (x, y) => (String(x[column]) < String(y[column]) ? -1 : 1) * (ascending ? 1 : -1)
        );
      }
      const data = hits
        .slice(0, max)
        .map((row) => Object.fromEntries(columns.map((name) => [name, row[name] ?? null])));
      if (single === 'no') return { data, error: null };
      if (data.length > 1 || (single === 'must' && data.length === 0)) {
        return { data: null, error: { message: `expected one row, got ${data.length}` } };
      }
      return { data: data[0] ?? null, error: null };
    };

    const where = (test: (row: Row) => boolean) => {
      filters.push(test);
      return query;
    };
    const query = {
      select(list: string) {
        columns = list.split(',').map((name) => name.trim());
        return query;
      },
      update(change: Row) {
        calls.push(`update ${table}`);
        action = 'update';
        patch = change;
        return query;
      },
      delete() {
        action = 'delete';
        return query;
      },
      upsert(row: Row) {
        tables[table] = [...tables[table].filter((r) => r.id !== row.id), row];
        return Promise.resolve({ error: null });
      },
      eq: (name: string, value: unknown) => where((row) => row[name] === value),
      neq: (name: string, value: unknown) => where((row) => row[name] !== value),
      in: (name: string, values: unknown[]) => where((row) => values.includes(row[name])),
      gte: (name: string, value: string) =>
        where((row) => row[name] != null && String(row[name]) >= value),
      not(name: string, operator: string, value: unknown) {
        if (operator !== 'is' || value !== null) throw new Error('only not(x, is, null)');
        return where((row) => row[name] != null);
      },
      order(column: string, { ascending }: { ascending: boolean }) {
        sort = { column, ascending };
        return query;
      },
      limit(n: number) {
        max = n;
        return query;
      },
      maybeSingle() {
        single = 'maybe';
        return query;
      },
      single() {
        single = 'must';
        return query;
      },
      then: (resolve: (r: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve().then(run).then(resolve, reject),
    };
    return query;
  };
  return from;
}

/**
 * A service in which every action has everything it needs to send one email,
 * so whatever a test changes is the only thing in the way. The claim functions
 * here are simple versions of the SQL ones, which
 * scripts/__tests__/newsletter-claims.test.ts tests for real.
 */
function setup(auth: typeof ADMIN | typeof CRON, status = 'draft') {
  const calls: string[] = [];
  const mailed: string[] = [];
  const issue: Row = {
    id: ISSUE_ID,
    subject: 'Hello',
    body_markdown: 'Text',
    content_hash: 'v1',
    tested_hash: 'v1',
    status,
    include_legacy: false,
    approved_at: status === 'draft' ? null : ago(10),
    last_error: null,
  };
  const tables: Record<string, Row[]> = {
    newsletter_issues: [issue],
    newsletter_deliveries: [],
    newsletter_scheduler: [],
  };
  const t = {
    calls,
    mailed,
    issue,
    tables,
    /** Who is still to get the issue, and who is due a nurture email. */
    readers: ['reader@example.com'],
    nurture: [] as string[],
    /** Readers another worker has locked: counted, but not claimable. */
    locked: 0,
    onAudience: () => {},
    respond: (): Response | Promise<Response> => new Response('{"id":"r1"}', { status: 200 }),
    delivery: (row: Row) => {
      const stored = { id: crypto.randomUUID(), issue_id: null, nurture_step: null, ...row };
      tables.newsletter_deliveries.push(stored);
      return stored as Row;
    },
    post: async (body: Row) => {
      const response = await createSendHandler(() => deps)(
        new Request('http://localhost/newsletter-send', {
          method: 'POST',
          body: JSON.stringify(body),
        })
      );
      return { status: response.status, body: await response.json() };
    },
  };

  const claim = (queue: string[], target: Row) => {
    const email = queue.shift();
    if (!email) return [];
    const { id } = t.delivery({ ...target, status: 'claimed', claimed_at: ago(0) });
    return [{ delivery_id: id, subscriber_id: ISSUE_ID, email }];
  };
  const functions: Record<string, (args: Row) => unknown> = {
    newsletter_issue_audience: () => {
      t.onAudience();
      return [{ double_opt_in: t.readers.length + t.locked, legacy: 0 }];
    },
    claim_newsletter_issue_recipient: ({ p_issue_id }) =>
      issue.id === p_issue_id && issue.status === 'sending'
        ? claim(t.readers, { issue_id: p_issue_id })
        : [],
    claim_newsletter_nurture_recipient: ({ p_step }) => claim(t.nurture, { nurture_step: p_step }),
    newsletter_delivery_counts: () => [],
    expire_newsletter_claims: () => {
      const old = tables.newsletter_deliveries.filter(
        (d) => d.status === 'claimed' && String(d.claimed_at) < ago(15)
      );
      old.forEach((d) => Object.assign(d, { status: 'unknown', finished_at: ago(0) }));
      return old.length;
    },
    record_newsletter_click_consent: () => 0,
  };

  const deps: SendDeps = {
    db: {
      from: fakeTables(tables, calls),
      rpc: (name, args = {}) => {
        calls.push(name);
        return Promise.resolve({ data: functions[name](args), error: null });
      },
    },
    authorize: () => Promise.resolve(auth),
    fetch: async (_url, init) => {
      const response = await t.respond();
      if (response.ok) mailed.push(JSON.parse(String(init?.body)).to[0]);
      return response;
    },
    now: () => NOW,
  };
  return t;
}

const SENDING_ACTIONS = [
  { name: 'test', auth: ADMIN, status: 'draft', to: 'admin@example.com' },
  { name: 'start', auth: ADMIN, status: 'draft', to: 'reader@example.com' },
  { name: 'continue', auth: ADMIN, status: 'sending', to: 'reader@example.com' },
  { name: 'tick', auth: CRON, status: 'sending', to: 'reader@example.com' },
];
const request = (action: string) => ({
  action,
  issue_id: ISSUE_ID,
  content_hash: 'v1',
  confirmed_count: 1,
  include_legacy: false,
});

for (const { name, auth, status, to } of SENDING_ACTIONS) {
  // The other half of the tests below: the same request does send when on.
  Deno.test(`${name} mails one person when sending is on`, async () => {
    await withEnv({}, async () => {
      const t = setup(auth, status);
      const response = await t.post(request(name));
      assertEquals(response.status, 200);
      assertEquals(t.mailed, [to]);
    });
  });

  for (const value of [undefined, 'false', 'TRUE', '1', ' true']) {
    Deno.test(`${name} is refused with NEWSLETTER_SEND_ENABLED ${value ?? 'unset'}`, async () => {
      await withEnv({ NEWSLETTER_SEND_ENABLED: value }, async () => {
        const t = setup(auth, status);
        const response = await t.post(request(name));
        if (name === 'tick') {
          assertEquals(response.body, { skipped: true, enabled: false, missing: [] });
        } else {
          assertEquals(response.status, 409);
          assertStringIncludes(response.body.error, 'Sending is turned off');
        }
        assertEquals(t.mailed, []);
        assertEquals(t.calls, []);
        assertEquals(t.issue.status, status);
      });
    });
  }

  Deno.test(`${name} is refused without a postal address`, async () => {
    await withEnv({ NEWSLETTER_POSTAL_ADDRESS: undefined }, async () => {
      const t = setup(auth, status);
      const response = await t.post(request(name));
      assertStringIncludes(JSON.stringify(response.body), 'NEWSLETTER_POSTAL_ADDRESS');
      assertEquals(t.mailed, []);
      assertEquals(t.calls, []);
    });
  });
}

Deno.test('the cron key cannot start a send, and an admin cannot tick', async () => {
  await withEnv({}, async () => {
    const cron = setup(CRON);
    assertEquals((await cron.post(request('start'))).status, 403);
    const admin = setup(ADMIN);
    assertEquals((await admin.post({ action: 'tick' })).status, 403);
    assertEquals([...cron.mailed, ...admin.mailed], []);
    assertEquals(admin.tables.newsletter_scheduler, []);
  });
});

Deno.test('a tick is recorded even while sending is off, and overview reports it', async () => {
  await withEnv({ NEWSLETTER_SEND_ENABLED: undefined }, async () => {
    const admin = setup(ADMIN);
    const scheduler = async () => (await admin.post({ action: 'overview' })).body.scheduler;
    assertEquals(await scheduler(), { last_tick_at: null, stale: true, batch_size: 50 });

    const cron = setup(CRON);
    await cron.post({ action: 'tick' });
    assertEquals(cron.tables.newsletter_scheduler, [{ id: true, last_tick_at: ago(0) }]);

    admin.tables.newsletter_scheduler = cron.tables.newsletter_scheduler;
    assertEquals((await scheduler()).stale, false);
    admin.tables.newsletter_scheduler = [{ id: true, last_tick_at: ago(16) }];
    assertEquals((await scheduler()).stale, true);
  });
});

Deno.test('counting recipients first records consent for clicks that lack it', async () => {
  await withEnv({}, async () => {
    const t = setup(ADMIN);
    await t.post({ action: 'audience', issue_id: ISSUE_ID });
    assert(
      t.calls.indexOf('record_newsletter_click_consent') <
        t.calls.indexOf('newsletter_issue_audience')
    );
    assertEquals(t.calls.length, 2);
  });
});

/** Each test gets its own service with sending on. */
const sendingTest = (name: string, run: () => Promise<void>) =>
  Deno.test(name, () => withEnv({}, run));

sendingTest('a double click starts an issue once', async () => {
  const t = setup(ADMIN);
  const responses = await Promise.all([t.post(request('start')), t.post(request('start'))]);
  assertEquals(responses.map((r) => r.status).sort(), [200, 409]);
  assertEquals(t.mailed, ['reader@example.com']);
  assertEquals(t.calls.filter((c) => c === 'claim_newsletter_issue_recipient').length, 2);
});

for (const [why, change, body, message] of [
  ['it was never tested', { tested_hash: null }, {}, 'test of this version first'],
  ['it was edited after the test', { content_hash: 'v2' }, { content_hash: 'v2' }, 'test of this'],
  ['the admin was looking at an older version', {}, { content_hash: 'v0' }, 'changed since'],
  ['the count is not the one confirmed', {}, { confirmed_count: 2 }, 'would now go to 1, not 2'],
  ['it has been sent', { status: 'sent' }, {}, 'already sent'],
  ['it is already sending', { status: 'sending' }, {}, 'already sending'],
] as [string, Row, Row, string][]) {
  sendingTest(`start is refused when ${why}`, async () => {
    const t = setup(ADMIN);
    Object.assign(t.issue, change);
    const before = { ...t.issue };
    const response = await t.post({ ...request('start'), ...body });
    assertEquals(response.status, 409);
    assertStringIncludes(response.body.error, message);
    assertEquals(t.mailed, []);
    assertEquals(t.issue, before);
  });
}

sendingTest('an edit saved while start is running is not sent', async () => {
  const t = setup(ADMIN);
  t.onAudience = () => (t.issue.content_hash = 'v2');
  assertEquals((await t.post(request('start'))).status, 409);
  assertEquals(t.mailed, []);
  assertEquals(t.issue.status, 'draft');
});

for (const status of ['draft', 'stopped', 'sent']) {
  sendingTest(`continue and stop are refused for a ${status} issue`, async () => {
    const t = setup(ADMIN, status);
    for (const action of ['continue', 'stop']) {
      const response = await t.post(request(action));
      assertEquals(response.status, 409);
      assertStringIncludes(response.body.error, 'not sending');
    }
    assertEquals(t.mailed, []);
    assertEquals(t.issue.status, status);
  });
}

sendingTest('stop takes effect at the next recipient and is not overwritten', async () => {
  const t = setup(ADMIN, 'sending');
  t.readers = ['a@example.com', 'b@example.com'];
  let stopped = 0;
  t.respond = async () => {
    stopped = (await t.post(request('stop'))).status;
    return new Response('{"id":"r1"}', { status: 200 });
  };
  await t.post(request('continue'));
  assertEquals(stopped, 200);
  assertEquals(t.mailed, ['a@example.com']);
  assertEquals(t.issue.status, 'stopped');
});

sendingTest('a refusal that applies to everyone stops the issue and frees the claim', async () => {
  const t = setup(ADMIN, 'sending');
  t.respond = () => new Response('bad key', { status: 401 });
  const response = await t.post(request('continue'));
  assertEquals(response.body.end, 'halted');
  assertEquals(t.issue.status, 'stopped');
  assertStringIncludes(String(t.issue.last_error), 'Resend 401');
  assertEquals(t.tables.newsletter_deliveries, []);
});

sendingTest('three refusals in a row stop the issue and stay on record', async () => {
  const t = setup(ADMIN, 'sending');
  t.readers = ['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com'];
  t.respond = () => new Response('no', { status: 422 });
  await t.post(request('continue'));
  assertEquals(t.issue.status, 'stopped');
  assertEquals(
    t.tables.newsletter_deliveries.map((d) => d.status),
    ['failed', 'failed', 'failed']
  );
  assertEquals(t.readers, ['d@example.com']);
});

sendingTest('an issue is sent once nobody is left and nothing is in flight', async () => {
  const t = setup(ADMIN, 'sending');
  await t.post(request('continue'));
  assertEquals(t.issue.status, 'sent');
  assertEquals(t.issue.completed_at, ago(0));
  assertEquals(
    t.tables.newsletter_deliveries.map((d) => d.status),
    ['sent']
  );
});

sendingTest('an issue is not sent while someone is left', async () => {
  const t = setup(ADMIN, 'sending');
  t.locked = 1;
  const response = await t.post(request('continue'));
  assertEquals(response.body.end, 'drained');
  assertEquals(t.issue.status, 'sending');
});

sendingTest('an issue is not sent while another worker has one in flight', async () => {
  const t = setup(ADMIN, 'sending');
  t.delivery({ issue_id: ISSUE_ID, status: 'claimed', claimed_at: ago(1) });
  await t.post(request('continue'));
  assertEquals(t.issue.status, 'sending');
});

sendingTest('a tick gives up on an old claim, never mails it, and can then finish', async () => {
  const t = setup(CRON, 'sending');
  const old = t.delivery({ issue_id: ISSUE_ID, status: 'claimed', claimed_at: ago(16) });
  const response = await t.post({ action: 'tick' });
  assertEquals(response.body.expired_claims, 1);
  assertEquals(old.status, 'unknown');
  assertEquals(t.mailed, ['reader@example.com']);
  assertEquals(t.issue.status, 'sent');
});

for (const [what, rows, sends] of [
  ['waits after a refusal within the hour', [['failed', 59]], false],
  ['waits after an unanswered send', [['unknown', 1]], false],
  ['resumes an hour later', [['failed', 61]], true],
  [
    'resumes once a later send worked',
    [
      ['failed', 30],
      ['sent', 10],
    ],
    true,
  ],
  [
    'still waits when the refusal came last',
    [
      ['sent', 30],
      ['failed', 10],
    ],
    false,
  ],
] as [string, [string, number][], boolean][]) {
  sendingTest(`nurture ${what}`, async () => {
    const t = setup(CRON);
    t.nurture = ['new@example.com'];
    for (const [status, minutes] of rows) {
      t.delivery({ nurture_step: 'thesis', status, finished_at: ago(minutes) });
    }
    const response = await t.post({ action: 'tick' });
    assertEquals(t.mailed, sends ? ['new@example.com'] : []);
    assertEquals(typeof response.body.runs.nurture, sends ? 'undefined' : 'string');
  });
}

sendingTest('a refused issue email does not hold up nurture', async () => {
  const t = setup(CRON);
  t.nurture = ['new@example.com'];
  t.delivery({ issue_id: ISSUE_ID, status: 'failed', finished_at: ago(5) });
  await t.post({ action: 'tick' });
  assertEquals(t.mailed, ['new@example.com']);
});
