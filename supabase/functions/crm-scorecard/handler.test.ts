import { assert, assertEquals } from '../_shared/test-asserts.ts';
import { EmailRefused, type LeadDeps, type OutgoingEmail } from '../_shared/leads.ts';
import { SCORECARD_CHECKS } from '../_shared/scorecard.ts';
import { REPORTS_PER_ADDRESS, REPORTS_TOTAL } from '../_shared/report-requests.ts';
import { TRIAGE_CONSENT } from '../_shared/triage-consent.ts';
import { createScorecardHandler } from './handler.ts';

type Row = Record<string, unknown> & { id: string };

/** The two tables in memory, with the query shapes handler.ts uses. */
function fakeDeps() {
  const tables: Record<string, Row[]> = { crm_audit_results: [], crm_audit_report_requests: [] };
  const read: string[] = [];
  const emails: OutgoingEmail[] = [];
  const fail = { db: false, email: '' as '' | 'refused' | 'silent' | 'dropped', count: false };

  const from = (table: string) => {
    const filters: Array<(row: Row) => boolean> = [];
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let patch: Record<string, unknown> = {};
    let counting = false;
    const run = () => {
      if (fail.db || (counting && fail.count)) {
        return { data: null, count: null, error: { message: 'db is down' } };
      }
      if (op === 'insert') {
        const row = { created_at: new Date().toISOString(), ...patch, id: crypto.randomUUID() };
        tables[table].push(row);
        return { data: row, error: null };
      }
      const hit = tables[table].filter((row) => filters.every((f) => f(row)));
      if (op === 'update') hit.forEach((row) => Object.assign(row, patch));
      if (op === 'delete') tables[table] = tables[table].filter((row) => !hit.includes(row));
      if (op === 'select' && !counting) read.push(table);
      return { data: hit[0] ?? null, count: hit.length, error: null };
    };
    const query = {
      select(_columns: string, options?: { count?: string }) {
        counting = Boolean(options?.count);
        return query;
      },
      insert: (row: Record<string, unknown>) => ((op = 'insert'), (patch = row), query),
      update: (row: Record<string, unknown>) => ((op = 'update'), (patch = row), query),
      delete: () => ((op = 'delete'), query),
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), query),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), query),
      gte: (k: string, v: string) => (filters.push((r) => String(r[k]) >= v), query),
      single: () => Promise.resolve(run()),
      maybeSingle: () => Promise.resolve(run()),
      then: (...args: Parameters<Promise<unknown>['then']>) => Promise.resolve(run()).then(...args),
    };
    return query;
  };

  const deps: LeadDeps = {
    db: { from },
    ownerEmail: 'owner@example.com',
    sendEmail(email) {
      if (fail.email === 'refused') return Promise.reject(new EmailRefused('not allowed'));
      if (fail.email === 'dropped') return Promise.reject(new Error('connection reset'));
      if (fail.email === 'silent') return new Promise(() => {});
      emails.push(email);
      return Promise.resolve();
    },
  };
  const handler = createScorecardHandler(() => deps, 5);
  const post = async (body: unknown, ip = nextIp()) => {
    const response = await handler(
      new Request('http://localhost/crm-scorecard', {
        method: 'POST',
        headers: { 'cf-connecting-ip': ip },
        body: JSON.stringify(body),
      })
    );
    return { status: response.status, body: await response.json() };
  };
  return { tables, read, emails, fail, post };
}

let caller = 0;
const nextIp = () => `10.1.${Math.floor(++caller / 250)}.${caller % 250}`;

const answers = Object.fromEntries(SCORECARD_CHECKS.map(({ id }) => [id, 1]));

Deno.test('save scores the answers itself and stores nothing else the client sent', async () => {
  const fake = fakeDeps();
  const { status, body } = await fake.post({
    action: 'save',
    answers,
    rung: 4,
    weakest_group: null,
    email: 'jane@example.com',
  });
  assertEquals(status, 200);
  const [row] = fake.tables.crm_audit_results;
  assertEquals(body, { id: row.id });
  assertEquals(row.rung, 0);
  assertEquals(row.weakest_group, 'Capture');
  assertEquals(Object.keys(row).sort(), ['answers', 'created_at', 'id', 'rung', 'weakest_group']);
});

