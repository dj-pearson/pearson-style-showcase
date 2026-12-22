import { assertEquals } from '../_shared/test-asserts.ts';
import { deleteOldReportRequests } from './report-request-retention.ts';

Deno.test('deletes report requests older than 90 days and passes a failure on', async () => {
  const calls: unknown[] = [];
  const db = (error: unknown) => ({
    from: (table: string) => ({
      delete: (options: unknown) => ({
        lt: (column: string, value: string) => {
          calls.push([table, options, column, value]);
          return Promise.resolve({ count: 2, error });
        },
      }),
    }),
  });
  const now = new Date('2026-12-22T03:25:00Z');
  const scorecard = 'crm_audit_report_requests';
  assertEquals((await deleteOldReportRequests(db(null), scorecard, now)).reportRequestsDeleted, 2);
  // Only this table: shared results are never deleted here.
  assertEquals(calls, [
    ['crm_audit_report_requests', { count: 'exact' }, 'created_at', '2026-09-23T03:25:00.000Z'],
  ]);

  calls.length = 0;
  await deleteOldReportRequests(db(null), 'calculator_report_requests', now);
  assertEquals(calls, [
    ['calculator_report_requests', { count: 'exact' }, 'created_at', '2026-09-23T03:25:00.000Z'],
  ]);

  let thrown: unknown;
  await deleteOldReportRequests(db('no table'), scorecard, now).catch((e) => (thrown = e));
  assertEquals(thrown, 'no table');
});
