import type { LeadDeps, OutgoingEmail } from './leads.ts';

/**
 * Test double for the lead handlers: an in-memory table with the unique index
 * on submission_id that the migration creates, and a mailer that records what
 * it was given. Supports only the query shapes leads.ts uses.
 */
export interface FakeRow extends Record<string, unknown> {
  id: string;
}

export function fakeLeadDeps() {
  const tables: Record<string, FakeRow[]> = {};
  const emails: OutgoingEmail[] = [];
  /** Every insert and email in the order it happened. */
  const events: string[] = [];
  const fail = { insert: false, email: false };

  const db = {
    from(table: string) {
      const rows = (tables[table] ??= []);
      return {
        insert(row: Record<string, unknown>) {
          const run = () => {
            if (fail.insert) return { data: null, error: { code: '08006', message: 'db is down' } };
            if (rows.some((r) => r.submission_id === row.submission_id)) {
              return { data: null, error: { code: '23505', message: 'duplicate key' } };
            }
            const stored = { ...row, id: crypto.randomUUID() };
            rows.push(stored);
            events.push(`insert ${table}`);
            return { data: { id: stored.id }, error: null };
          };
          return { select: () => ({ single: () => Promise.resolve(run()) }) };
        },
        select(_columns: string) {
          const filters: Array<[string, unknown]> = [];
          const builder = {
            eq(column: string, value: unknown) {
              filters.push([column, value]);
              return builder;
            },
            maybeSingle: () =>
              Promise.resolve({
                data: rows.find((r) => filters.every(([k, v]) => r[k] === v)) ?? null,
                error: null,
              }),
          };
          return builder;
        },
        update(patch: Record<string, unknown>) {
          const filters: Array<[string, unknown]> = [];
          const run = () => {
            const hit = rows.filter((r) => filters.every(([k, v]) => r[k] === v));
            hit.forEach((r) => Object.assign(r, patch));
            return Promise.resolve({ data: hit.map(({ id }) => ({ id })), error: null });
          };
          const builder = {
            eq(column: string, value: unknown) {
              filters.push([column, value]);
              return builder;
            },
            select: () => run(),
            then: (...args: Parameters<Promise<unknown>['then']>) => run().then(...args),
          };
          return builder;
        },
      };
    },
  };

  const deps: LeadDeps = {
    db,
    ownerEmail: 'owner@example.com',
    sendEmail(email) {
      events.push(`email ${email.to}`);
      if (fail.email) return Promise.reject(new Error('provider is down'));
      emails.push(email);
      return Promise.resolve();
    },
  };

  return { deps, tables, emails, events, fail };
}

let caller = 0;

/** A POST from a new client address, so tests do not share a rate limit. */
export function leadRequest(body: unknown, ip = `10.0.0.${++caller}`): Request {
  return new Request('http://localhost/lead', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
