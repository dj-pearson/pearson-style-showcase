import { assert, assertEquals, assertStringIncludes } from '../_shared/test-asserts.ts';
import { fakeTableDb, type FakeTableRow } from '../_shared/fake-table-db.ts';
import { EmailRefused, type OutgoingEmail } from '../_shared/leads.ts';
import { SCORECARD_CHECKS } from '../_shared/scorecard.ts';
import { TRIAGE_CONSENT } from '../_shared/triage-consent.ts';
import { createTriageHandler, type TriageDeps } from './handler.ts';

const RESULT = '11111111-1111-4111-8111-111111111111';
const REQUEST = '22222222-2222-4222-8222-222222222222';
const answers = Object.fromEntries(SCORECARD_CHECKS.map(({ id }) => [id, 1]));

const modelAnswer = {
  findings: [
    { cite: 'call-logging', text: 'Most calls never reach the CRM.' },
    { cite: 'made-up', text: 'You need a new CRM.' },
  ],
  firstFix: { cite: 'call-logging', text: 'Log calls automatically.' },
};

const request = (over: FakeTableRow = {}): FakeTableRow => ({
  id: REQUEST,
  result_id: RESULT,
  email: 'jane@example.com',
  status: 'sent',
  triage_consent: TRIAGE_CONSENT,
  created_at: '2026-12-20T10:00:00Z',
  ...over,
});

let admin = 0;

function setup(requests: FakeTableRow[] = [request()]) {
  const tables = {
    crm_audit_results: { rows: [{ id: RESULT, answers }] as FakeTableRow[] },
    crm_audit_report_requests: { rows: requests },
    audit_triage_drafts: {
      rows: [] as FakeTableRow[],
      unique: ['report_request_id'],
      defaults: () => ({ status: 'draft', version: 1, last_error: null, sent_at: null }),
    },
  };
  const fake = fakeTableDb(tables);
  const emails: OutgoingEmail[] = [];
  const prompts: string[] = [];
  const mode = {
    email: 'ok' as 'ok' | 'refused' | 'dropped' | 'silent',
    admin: true,
    answer: modelAnswer as unknown,
  };
  const userId = `admin-${++admin}`;
  const deps: TriageDeps = {
    db: fake.db,
    authorize: () =>
      Promise.resolve(
        mode.admin
          ? { ok: true, userId }
          : { ok: false, response: new Response('{"error":"mfa_required"}', { status: 403 }) }
      ),
    askModel({ user }) {
      prompts.push(user);
      return Promise.resolve({ json: mode.answer, provider: 'claude', model: 'a-model' });
    },
    sendEmail(email) {
      if (mode.email === 'refused') return Promise.reject(new EmailRefused('no'));
      if (mode.email === 'dropped') return Promise.reject(new Error('reset'));
      if (mode.email === 'silent') return new Promise(() => {});
      emails.push(email);
      return Promise.resolve();
    },
    postalAddress: '',
    now: () => new Date('2026-12-22T09:00:00Z'),
  };
  const handler = createTriageHandler(() => deps, 5);
  const post = async (body: unknown) => {
    const response = await handler(
      new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body) })
    );
    return { status: response.status, body: await response.json() };
  };
  const generate = async () =>
    (await post({ action: 'generate', result_id: RESULT })).body.draft as {
      id: string;
      version: number;
      content: { note: string; findings: unknown[]; firstFix: unknown };
    };
  const draftRow = () => tables.audit_triage_drafts.rows[0];
  return { ...fake, tables, emails, prompts, mode, post, generate, draftRow };
}

Deno.test('nobody but an admin at aal2 gets past the door', async () => {
  const t = setup();
  t.mode.admin = false;
  assertEquals((await t.post({ action: 'generate', result_id: RESULT })).status, 403);
  assertEquals(t.writes, []);
  assertEquals(t.prompts, []);
});

