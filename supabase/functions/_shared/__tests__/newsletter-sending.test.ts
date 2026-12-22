import { assert, assertEquals, assertStringIncludes, assertThrows } from '../test-asserts.ts';
import { isSendingEnabled, loadSendConfig, postalAddress } from '../newsletter-config.ts';
import { consentRecord, parseNewsletterSource } from '../newsletter-consent.ts';
import {
  type BatchDeps,
  type Claim,
  renderForSubscriber,
  runBatch,
  type SendResult,
  sendViaResend,
} from '../newsletter-delivery.ts';
import { markdownToEmailHtml, markdownToEmailText } from '../newsletter-markdown.ts';
import { dueNurtureSteps, NURTURE_GRACE_DAYS, NURTURE_STEPS } from '../newsletter-nurture.ts';
import { verifyUnsubscribeToken } from '../newsletter-tokens.ts';

const DAY = 24 * 60 * 60 * 1000;
const ENV: Record<string, string> = {
  NEWSLETTER_SEND_ENABLED: 'true',
  NEWSLETTER_POSTAL_ADDRESS: 'PO Box 1\nDes Moines, IA',
  NEWSLETTER_TOKEN_SECRET: 'secret',
  RESEND_API: 'key',
};
const env =
  (over: Record<string, string | undefined> = {}) =>
  (name: string) =>
    ({ ...ENV, ...over })[name];
const CONFIG = { postalAddress: 'PO Box 1', tokenSecret: 'secret', resendKey: 'key' };

// --- the switch -------------------------------------------------------------

Deno.test('sending is off unless the switch is exactly true', () => {
  for (const value of [undefined, '', 'TRUE', 'True', '1', 'yes', ' true', 'true ', 'false']) {
    assertEquals(isSendingEnabled(env({ NEWSLETTER_SEND_ENABLED: value })), false, String(value));
    assertEquals(loadSendConfig(env({ NEWSLETTER_SEND_ENABLED: value })).ok, false);
  }
  assertEquals(loadSendConfig(env()).ok, true);
});

Deno.test('sending is refused without an address, a signing secret or a Resend key', () => {
  for (const name of ['NEWSLETTER_POSTAL_ADDRESS', 'NEWSLETTER_TOKEN_SECRET', 'RESEND_API']) {
    for (const value of [undefined, '  \n ']) {
      const result = loadSendConfig(env({ [name]: value }));
      assert(!result.ok);
      if (!result.ok) assertEquals(result.missing, [name]);
    }
  }
});

Deno.test('a multi-line address becomes one line', () => {
  assertEquals(postalAddress(env()), 'PO Box 1, Des Moines, IA');
});

// --- consent ----------------------------------------------------------------

Deno.test('an unknown consent basis is refused, not coerced', () => {
  for (const basis of ['Double_Opt_In', 'double_opt_in ', 'imported', '', null, undefined]) {
    assertThrows(() => consentRecord(basis, '2026-12-21T00:00:00Z'));
  }
  assertEquals(consentRecord('double_opt_in', '2026-12-21T00:00:00Z'), {
    consent_basis: 'double_opt_in',
    consented_at: '2026-12-21T00:00:00Z',
  });
});

Deno.test('source is optional, and an undeclared one is distinguishable from none', () => {
  assertEquals(parseNewsletterSource(undefined), null);
  assertEquals(parseNewsletterSource('scorecard'), 'scorecard');
  assertEquals(parseNewsletterSource('calculator'), 'calculator');
  assertEquals(parseNewsletterSource('partner-list'), undefined);
  assertEquals(parseNewsletterSource(['scorecard']), undefined);
});

// --- nurture schedule -------------------------------------------------------

Deno.test('no two steps can be due for one person at once', () => {
  assertEquals(NURTURE_STEPS.length, 3);
  for (let i = 1; i < NURTURE_STEPS.length; i++) {
    const gap = NURTURE_STEPS[i].daysAfterConfirm - NURTURE_STEPS[i - 1].daysAfterConfirm;
    assert(gap > NURTURE_GRACE_DAYS, `${NURTURE_STEPS[i].id} is only ${gap} days after`);
  }
  assertEquals(new Set(NURTURE_STEPS.map((s) => s.id)).size, 3);
});

