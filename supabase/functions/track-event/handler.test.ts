import { assert, assertEquals } from '../_shared/test-asserts.ts';
import { FUNNEL_EVENTS, type FunnelEventRow } from '../_shared/funnel-events.ts';
import { redactIds } from '../_shared/redact-ids.ts';
import { createTrackEventHandler, MAX_BODY_BYTES } from './handler.ts';

const SESSION = '4fa85f64-5717-4562-b3fc-2c963f66afa6';
const view = { event: 'article_viewed', session_id: SESSION, properties: { slug: 'crm-costs' } };

function setup() {
  const rows: FunnelEventRow[] = [];
  const state = { error: null as unknown };
  const handler = createTrackEventHandler(() => ({
    insert(row) {
      if (!state.error) rows.push(row);
      return Promise.resolve({ error: state.error });
    },
  }));
  return { rows, state, handler };
}

let address = 0;
const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://localhost/track-event', {
    method: 'POST',
    headers: {
      origin: 'https://danpearson.net',
      // Each request gets its own address unless the test names one.
      'cf-connecting-ip': `10.0.0.${(address += 1)}`,
      'user-agent': 'Mozilla/5.0 (Someone)',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

Deno.test('stores the event name, session id and properties, and nothing else', async () => {
  const { rows, handler } = setup();
  const response = await handler(request(view));
  assertEquals(response.status, 204);
  // Exact: an address, user agent or email added later fails here.
  assertEquals(rows, [
    { event: 'article_viewed', session_id: SESSION, properties: { slug: 'crm-costs' } },
  ]);
});

Deno.test('every declared event is accepted without properties', async () => {
  const { rows, handler } = setup();
  for (const event of Object.keys(FUNNEL_EVENTS)) {
    assertEquals((await handler(request({ event, session_id: SESSION }))).status, 204, event);
  }
  assertEquals(rows.length, Object.keys(FUNNEL_EVENTS).length);
});

Deno.test('refuses unknown names with a 400, including inherited object keys', async () => {
  const { rows, handler } = setup();
  for (const event of ['signup', 'toString', '__proto__', '', 7, null]) {
    const response = await handler(request({ ...view, event }));
    assertEquals(response.status, 400);
    assertEquals(await response.json(), { error: 'Unknown event' });
  }
  assertEquals(rows, []);
});

Deno.test('refuses personal data and anything else outside the allowlist', async () => {
  const { rows, handler } = setup();
  for (const body of [
    { ...view, properties: { slug: 'crm-costs', email: 'jane@example.com' } },
    { ...view, properties: { slug: 'jane@example.com' } },
    { ...view, properties: { slug: { nested: true } } },
    { ...view, properties: { slug: 'a'.repeat(200) } },
    { ...view, properties: ['x'] },
    { ...view, session_id: 'jane@example.com' },
    { event: 'audit_requested', session_id: SESSION, properties: { name: 'Jane' } },
    { event: 'cta_clicked', session_id: SESSION, properties: { page: '/x?token=1' } },
    // A result id leads to a name or email in other tables.
    {
      event: 'cta_clicked',
      session_id: SESSION,
      properties: { page: `/tools/crm-automation-scorecard/r/${SESSION}` },
    },
    {
      event: 'cta_clicked',
      session_id: SESSION,
      properties: { page: `/r/${SESSION.toUpperCase()}/x` },
    },
    { ...view, properties: { slug: SESSION } },
    // Passed the old pattern for a label.
    { event: 'cta_clicked', session_id: SESSION, properties: { cta: '515-555-0100' } },
    { event: 'cta_clicked', session_id: SESSION, properties: { location: 'Jane Smith' } },
    'not json',
    '[]',
    'null',
    '',
  ]) {
    assertEquals((await handler(request(body))).status, 400, JSON.stringify(body));
  }
  assertEquals(rows, []);
});

Deno.test('stores a CTA on a result page once the id is out of the path', async () => {
  const { rows, handler } = setup();
  const properties = {
    cta: 'Book an audit',
    location: 'Scorecard result',
    page: redactIds(`/tools/crm-automation-scorecard/r/${SESSION}`),
  };
  const response = await handler(
    request({ event: 'audit_cta_clicked', session_id: SESSION, properties })
  );
  assertEquals(response.status, 204);
  assertEquals(rows[0].properties.page, '/tools/crm-automation-scorecard/r/id');
});

Deno.test('refuses a large body whether or not it declares its size', async () => {
  const { rows, handler } = setup();
  const big = JSON.stringify({ ...view, pad: 'x'.repeat(MAX_BODY_BYTES) });
  assertEquals((await handler(request(big, { 'content-length': '5000' }))).status, 413);
  assertEquals((await handler(request(big))).status, 413);
  assertEquals(rows, []);
});

Deno.test('refuses GET and requests from another origin', async () => {
  const { rows, handler } = setup();
  assertEquals((await handler(new Request('http://localhost/track-event'))).status, 405);
  for (const origin of ['http://localhost:8080', 'https://evil.example', '']) {
    assertEquals((await handler(request(view, { origin }))).status, 403);
  }
  assertEquals(rows, []);
});

Deno.test('limits one address to 120 events in ten minutes', async () => {
  const { rows, handler } = setup();
  const from = { 'cf-connecting-ip': '10.9.9.9' };
  for (let i = 0; i < 120; i += 1) await handler(request(view, from));
  const refused = await handler(request(view, from));
  assertEquals(refused.status, 429);
  assertEquals(refused.headers.get('access-control-allow-origin'), 'https://danpearson.net');
  assertEquals(rows.length, 120);
  assertEquals((await handler(request(view))).status, 204);
});

Deno.test('a database failure is a 500 that does not repeat the database error', async () => {
  const { state, handler } = setup();
  state.error = new Error('relation funnel_events does not exist');
  const response = await handler(request(view));
  assertEquals(response.status, 500);
  assert(!(await response.text()).includes('relation'));
});
