import { assertEquals } from '../_shared/test-asserts.ts';
import { deleteOldScorecardResults } from './scorecard-result-retention.ts';

Deno.test('deletes scorecard results older than 12 months and passes a failure on', async () => {
  const calls: unknown[] = [];
  const db = (error: unknown) => ({
    from: (table: string) => ({
      delete: () => ({
        lt: (column: string, value: string) => {
          calls.push([table, column, value]);
          return Promise.resolve({ count: 3, error });
        },
      }),
    }),
  });
  const now = new Date('2026-12-22T03:45:00Z');
  assertEquals((await deleteOldScorecardResults(db(null), now)).resultsDeleted, 3);
  assertEquals(calls, [['crm_audit_results', 'created_at', '2025-12-22']]);

  let thrown: unknown;
  await deleteOldScorecardResults(db('no table'), now).catch((e) => (thrown = e));
  assertEquals(thrown, 'no table');
});