Deno.test('a step is due from its delay after confirmed_at until the grace runs out', () => {
  const now = new Date('2026-12-21T15:00:00Z'); // a Monday
  const due = dueNurtureSteps(now);
  assertEquals(
    due.map((d) => [d.step.id, d.previousStepId]),
    [
      ['thesis', null],
      ['ladder', 'thesis'],
      ['audit', 'ladder'],
    ]
  );
  const isDue = (daysAgo: number, i: number) => {
    const at = new Date(now.getTime() - daysAgo * DAY).toISOString();
    return at > due[i].after && at <= due[i].before;
  };
  assertEquals(isDue(2.9, 0), false);
  assertEquals(isDue(3, 0), true);
  assertEquals(isDue(6.9, 0), true);
  assertEquals(isDue(7.1, 0), false);
  // Confirmed months ago, sending switched on today: nothing.
  assertEquals(
    [0, 1, 2].some((i) => isDue(90, i)),
    false
  );
});

Deno.test('nurture waits for weekday sending hours', () => {
  assertEquals(dueNurtureSteps(new Date('2026-12-20T15:00:00Z')).length, 0); // Sunday
  assertEquals(dueNurtureSteps(new Date('2026-12-21T03:00:00Z')).length, 0);
});

// --- markdown ---------------------------------------------------------------

Deno.test('markdown renders the supported subset and escapes the rest', () => {
  const md =
    '# Title\nIntro **bold** and [a link](https://x.test/?a=1&b=2).\n- one\n- two\n\n<script>alert(1)</script> [bad](javascript:alert(1))';
  const html = markdownToEmailHtml(md);
  assertStringIncludes(html, '>Title</h2>');
  assertStringIncludes(html, '<strong>bold</strong>');
  assertStringIncludes(html, 'href="https://x.test/?a=1&amp;b=2"');
  assertEquals(html.split('<li').length - 1, 2);
  assert(!html.includes('<script>'));
  assert(!html.includes('href="javascript:'));
  assertStringIncludes(markdownToEmailText(md), 'Intro bold and a link: https://x.test/?a=1&b=2.');
});

// --- one email --------------------------------------------------------------

Deno.test('every rendered email has a signed one-click unsubscribe and the address', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  for (const step of NURTURE_STEPS) {
    const email = await renderForSubscriber(step, { subscriberId: id, email: 'a@x.test' }, CONFIG);
    const url = email.headers['List-Unsubscribe'].match(/^<([^>]+)>/)![1];
    const token = new URL(url).searchParams.get('token');
    assertEquals(await verifyUnsubscribeToken(token, CONFIG.tokenSecret), id);
    assertEquals(email.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    assertStringIncludes(email.html, 'PO Box 1');
    assertStringIncludes(email.text, 'Unsubscribe: https://danpearson.net/newsletter/unsubscribe');
  }
});

Deno.test('Resend answers are sorted into sent, failed, unknown and blocked', async () => {
  const email = { to: 'a@x.test', subject: 's', html: 'h', text: 't', headers: {} };
  const seen: Request[] = [];
  const answer = async (reply: () => Response) => {
    const fake = ((url: string, init: RequestInit) => {
      seen.push(new Request(url, init));
      return Promise.resolve().then(reply);
    }) as typeof fetch;
    return await sendViaResend(email, CONFIG, 'delivery-1', fake);
  };
  const status = async (code: number) => await answer(() => new Response('{}', { status: code }));

  assertEquals(await answer(() => new Response('{"id":"re_1"}')), {
    outcome: 'sent',
    providerId: 're_1',
  });
  assertEquals((await answer(() => new Response('not json'))).outcome, 'sent');
  assertEquals((await status(422)).outcome, 'failed');
  assertEquals((await status(500)).outcome, 'unknown');
  assertEquals((await status(409)).outcome, 'unknown');
  for (const [code, temporary] of [
    [429, true],
    [401, false],
    [403, false],
  ] as const) {
    const r = await status(code);
    assert(r.outcome === 'blocked' && r.temporary === temporary, String(code));
  }
  const dropped = await answer(() => {
    throw new TypeError('connection reset');
  });
  assertEquals(dropped.outcome, 'unknown');
  assertEquals(seen.length, 9, 'one request per call, never a retry');
  assertEquals(seen[0].headers.get('Idempotency-Key'), 'delivery-1');
});

// --- the batch --------------------------------------------------------------

