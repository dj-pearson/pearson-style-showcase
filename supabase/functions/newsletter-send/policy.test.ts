import { assert, assertEquals, assertStringIncludes } from '../_shared/test-asserts.ts';
import { audienceSize, decideStart, type IssueForSend } from './policy.ts';

const issue = (over: Partial<IssueForSend> = {}): IssueForSend => ({
  status: 'draft',
  content_hash: 'v1',
  tested_hash: 'v1',
  ...over,
});
const request = { contentHash: 'v1', confirmedCount: 12 };

Deno.test('a tested draft with the confirmed count may start, and so may a stopped one', () => {
  assertEquals(decideStart(issue(), request, 12).ok, true);
  assertEquals(decideStart(issue({ status: 'stopped' }), request, 12).ok, true);
});

Deno.test('an untested issue, or one edited since its test, is refused', () => {
  for (const tested_hash of [null, 'v0']) {
    const d = decideStart(issue({ tested_hash }), request, 12);
    assert(!d.ok);
    if (!d.ok) assertStringIncludes(d.error, 'test');
  }
});

Deno.test('an issue edited after the admin opened the dialog is refused', () => {
  assertEquals(
    decideStart(issue({ content_hash: 'v2', tested_hash: 'v2' }), request, 12).ok,
    false
  );
});

Deno.test('a different or empty audience is refused and the new count returned', () => {
  const d = decideStart(issue(), request, 13);
  assert(!d.ok && d.count === 13);
  assertEquals(decideStart(issue(), { ...request, confirmedCount: 0 }, 0).ok, false);
});

Deno.test('an issue that is sending, sent or gone is refused', () => {
  assertEquals(decideStart(issue({ status: 'sending' }), request, 12).ok, false);
  assertEquals(decideStart(issue({ status: 'sent' }), request, 12).ok, false);
  assertEquals(decideStart(null, request, 12).ok, false);
});

Deno.test('legacy signups count only when included', () => {
  assertEquals(audienceSize({ double_opt_in: 3, legacy: 40 }, false), 3);
  assertEquals(audienceSize({ double_opt_in: 3, legacy: 40 }, true), 43);
});
