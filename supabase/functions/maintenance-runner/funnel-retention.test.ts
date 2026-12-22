import { assertEquals } from '../_shared/test-asserts.ts';
import { deleteOldFunnelEvents, funnelCutoff } from './funnel-retention.ts';

Deno.test('keeps thirteen months, including across short months', () => {
  assertEquals(funnelCutoff(new Date('2026-12-21T03:20:00Z')), '2025-11-21');
  assertEquals(funnelCutoff(new Date('2027-01-05T00:00:00Z')), '2025-12-05');
  assertEquals(funnelCutoff(new Date('2027-03-31T00:00:00Z')), '2026-02-28');
});

Deno.test('deletes by day and passes a failure on', async () => {
  const calls: unknown[] = [];
  const db = (error: unknown) => ({
    from: (table: string) => ({
      delete: (options: unknown) => ({
        lt: (column: string, value: string) => {
          calls.push([table, options, column, value]);
          return Promise.resolve({ count: 4, error });
        },
      }),
    }),
  });
  const now = new Date('2026-12-21T03:20:00Z');
  const result = await deleteOldFunnelEvents(db(null), now);
  assertEquals([result.eventsDeleted, result.visitsDeleted], [4, 4]);
  assertEquals(calls, [
    ['funnel_events', { count: 'exact' }, 'occurred_on', '2025-11-21'],
    ['page_visits', { count: 'exact' }, 'created_at', '2025-11-21'],
  ]);

  let thrown: unknown;
  await deleteOldFunnelEvents(db('no table'), now).catch((e) => (thrown = e));
  assertEquals(thrown, 'no table');
});