/** An in-memory ledger with the same once-per-person rule as the table. */
function ledger(people: string[], answer: (email: string) => SendResult | Promise<SendResult>) {
  const rows = new Map<string, string>();
  const mailed: string[] = [];
  let clock = 0;
  const deps: BatchDeps = {
    claim() {
      const email = people.find((p) => !rows.has(p));
      if (!email) return Promise.resolve(null);
      rows.set(email, 'claimed');
      return Promise.resolve({ deliveryId: email, subscriberId: email, email } as Claim);
    },
    async send(claim) {
      mailed.push(claim.email);
      return await answer(claim.email);
    },
    record(id, result) {
      rows.set(id, result.outcome);
      return Promise.resolve();
    },
    release(id) {
      rows.delete(id);
      return Promise.resolve();
    },
    sleep(ms) {
      clock += ms;
      return Promise.resolve();
    },
    now: () => clock,
  };
  return { deps, rows, mailed };
}
const SENT: SendResult = { outcome: 'sent', providerId: null };
const NO_LIMIT = { max: 100, deadline: Infinity };
const people = (n: number) => Array.from({ length: n }, (_, i) => `r${i}@x.test`);

Deno.test('batches are bounded, and the next one resumes where the last stopped', async () => {
  const l = ledger(people(5), () => SENT);
  assertEquals((await runBatch(l.deps, { max: 2, deadline: Infinity })).end, 'paused');
  assertEquals(l.mailed.length, 2);
  const rest = await runBatch(l.deps, NO_LIMIT);
  assertEquals([rest.sent, rest.end], [3, 'drained']);
  assertEquals((await runBatch(l.deps, NO_LIMIT)).sent, 0);
  assertEquals(l.mailed, people(5));
});

Deno.test('a batch stops claiming at its deadline', async () => {
  const l = ledger(people(10), () => SENT);
  const r = await runBatch(l.deps, { max: 100, deadline: 1500 });
  assertEquals([r.sent, r.end], [3, 'paused']);
});

Deno.test(
  'a crash while sending or recording leaves the claim, and nobody is mailed again',
  async () => {
    for (const breakAt of ['send', 'record'] as const) {
      const l = ledger(people(2), () => SENT);
      const original = l.deps[breakAt];
      Object.assign(l.deps, { [breakAt]: () => Promise.reject(new Error('process died')) });
      let threw = false;
      await runBatch(l.deps, NO_LIMIT).catch(() => (threw = true));
      assert(threw);
      assertEquals(l.rows.get('r0@x.test'), 'claimed');

      Object.assign(l.deps, { [breakAt]: original });
      await runBatch(l.deps, NO_LIMIT);
      assertEquals(l.rows.get('r0@x.test'), 'claimed', 'not marked sent');
      assertEquals(l.mailed.filter((m) => m === 'r0@x.test').length, breakAt === 'send' ? 0 : 1);
    }
  }
);

Deno.test('an unanswered send is recorded as unknown and not retried', async () => {
  const l = ledger(people(2), (e) =>
    e.startsWith('r0') ? { outcome: 'unknown', error: 'timeout' } : SENT
  );
  const r = await runBatch(l.deps, NO_LIMIT);
  assertEquals([r.sent, r.unknown, r.end], [1, 1, 'drained']);
  await runBatch(l.deps, NO_LIMIT);
  assertEquals(l.mailed, people(2));
});

Deno.test('a bad key or rate limit releases the claim and stops', async () => {
  for (const temporary of [true, false]) {
    const l = ledger(people(3), () => ({ outcome: 'blocked', error: 'no', temporary }));
    const r = await runBatch(l.deps, NO_LIMIT);
    assertEquals(r.end, temporary ? 'paused' : 'halted');
    assertEquals([l.mailed.length, l.rows.size], [1, 0]);
  }
});

Deno.test(
  'three problems in a row halt the run; a success in between resets the count',
  async () => {
    const bad = ledger(people(10), () => ({ outcome: 'failed', error: 'nope' }));
    const r = await runBatch(bad.deps, NO_LIMIT);
    assertEquals([r.failed, r.end, r.error], [3, 'halted', 'nope']);

    const mixed = ledger(people(9), (e) =>
      Number(e[1]) % 3 === 0 ? SENT : { outcome: 'failed', error: 'nope' }
    );
    assertEquals((await runBatch(mixed.deps, NO_LIMIT)).end, 'drained');
  }
);
