import { assert, assertEquals } from '../_shared/test-asserts.ts';
import { unsubscribe } from './unsubscribe.ts';

function fakeDb(subscribers: string[], merges: Record<string, string> = {}) {
  const active = new Set(subscribers);
  const fail = { update: false, lookup: false };
  const error = { message: 'db is down' };
  const db = {
    from: (table: string) => ({
      update: (patch: Record<string, unknown>) => ({
        eq: (_: string, id: string) => ({
          select: () => {
            if (fail.update) return Promise.resolve({ data: null, error });
            const hit = table === 'newsletter_subscribers' && subscribers.includes(id);
            if (hit && patch.active === false && patch.unsubscribed_at) active.delete(id);
            return Promise.resolve({ data: hit ? [{ id }] : [], error: null });
          },
        }),
      }),
      select: () => ({
        eq: (_: string, id: string) => ({
          maybeSingle: () =>
            Promise.resolve(
              fail.lookup
                ? { data: null, error }
                : { data: merges[id] ? { merged_into: merges[id] } : null, error: null }
            ),
        }),
      }),
    }),
  };
  return { db, active, fail };
}

const rejects = async (work: Promise<unknown>) => {
  let threw = false;
  await work.catch(() => (threw = true));
  assert(threw, 'expected a rejection');
};

Deno.test('unsubscribes the row the link was signed for, and only that one', async () => {
  const { db, active } = fakeDb(['a', 'b']);
  await unsubscribe(db, 'a');
  assertEquals([...active], ['b']);
});

Deno.test('a link for a merged-away row unsubscribes the row that stayed', async () => {
  const { db, active } = fakeDb(['kept', 'other'], { gone: 'kept' });
  await unsubscribe(db, 'gone');
  assertEquals([...active], ['other']);
});

Deno.test('a deleted subscriber is fine; an unanswered database is not', async () => {
  const { db, fail } = fakeDb(['a']);
  await unsubscribe(db, 'deleted');
  fail.lookup = true;
  await rejects(unsubscribe(db, 'deleted'));
  fail.update = true;
  await rejects(unsubscribe(db, 'a'));
});
