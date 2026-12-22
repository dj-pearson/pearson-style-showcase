import { assertEquals, assert } from '../_shared/test-asserts.ts';
import { fakeLeadDeps, leadRequest } from '../_shared/fake-lead-deps.ts';
import { notifyOwner } from '../_shared/leads.ts';
import { createAuditRequestHandler } from './handler.ts';

const answers = {
  submission_id: '4fa85f64-5717-4562-b3fc-2c963f66afa6',
  name: 'Jane Doe',
  email: 'jane@example.com',
  seat_count: 12,
  crm: 'hubspot',
  ladder_rung: 1,
  biggest_complaint: 'Nobody <b>logs</b> calls.',
  cta_id: 'what-crm-automation-costs',
  referring_page: '/news/what-crm-automation-costs',
  attribution: { landing_page: '/', utm_campaign: 'launch' },
};

Deno.test('an intake writes one audit_requests row, then emails the owner only', async () => {
  const fake = fakeLeadDeps();
  const response = await createAuditRequestHandler(() => fake.deps)(leadRequest(answers));

  assertEquals(response.status, 200);
  assertEquals(await response.json(), { success: true, notified: true });
  assertEquals(fake.events, ['insert audit_requests', 'email owner@example.com']);

  const [row] = fake.tables.audit_requests;
  assertEquals(row.seat_count, 12);
  assertEquals(row.crm, 'hubspot');
  assertEquals(row.ladder_rung, 1);
  assertEquals(row.cta_id, 'what-crm-automation-costs');
  assertEquals(row.referring_page, '/news/what-crm-automation-costs');
  assertEquals(row.utm_campaign, 'launch');
  assertEquals(row.scorecard_result_id, null);
  assertEquals(row.notification_status, 'sent');
  assert(!fake.emails[0].html.includes('<b>logs</b>'), 'submitted markup must be escaped');
});

Deno.test('a scorecard result id is stored, and a mangled one is dropped', async () => {
  const fake = fakeLeadDeps();
  const handler = createAuditRequestHandler(() => fake.deps);
  await handler(leadRequest({ ...answers, scorecard_result_id: 'res_1-a' }));
  await handler(
    leadRequest({ ...answers, submission_id: undefined, scorecard_result_id: '../<x>' })
  );
  assertEquals(
    fake.tables.audit_requests.map((r) => r.scorecard_result_id),
    ['res_1-a', null]
  );
});

Deno.test('an intent is stored and emailed', async () => {
  const fake = fakeLeadDeps();
  const handler = createAuditRequestHandler(() => fake.deps);
  await handler(leadRequest({ ...answers, intent: 'supervision' }));
  assertEquals(fake.tables.audit_requests[0].intent, 'supervision');
  assert(fake.emails[0].html.includes('supervision'), 'the owner email names the intent');
});

Deno.test('without a known intent the column is not written at all', async () => {
  const fake = fakeLeadDeps();
  const handler = createAuditRequestHandler(() => fake.deps);
  for (const intent of [undefined, null, '', 'Supervision', '<b>', 7]) {
    await handler(leadRequest({ ...answers, submission_id: undefined, intent }));
  }
  assertEquals(fake.tables.audit_requests.length, 6);
  assert(
    fake.tables.audit_requests.every((row) => !('intent' in row)),
    'a database without the column must still take ordinary requests'
  );
});

Deno.test('a failed insert is a 500 and sends nothing', async () => {
  const fake = fakeLeadDeps();
  fake.fail.insert = true;
  const response = await createAuditRequestHandler(() => fake.deps)(leadRequest(answers));
  assertEquals(response.status, 500);
  assertEquals(fake.events, []);
});

Deno.test(
  'a mail failure keeps the request and flags it; a double click adds nothing',
  async () => {
    const fake = fakeLeadDeps();
    const handler = createAuditRequestHandler(() => fake.deps);
    fake.fail.email = true;
    const response = await handler(leadRequest(answers));
    assertEquals(await response.json(), { success: true, notified: false });
    assertEquals(fake.tables.audit_requests[0].notification_status, 'failed');

    fake.fail.email = false;
    await handler(leadRequest(answers));
    await handler(leadRequest(answers));
    assertEquals(fake.tables.audit_requests.length, 1);
    assertEquals(fake.emails.length, 1);
  }
);

Deno.test('a repeat whose first request is still pending is not reported as notified', async () => {
  const fake = fakeLeadDeps();
  const handler = createAuditRequestHandler(() => fake.deps);
  await handler(leadRequest(answers));
  assertEquals((await (await handler(leadRequest(answers))).json()).notified, true);

  fake.tables.audit_requests[0].notification_status = 'pending';
  assertEquals(await (await handler(leadRequest(answers))).json(), {
    success: true,
    notified: false,
  });
  assertEquals(fake.emails.length, 1);
});

Deno.test('bad answers are refused and stored nowhere', async () => {
  const fake = fakeLeadDeps();
  const handler = createAuditRequestHandler(() => fake.deps);
  for (const bad of [
    { ...answers, seat_count: 0 },
    { ...answers, seat_count: 2.5 },
    { ...answers, seat_count: '12' },
    { ...answers, crm: '<script>' },
    { ...answers, ladder_rung: -1 },
    { ...answers, biggest_complaint: 'meh' },
    { ...answers, email: 'nope' },
  ]) {
    assertEquals((await handler(leadRequest(bad))).status, 400);
  }
  assertEquals(fake.tables, {});
});

Deno.test('GET is refused and the sixth request in an hour is limited', async () => {
  const fake = fakeLeadDeps();
  const handler = createAuditRequestHandler(() => fake.deps);
  assertEquals((await handler(new Request('http://localhost/lead'))).status, 405);

  const statuses: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    statuses.push((await handler(leadRequest(answers, '10.9.9.9'))).status);
  }
  assertEquals(statuses, [200, 200, 200, 200, 200, 429]);
});

Deno.test('a mail provider that never answers counts as not notified', async () => {
  const fake = fakeLeadDeps();
  fake.deps.sendEmail = () => new Promise(() => {});
  const errors: string[] = [];
  const sent = await notifyOwner(
    fake.deps,
    'audit_requests',
    'x',
    { subject: 's', html: 'h' },
    { error: (m) => errors.push(m) },
    20
  );
  assertEquals(sent, false);
  assertEquals(errors.length, 1);
});