Deno.test('generate stores a draft, records what it dropped, and emails nothing', async () => {
  const t = setup();
  const { status, body } = await t.post({ action: 'generate', result_id: RESULT });
  assertEquals(status, 200);
  assertEquals(body.draft.status, 'draft');
  assertEquals(body.draft.model, 'a-model');
  assertEquals(body.draft.content.findings.length, 1);
  assertEquals(body.draft.dropped[0].cite, 'made-up');
  assertEquals(t.emails, []);
  // The address is not the model's business.
  assert(!t.prompts[0].includes('jane'));
});

Deno.test('nothing is emailed while a draft is a draft, whatever else is called', async () => {
  const t = setup();
  const draft = await t.generate();
  const edit = { draft_id: draft.id, version: 1, content: { ...draft.content, note: 'Hello.' } };
  assertEquals((await t.post({ action: 'save', ...edit })).status, 200);
  assertEquals((await t.post({ action: 'send', ...edit })).status, 400);
  assertEquals((await t.post({ action: 'generate', result_id: RESULT })).status, 409);
  assertEquals((await t.post({ action: 'discard', draft_id: draft.id })).status, 200);
  assertEquals(t.emails, []);

  // The claim comes first: when it can't be written, nothing goes out.
  const again = await t.generate();
  t.state.failOn = 'update audit_triage_drafts';
  const failed = await t.post({
    action: 'approve',
    draft_id: again.id,
    version: 1,
    content: again.content,
  });
  assertEquals(failed.status, 500);
  assertEquals(t.draftRow().status, 'draft');
  assertEquals(t.emails, []);
});

Deno.test('someone who was promised one email gets no draft and no second email', async () => {
  // A row from before the box existed has no triage_consent.
  const t = setup([request({ triage_consent: null })]);
  const refused = await t.post({ action: 'generate', result_id: RESULT });
  assertEquals(refused.status, 409);
  assertEquals(t.prompts, []);

  // The same when consent is withdrawn after the draft was made.
  const u = setup();
  const draft = await u.generate();
  u.tables.crm_audit_report_requests.rows[0].triage_consent = null;
  const { status } = await u.post({
    action: 'approve',
    draft_id: draft.id,
    version: 1,
    content: draft.content,
  });
  assertEquals(status, 409);
  assertEquals(u.emails, []);
});

Deno.test('approve sends the edited text once, however often it is pressed', async () => {
  const t = setup();
  const draft = await t.generate();
  const approve = {
    action: 'approve',
    draft_id: draft.id,
    version: 1,
    content: { ...draft.content, note: 'I read this myself.' },
  };
  const results = await Promise.all([t.post(approve), t.post(approve), t.post(approve)]);
  assertEquals(results.map(({ status }) => status).sort(), [200, 409, 409]);
  assertEquals((await t.post({ ...approve, version: 2 })).status, 409);
  assertEquals(t.emails.length, 1);
  assertEquals(t.emails[0].to, 'jane@example.com');
  assertStringIncludes(t.emails[0].text!, 'I read this myself.');
  const row = t.draftRow();
  assertEquals(row.status, 'sent');
  assertEquals(row.sent_at, '2026-12-22T09:00:00.000Z');
  assert(String(row.approved_by).startsWith('admin-'));
  assertEquals((await t.post({ action: 'discard', draft_id: draft.id })).status, 409);
});

Deno.test('approving a version that has been edited since is refused', async () => {
  const t = setup();
  const draft = await t.generate();
  const body = { draft_id: draft.id, version: 1, content: draft.content };
  assertEquals((await t.post({ action: 'save', ...body })).body.draft.version, 2);
  assertEquals((await t.post({ action: 'approve', ...body })).status, 409);
  assertEquals(t.emails, []);
});