Deno.test('save refuses answers that are missing, extra or out of range', async () => {
  const fake = fakeDeps();
  const { duplicates: _dropped, ...eleven } = answers;
  for (const bad of [
    undefined,
    [],
    eleven,
    { ...answers, email: 'jane@example.com' },
    { ...eleven, name: 1 },
    { ...answers, duplicates: 4 },
    { ...answers, duplicates: -1 },
    { ...answers, duplicates: 1.5 },
    { ...answers, duplicates: '1' },
  ]) {
    assertEquals((await fake.post({ action: 'save', answers: bad })).status, 400);
  }
  assertEquals(fake.tables.crm_audit_results.length, 0);
});

Deno.test('read returns the answers and never the address a report went to', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  await fake.post({ action: 'report', result_id: id, email: 'jane@example.com' });
  fake.read.length = 0;

  const { status, body } = await fake.post({ action: 'read', id });
  assertEquals(status, 200);
  assertEquals(Object.keys(body).sort(), ['answers', 'created_at']);
  assertEquals(body.answers, answers);
  assertEquals(fake.read, ['crm_audit_results']);
});

Deno.test('read gives the same 404 for an unknown, partial or missing id', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  for (const bad of [crypto.randomUUID(), id.slice(0, 8), '%', '', undefined, { neq: 'x' }]) {
    assertEquals(await fake.post({ action: 'read', id: bad }), {
      status: 404,
      body: { error: 'No such result' },
    });
  }
});

Deno.test('a report is one email to the address given, built from fixed text', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  const { status } = await fake.post({
    action: 'report',
    result_id: id,
    email: ' Jane@Example.com ',
    name: 'BUY PILLS',
    message: 'http://evil.example',
  });
  assertEquals(status, 200);
  assertEquals(fake.emails.length, 1);
  const [email] = fake.emails;
  assertEquals(email.to, 'jane@example.com');
  assertEquals(email.subject, 'Your CRM scorecard: rung 0, Manual');
  for (const part of [email.html, email.text ?? '']) {
    assert(!/BUY PILLS|evil\.example|jane/i.test(part), 'nothing the visitor typed is in it');
    assert(part.includes(`/tools/crm-automation-scorecard/r/${id}`));
    for (const check of SCORECARD_CHECKS) assert(part.includes(check.name), check.name);
  }
  assertEquals(fake.tables.crm_audit_report_requests[0].status, 'sent');
});

Deno.test('a report needs a saved result and a real address', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  const report = (over: object) =>
    fake.post({ action: 'report', result_id: id, email: 'jane@example.com', ...over });
  assertEquals((await report({ result_id: crypto.randomUUID() })).status, 404);
  assertEquals((await report({ email: 'nope' })).status, 400);
  assertEquals((await report({ email: 'a@example.com, b@example.com' })).status, 400);
  assertEquals((await report({ email: 'a@example.com\nBcc: b@example.com' })).status, 400);
  assertEquals((await report({ email: 'x@mailinator.com' })).status, 400);
  assertEquals(fake.emails.length, 0);
});

Deno.test('one address gets a limited number of reports a day, from any network', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  const report = () => fake.post({ action: 'report', result_id: id, email: 'jane@example.com' });
  for (let i = 0; i < REPORTS_PER_ADDRESS; i++) assertEquals((await report()).status, 200);
  assertEquals((await report()).status, 429);
  assertEquals(fake.emails.length, REPORTS_PER_ADDRESS);

  // Yesterday's don't count, which also shows the 429 above came from the count.
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  fake.tables.crm_audit_report_requests.forEach((row) => (row.created_at = old));
  assertEquals((await report()).status, 200);
});

Deno.test('the whole site sends a limited number of reports a day', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  for (let i = 0; i < REPORTS_TOTAL; i++) {
    const result = await fake.post({
      action: 'report',
      result_id: id,
      email: `p${i}@example.com`,
    });
    assertEquals(result.status, 200);
  }
  const over = await fake.post({ action: 'report', result_id: id, email: 'last@example.com' });
  assertEquals(over.status, 429);
  assertEquals(fake.emails.length, REPORTS_TOTAL);
});

Deno.test('one client is limited in memory before the database is asked', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    const email = `q${i}@example.com`;
    statuses.push(
      (await fake.post({ action: 'report', result_id: id, email }, '192.0.2.7')).status
    );
  }
  assertEquals(statuses, [200, 200, 200, 200, 200, 429]);
});

