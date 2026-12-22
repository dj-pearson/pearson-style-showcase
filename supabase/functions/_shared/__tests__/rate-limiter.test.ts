import { assertEquals, assert } from '../test-asserts.ts';
import {
  checkRateLimit,
  cleanupExpiredEntries,
  clearRateLimits,
  clientNetwork,
  getClientIdentifier,
  getRateLimitStats,
  RATE_LIMIT_PRESETS,
} from '../rate-limiter.ts';

const cfg = (overrides: Record<string, unknown> = {}) => ({
  windowMs: 60_000,
  maxRequests: 3,
  burstAllowance: 0,
  keyPrefix: 'test',
  ...overrides,
});

Deno.test('allows requests under the limit', () => {
  const id = 'under-limit-' + Math.floor(Math.random() * 1e6);
  const config = cfg();
  for (let i = 0; i < 3; i++) {
    assertEquals(checkRateLimit(id, config).allowed, true);
  }
  clearRateLimits(id);
});

Deno.test('blocks requests over the limit', () => {
  const id = 'over-limit-' + Math.floor(Math.random() * 1e6);
  const config = cfg();
  for (let i = 0; i < 3; i++) checkRateLimit(id, config);
  const blocked = checkRateLimit(id, config);
  assertEquals(blocked.allowed, false);
  assert((blocked.retryAfter ?? 0) > 0, 'a blocked result should carry retryAfter');
  clearRateLimits(id);
});

Deno.test('burst allowance permits a few extra requests before blocking', () => {
  const id = 'burst-' + Math.floor(Math.random() * 1e6);
  const config = cfg({ maxRequests: 2, burstAllowance: 1 });
  // 2 normal + 1 burst = 3 allowed, 4th blocked.
  assertEquals(checkRateLimit(id, config).allowed, true);
  assertEquals(checkRateLimit(id, config).allowed, true);
  assertEquals(checkRateLimit(id, config).allowed, true); // burst
  assertEquals(checkRateLimit(id, config).allowed, false);
  clearRateLimits(id);
});

Deno.test('window resets after the window elapses (sliding window)', () => {
  const id = 'window-' + Math.floor(Math.random() * 1e6);
  const config = cfg();
  const realNow = Date.now;
  try {
    let t = 1_000_000;
    globalThis.Date.now = () => t;
    for (let i = 0; i < 3; i++) checkRateLimit(id, config);
    assertEquals(checkRateLimit(id, config).allowed, false); // limit hit
    // Advance beyond the window -> a fresh window is allowed again.
    t += config.windowMs + 1;
    assertEquals(checkRateLimit(id, config).allowed, true);
  } finally {
    globalThis.Date.now = realNow;
    clearRateLimits(id);
  }
});

Deno.test('clearRateLimits removes tracked entries (cleanup)', () => {
  const id = 'cleanup-' + Math.floor(Math.random() * 1e6);
  const config = cfg();
  checkRateLimit(id, config);
  assert(getRateLimitStats().totalKeys > 0);
  const cleared = clearRateLimits(id);
  assert(cleared >= 1, 'should report the number of cleared entries');
});

Deno.test('the auth preset is a strict 5-request / 15-minute limit', () => {
  assertEquals(RATE_LIMIT_PRESETS.auth.maxRequests, 5);
  assertEquals(RATE_LIMIT_PRESETS.auth.windowMs, 15 * 60 * 1000);
});

const reqWith = (headers: Record<string, string>) =>
  new Request('https://example.test/', { headers });

Deno.test('getClientIdentifier prefers cf-connecting-ip over other headers', () => {
  const req = reqWith({
    'cf-connecting-ip': '203.0.113.7',
    'x-real-ip': '198.51.100.2',
    'x-forwarded-for': '1.2.3.4, 198.51.100.9',
  });
  assertEquals(getClientIdentifier(req), '203.0.113.7');
});

Deno.test('getClientIdentifier falls back to x-real-ip before x-forwarded-for', () => {
  const req = reqWith({
    'x-real-ip': '198.51.100.2',
    'x-forwarded-for': '1.2.3.4, 198.51.100.9',
  });
  assertEquals(getClientIdentifier(req), '198.51.100.2');
});

Deno.test(
  'getClientIdentifier uses the last x-forwarded-for hop, not the client-controlled first',
  () => {
    const req = reqWith({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1 , 198.51.100.9' });
    assertEquals(getClientIdentifier(req), '198.51.100.9');
  }
);

Deno.test('getClientIdentifier ignores empty x-forwarded-for entries', () => {
  assertEquals(
    getClientIdentifier(reqWith({ 'x-forwarded-for': '198.51.100.9, ' })),
    '198.51.100.9'
  );
  assertEquals(getClientIdentifier(reqWith({ 'x-forwarded-for': ' , ' })), 'unknown');
});

Deno.test('getClientIdentifier returns unknown with no IP headers', () => {
  assertEquals(getClientIdentifier(reqWith({})), 'unknown');
});

Deno.test('cleanup keeps an entry for its own window and no longer', () => {
  const HOUR = 60 * 60 * 1000;
  const start = Date.now();
  const hourly = cfg({ windowMs: HOUR, maxRequests: 1, keyPrefix: 'cleanup-hourly' });
  const short = cfg({ keyPrefix: 'cleanup-short' });
  checkRateLimit('cleanup-client', hourly);
  checkRateLimit('cleanup-client', short);
  const count = (prefix: string) => getRateLimitStats().keysByPrefix[prefix] ?? 0;

  cleanupExpiredEntries(start + 59 * 60 * 1000);
  assertEquals(count('cleanup-hourly'), 1);
  assertEquals(count('cleanup-short'), 0);
  assertEquals(checkRateLimit('cleanup-client', hourly).allowed, false);

  cleanupExpiredEntries(start + HOUR + 1000);
  assertEquals(count('cleanup-hourly'), 0);
});

Deno.test('clientNetwork is the /64 of an IPv6 address and leaves the rest alone', () => {
  for (const ip of ['2001:db8:1:2::1', '2001:0DB8:1:2:ffff:0:0:9', '2001:db8:1:2:a:b:c:d%eth0']) {
    assertEquals(clientNetwork(ip), '2001:db8:1:2::/64');
  }
  assertEquals(clientNetwork('2001:db8:1:3::1'), '2001:db8:1:3::/64');
  assertEquals(clientNetwork('2001:db8::1'), '2001:db8:0:0::/64');
  // An IPv4 client in IPv6 clothing must not share a limit with all the others.
  for (const ip of ['203.0.113.7', '::ffff:203.0.113.7', '::ffff:cb00:7107', '::1', 'unknown']) {
    assertEquals(clientNetwork(ip), ip);
  }
});
