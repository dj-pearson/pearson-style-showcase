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

/**
 * A database in which every action has everything it needs to send one email,
 * so the gate is the only thing in the way. It answers the queries handler.ts
 * makes and records what was called.
 */
function setup(auth: typeof ADMIN | typeof CRON, status = 'draft') {
  const calls: string[] = [];
  const mailed: string[] = [];
  const ticks: unknown[] = [];
  const issue = {
    id: ISSUE_ID,
    subject: 'Hello',
    body_markdown: 'Text',
    content_hash: 'v1',
    tested_hash: 'v1',
    status,
    include_legacy: false,
    approved_at: '2026-12-21T10:00:00Z',
  };
  let waiting = 1;

  const from = (table: string) => {
    let change: Record<string, unknown> | null = null;
    let one = false;
    const answer = () => {
      if (table === 'newsletter_scheduler') return ticks.length ? ticks[0] : null;
      if (table === 'newsletter_deliveries') return change || one ? { id: 'd1' } : [];
      if (change) Object.assign(issue, change);
      return one ? issue : [issue];
    };
    const query: Record<string, unknown> = {
      update(patch: Record<string, unknown>) {
        change = patch;
        calls.push(`update ${table}`);
        return query;
      },
      upsert(row: unknown) {
        ticks[0] = row;
        return Promise.resolve({ error: null });
      },
      then: (resolve: (r: unknown) => unknown) =>
        Promise.resolve({ data: answer(), error: null }).then(resolve),
    };
    for (const name of ['select', 'eq', 'neq', 'in', 'not', 'gte', 'order', 'limit']) {
      query[name] = () => query;
    }
    for (const name of ['maybeSingle', 'single']) {
      query[name] = () => {
        one = true;
        return query;
      };
    }
    return query;
  };

  const rpc = (name: string) => {
    calls.push(name);
    const claim = () =>
      waiting-- > 0
        ? [{ delivery_id: 'd1', subscriber_id: ISSUE_ID, email: 'reader@example.com' }]
        : [];
    const data: Record<string, () => unknown> = {
      newsletter_issue_audience: () => [{ double_opt_in: Math.max(waiting, 0), legacy: 0 }],
      claim_newsletter_issue_recipient: claim,
      claim_newsletter_nurture_recipient: claim,
      newsletter_delivery_counts: () => [],
      expire_newsletter_claims: () => 0,
      record_newsletter_click_consent: () => 0,
    };
    return Promise.resolve({ data: data[name](), error: null });
  };

  const deps: SendDeps = {
    db: { from, rpc },
    authorize: () => Promise.resolve(auth),
    fetch: (_url, init) => {
      mailed.push(JSON.parse(String(init?.body)).to[0]);
      return Promise.resolve(new Response('{"id":"r1"}', { status: 200 }));
    },
  };
  const post = async (body: Record<string, unknown>) => {
    const response = await createSendHandler(() => deps)(
      new Request('http://localhost/newsletter-send', {
        method: 'POST',
        body: JSON.stringify(body),
      })
    );
    return { status: response.status, body: await response.json() };
  };
  return { post, calls, mailed, ticks, issue };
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
    assertEquals(admin.ticks, []);
  });
});

Deno.test('a tick is recorded even while sending is off, and overview reports it', async () => {
  await withEnv({ NEWSLETTER_SEND_ENABLED: undefined }, async () => {
    const admin = setup(ADMIN);
    const before = (await admin.post({ action: 'overview' })).body.scheduler;
    assertEquals(before, { last_tick_at: null, stale: true, batch_size: 50 });

    const cron = setup(CRON);
    await cron.post({ action: 'tick' });
    assertEquals(cron.ticks.length, 1);

    admin.ticks[0] = cron.ticks[0];
    assertEquals((await admin.post({ action: 'overview' })).body.scheduler.stale, false);
    admin.ticks[0] = { last_tick_at: new Date(Date.now() - 16 * 60_000).toISOString() };
    assertEquals((await admin.post({ action: 'overview' })).body.scheduler.stale, true);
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
