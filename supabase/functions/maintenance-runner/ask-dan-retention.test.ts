import { assertEquals } from '../_shared/test-asserts.ts';
import { deleteOldQuestions } from './ask-dan-retention.ts';

Deno.test('deletes questions older than 180 days and passes a failure on', async () => {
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
  assertEquals((await deleteOldQuestions(db(null), now)).questionsDeleted, 2);
  assertEquals(calls, [['ask_dan_log', { count: 'exact' }, 'asked_on', '2026-06-25']]);

  let thrown: unknown;
  await deleteOldQuestions(db('no table'), now).catch((e) => (thrown = e));
  assertEquals(thrown, 'no table');
});