Deno.test('the checks run again on the edited text', async () => {
  const t = setup();
  const draft = await t.generate();
  const approve = (content: unknown) =>
    t.post({ action: 'approve', draft_id: draft.id, version: 1, content });
  const uncited = await approve({
    ...draft.content,
    findings: [{ cite: 'my-hunch', text: 'Something else.' }],
  });
  assertEquals(uncited.status, 400);
  const banned = await approve({ ...draft.content, note: 'Unlocking your pipeline.' });
  assertEquals(banned.status, 409);
  assertStringIncludes(banned.body.error, 'unlock');
  assertEquals((await approve({ ...draft.content, findings: [] })).status, 409);
  assertEquals(t.draftRow().status, 'draft');
  assertEquals(t.emails, []);
});

Deno.test('a refused email goes back to draft; an unanswered one is never resent', async () => {
  const t = setup();
  const draft = await t.generate();
  const approve = (version: number) =>
    t.post({ action: 'approve', draft_id: draft.id, version, content: draft.content });
  t.mode.email = 'refused';
  assertEquals((await approve(1)).body.status, 'draft');
  assertEquals(t.draftRow().approved_by, null);

  for (const silence of ['dropped', 'silent'] as const) {
    const u = setup();
    const { id, content } = await u.generate();
    u.mode.email = silence;
    const first = await u.post({ action: 'approve', draft_id: id, version: 1, content });
    assertEquals(first.body.status, 'approved');
    assertStringIncludes(first.body.error, 'may have arrived');
    u.mode.email = 'ok';
    const second = await u.post({ action: 'approve', draft_id: id, version: 2, content });
    assertEquals(second.status, 409);
    assertEquals(u.emails, []);
  }

  t.mode.email = 'ok';
  assertEquals((await approve(2)).body.status, 'sent');
});

Deno.test(
  'one address asking twice gets one read, and a second person gets their own',
  async () => {
    const t = setup([
      request(),
      request({ id: '33333333-3333-4333-8333-333333333333', created_at: '2026-12-20T11:00:00Z' }),
      request({
        id: '44444444-4444-4444-8444-444444444444',
        email: 'sam@example.com',
        created_at: '2026-12-20T12:00:00Z',
      }),
      request({
        id: '55555555-5555-4555-8555-555555555555',
        email: 'no@example.com',
        status: 'failed',
      }),
    ]);
    for (const expected of [200, 200, 409]) {
      assertEquals((await t.post({ action: 'generate', result_id: RESULT })).status, expected);
    }
    assertEquals(
      t.tables.audit_triage_drafts.rows.map((row) => row.report_request_id),
      [REQUEST, '44444444-4444-4444-8444-444444444444']
    );
  }
);

Deno.test('decline removes the consent and the draft, however often they asked', async () => {
  const t = setup([
    request(),
    request({ id: '33333333-3333-4333-8333-333333333333', created_at: '2026-12-20T11:00:00Z' }),
  ]);
  await t.generate();
  assertEquals((await t.post({ action: 'decline', request_id: REQUEST })).status, 200);
  assertEquals(
    t.tables.crm_audit_report_requests.rows.map((row) => row.triage_consent),
    [null, null]
  );
  assertEquals(t.tables.audit_triage_drafts.rows, []);
  assertEquals((await t.post({ action: 'generate', result_id: RESULT })).status, 409);
});

Deno.test('a model answer that is not a draft stores nothing', async () => {
  const t = setup();
  t.mode.answer = { text: 'I would rather chat.' };
  assertEquals((await t.post({ action: 'generate', result_id: RESULT })).status, 502);
  assertEquals(t.tables.audit_triage_drafts.rows, []);
});

Deno.test('bad ids and unknown results are refused', async () => {
  const t = setup();
  assertEquals((await t.post({ action: 'generate', result_id: 'x' })).status, 400);
  assertEquals((await t.post({ action: 'generate', result_id: REQUEST })).status, 404);
  assertEquals((await t.post({ action: 'approve', draft_id: REQUEST, version: 1 })).status, 404);
  assertEquals((await t.post(null)).status, 400);
});
