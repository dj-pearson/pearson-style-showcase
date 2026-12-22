import { assert, assertEquals } from '../_shared/test-asserts.ts';
import { EmailRefused, type LeadDeps, type OutgoingEmail } from '../_shared/leads.ts';
import { REPORTS_PER_ADDRESS } from '../_shared/report-requests.ts';
import { REPORT_CONSENT } from '../_shared/roi-calculator.ts';
import { createRoiReportHandler } from './handler.ts';

type Row = Record<string, unknown> & { id: string };

/** One table in memory. The limits themselves are tested with crm-scorecard. */
function fakeDeps() {
  const rows: Row[] = [];
  const tables = new Set<string>();
  const emails: OutgoingEmail[] = [];
  const fail = { db: false, refused: false };
  const from = (table: string) => {
    tables.add(table);
    const filters: Array<(row: Row) => boolean> = [];
    let run = (): { data: Row | null; count: number; error: unknown } => {
      const hit = rows.filter((row) => filters.every((f) => f(row)));
      return { data: hit[0] ?? null, count: hit.length, error: null };
    };
    const select = run;
    const query = {
      select: () => query,
      insert(row: Record<string, unknown>) {
        run = () => {
          if (fail.db) return { data: null, count: 0, error: { message: 'db is down' } };
          const stored = { created_at: new Date().toISOString(), ...row, id: crypto.randomUUID() };
          rows.push(stored);
          return { data: stored, count: 1, error: null };
        };
        return query;
      },
      update(patch: Record<string, unknown>) {
        run = () => {
          rows
            .filter((row) => filters.every((f) => f(row)))
            .forEach((r) => Object.assign(r, patch));
          return select();
        };
        return query;
      },
      delete() {
        run = () => {
          const hit = select();
          rows.splice(rows.indexOf(hit.data!), 1);
          return hit;
        };
        return query;
      },
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), query),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), query),
      gte: (k: string, v: string) => (filters.push((r) => String(r[k]) >= v), query),
      single: () => Promise.resolve(run()),
      then: (...args: Parameters<Promise<unknown>['then']>) => Promise.resolve(run()).then(...args),
    };
    return query;
  };
  const deps: LeadDeps = {
    db: { from },
    ownerEmail: 'owner@example.com',
    sendEmail(email) {
      if (fail.refused) return Promise.reject(new EmailRefused('RESEND_API is not set'));
      emails.push(email);
      return Promise.resolve();
    },
  };
  const handler = createRoiReportHandler(() => deps, 5);
  const post = async (body: unknown, ip = nextIp()) => {
    const response = await handler(
      new Request('http://localhost/crm-roi-report', {
        method: 'POST',
        headers: { 'cf-connecting-ip': ip },
        body: JSON.stringify(body),
      })
    );
    return { status: response.status, body: await response.json() };
  };
  return { rows, tables, emails, fail, post };
}

let caller = 0;
const nextIp = () => `10.2.0.${++caller}`;

const inputs = { seats: 20, hours: 4, hourlyCost: 60, crm: 'zoho' };
const email = 'jane@example.com';

Deno.test('stores the inputs, address, source and consent, then sends one email', async () => {
  const fake = fakeDeps();
  const { status } = await fake.post({
    inputs,
    email: ' Jane@Example.com ',
    source: 'elsewhere',
    consent_text: 'anything goes',
    message: 'BUY PILLS',
  });
  assertEquals(status, 200);
  assertEquals([...fake.tables], ['calculator_report_requests']);
  const { id: _id, created_at: _at, ...row } = fake.rows[0];
  assertEquals(row, {
    email,
    source: 'calculator',
    seats: 20,
    hours_per_week: 4,
    hourly_cost: 60,
    crm: 'zoho',
    consent_text: REPORT_CONSENT,
    status: 'sent',
  });

  const [sent] = fake.emails;
  assertEquals(fake.emails.length, 1);
  assertEquals(sent.to, email);
  assertEquals(sent.subject, 'Manual CRM entry: $220,800 a year');
  for (const part of [sent.html, sent.text ?? '']) {
    assert(!/BUY PILLS|anything goes|jane/i.test(part), 'nothing the visitor typed is in it');
    assert(part.includes('Zoho CRM Enterprise: $9,600 in the first year'));
    assert(part.includes('win back 5% of that time'));
    assert(part.includes('https://www.zoho.com/crm/zohocrm-pricing-enterprise.html'));
    assert(part.includes('2026-12-22'));
  }
});

Deno.test('refuses bad inputs and addresses before storing anything', async () => {
  const fake = fakeDeps();
  for (const bad of [
    null,
    {},
    { email },
    { inputs: { ...inputs, seats: '<b>20</b>' }, email },
    { inputs: { ...inputs, crm: 'evil' }, email },
    { inputs: { ...inputs, extra: 1 }, email },
    { inputs, email: 'nope' },
    { inputs, email: 'a@example.com, b@example.com' },
    { inputs, email: { neq: 'x' } },
  ]) {
    assertEquals((await fake.post(bad)).status, 400);
  }
  assertEquals(fake.rows, []);
  assertEquals(fake.emails, []);
});

Deno.test('limits one address a day, and one network an hour', async () => {
  const fake = fakeDeps();
  for (let i = 0; i < REPORTS_PER_ADDRESS; i++) {
    assertEquals((await fake.post({ inputs, email })).status, 200);
  }
  assertEquals((await fake.post({ inputs, email })).status, 429);
  assertEquals(fake.rows.length, REPORTS_PER_ADDRESS);
  assertEquals(fake.emails.length, REPORTS_PER_ADDRESS);

  const other = fakeDeps();
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    const { status } = await other.post({ inputs, email: `p${i}@example.com` }, '192.0.2.9');
    statuses.push(status);
  }
  assertEquals(statuses, [200, 200, 200, 200, 200, 429]);
});

Deno.test('without a mail key nothing is sent and the visitor is told', async () => {
  const fake = fakeDeps();
  fake.fail.refused = true;
  assertEquals((await fake.post({ inputs, email })).status, 502);
  assertEquals(fake.rows[0].status, 'failed');
});

Deno.test('a database failure sends nothing', async () => {
  const fake = fakeDeps();
  fake.fail.db = true;
  assertEquals((await fake.post({ inputs, email })).status, 500);
  assertEquals(fake.emails, []);
});