Deno.test('no email goes out when the limit cannot be checked', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  fake.fail.count = true;
  const { status } = await fake.post({ action: 'report', result_id: id, email: 'j@example.com' });
  assertEquals(status, 500);
  assertEquals(fake.emails.length, 0);
});

Deno.test('a report that may have gone out is unknown, and counts towards the limit', async () => {
  for (const failure of ['silent', 'dropped'] as const) {
    const fake = fakeDeps();
    const { id } = (await fake.post({ action: 'save', answers })).body;
    const report = () => fake.post({ action: 'report', result_id: id, email: 'j@example.com' });
    fake.fail.email = failure;
    for (let i = 0; i < REPORTS_PER_ADDRESS; i++) {
      assertEquals(await report(), { status: 202, body: { status: 'unknown' } });
    }
    assertEquals(
      fake.tables.crm_audit_report_requests.map((row) => row.status),
      Array(REPORTS_PER_ADDRESS).fill('unknown')
    );
    fake.fail.email = '';
    assertEquals((await report()).status, 429);
    assertEquals(fake.emails.length, 0);
  }
});

Deno.test('unknown reports count towards the site-wide limit too', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  const created_at = new Date().toISOString();
  for (let i = 0; i < REPORTS_TOTAL; i++) {
    fake.tables.crm_audit_report_requests.push({
      id: crypto.randomUUID(),
      email: `p${i}@example.com`,
      status: 'unknown',
      created_at,
    });
  }
  const report = () => fake.post({ action: 'report', result_id: id, email: 'last@example.com' });
  assertEquals((await report()).status, 429);
  // The same rows as certain failures leave room, so the filter is what decides.
  fake.tables.crm_audit_report_requests.forEach((row) => (row.status = 'failed'));
  assertEquals((await report()).status, 200);
});

Deno.test('a refused report does not use up the limit', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  const report = () => fake.post({ action: 'report', result_id: id, email: 'j@example.com' });
  fake.fail.email = 'refused';
  for (let i = 0; i < REPORTS_PER_ADDRESS + 1; i++) assertEquals((await report()).status, 502);
  fake.fail.email = '';
  assertEquals((await report()).status, 200);
});

Deno.test('one IPv6 network shares the limit however many addresses it uses', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  const from = (ip: string, n: number) =>
    fake.post({ action: 'report', result_id: id, email: `v6-${n}@example.com` }, ip);
  for (let i = 0; i < 5; i++) assertEquals((await from(`2001:db8:9:9::${i + 1}`, i)).status, 200);
  assertEquals((await from('2001:db8:9:9:ffff::1', 5)).status, 429);
  assertEquals((await from('2001:db8:9:a::1', 6)).status, 200);
});

Deno.test('a mail failure says so and is recorded', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  fake.fail.email = 'refused';
  const { status } = await fake.post({ action: 'report', result_id: id, email: 'j@example.com' });
  assertEquals(status, 502);
  assertEquals(fake.tables.crm_audit_report_requests[0].status, 'failed');
});

Deno.test('a database failure is a 500, and other actions and methods are refused', async () => {
  const fake = fakeDeps();
  fake.fail.db = true;
  assertEquals((await fake.post({ action: 'save', answers })).status, 500);
  assertEquals((await fake.post({ action: 'list' })).status, 400);
  assertEquals((await fake.post({ action: 'toString' })).status, 400);
  const handler = createScorecardHandler(() => {
    throw new Error('not reached');
  });
  assertEquals((await handler(new Request('http://localhost/crm-scorecard'))).status, 405);
});

Deno.test('a written read is only on record when the box was ticked', async () => {
  const fake = fakeDeps();
  const { id } = (await fake.post({ action: 'save', answers })).body;
  const report = { action: 'report', result_id: id, email: 'jane@example.com' };

  assertEquals((await fake.post(report)).body, { status: 'sent' });
  assertEquals((await fake.post({ ...report, triage: 'yes' })).body, { status: 'sent' });
  assertEquals((await fake.post({ ...report, triage: true })).body, {
    status: 'sent',
    triage_requested: true,
  });
  assertEquals(
    fake.tables.crm_audit_report_requests.map((row) => row.triage_consent),
    [undefined, undefined, TRIAGE_CONSENT]
  );
  // The first email keeps its promise of being the only one; the last can't.
  assert(fake.emails[0].text!.includes("It's a single email"));
  assert(!fake.emails[2].text!.includes('single email'));
  assert(fake.emails[2].text!.includes('one more email'));
});
