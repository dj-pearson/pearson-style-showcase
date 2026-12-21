import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseFunnelEvent } from '../../../supabase/functions/_shared/funnel-events.ts';
import { acceptAll, rejectAll } from '../consent';
import {
  FUNNEL_EVENTS,
  initFunnelEvents,
  recordFunnelEvent,
  recordFunnelEventOnConsent,
  resetFunnelSession,
} from '../funnel-events';

initFunnelEvents();

/** The site's own source, without the tests. */
const sources = Object.entries(
  import.meta.glob<string>('../../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
)
  .filter(([path]) => !path.includes('__tests__'))
  .map(([, source]) => source.replace(/^\s*\*.*$/gm, ''));

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init!.body as string));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetFunnelSession();
  window.history.replaceState({}, '', '/news/a');
  fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('vocabulary', () => {
  it('has the names the strategy doc asks for', () => {
    expect(Object.keys(FUNNEL_EVENTS)).toEqual(
      expect.arrayContaining([
        'scorecard_started',
        'scorecard_completed',
        'roi_calculated',
        'audit_cta_clicked',
      ])
    );
  });

  it('marks an event live exactly when the site sends it', () => {
    const calls = sources
      .flatMap((source) => source.match(/recordFunnelEvent(OnConsent)?\([^{;]*/g) ?? [])
      .join('\n');
    for (const [name, { live }] of Object.entries(FUNNEL_EVENTS)) {
      expect(calls.includes(`'${name}'`), name).toBe(live);
    }
  });

  it('accepts every CTA label written in the site', () => {
    const calls = sources.flatMap((source) => [
      ...source.matchAll(/trackCTA\(\s*'([^']+)',\s*'([^']+)'/g),
    ]);
    expect(calls.length).toBeGreaterThan(10);
    for (const [, cta, location] of calls) {
      const result = parseFunnelEvent({
        event: 'cta_clicked',
        session_id: crypto.randomUUID(),
        properties: { cta, location, page: '/' },
      });
      expect(result, `${cta} / ${location}`).toMatchObject({ ok: true });
    }
  });
});

describe('recordFunnelEvent', () => {
  it('sends nothing and makes no session id without consent', () => {
    recordFunnelEvent('contact_sent');
    rejectAll();
    recordFunnelEvent('contact_sent');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('sends exactly the event, a session id and the properties', () => {
    acceptAll();
    recordFunnelEvent('article_viewed', { slug: 'a' });
    recordFunnelEvent('contact_sent');
    const [first, second] = sent();
    expect(first).toEqual({
      event: 'article_viewed',
      session_id: expect.any(String),
      properties: { slug: 'a' },
    });
    expect(second.session_id).toBe(first.session_id);
    expect(parseFunnelEvent(first)).toMatchObject({ ok: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/track-event$/);
    // No headers: a JSON content type or a token would add a CORS preflight.
    expect(init).toEqual({
      method: 'POST',
      body: expect.any(String),
      keepalive: true,
      credentials: 'omit',
    });
  });

  it('forgets the session when consent is withdrawn', () => {
    acceptAll();
    recordFunnelEvent('contact_sent');
    rejectAll();
    expect(sessionStorage.getItem('funnel-session')).toBeNull();
    acceptAll();
    recordFunnelEvent('contact_sent');
    const [first, second] = sent();
    expect(second.session_id).not.toBe(first.session_id);
  });

  it('skips admin and auth pages, and traffic the rules exclude', () => {
    acceptAll();
    for (const path of ['/admin/dashboard', '/auth/callback']) {
      window.history.replaceState({}, '', path);
      recordFunnelEvent('contact_sent');
    }
    window.history.replaceState({}, '', '/author/dan');
    sessionStorage.setItem('odd_traffic_eval', JSON.stringify({ suppress: true }));
    recordFunnelEvent('contact_sent');
    expect(fetchMock).not.toHaveBeenCalled();
    sessionStorage.removeItem('odd_traffic_eval');
    recordFunnelEvent('contact_sent');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('never throws at the page, whether fetch rejects or is missing', async () => {
    acceptAll();
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(() => recordFunnelEvent('contact_sent')).not.toThrow();
    vi.stubGlobal('fetch', undefined);
    expect(() => recordFunnelEvent('contact_sent')).not.toThrow();
    await Promise.resolve();
  });
});

describe('recordFunnelEventOnConsent', () => {
  it('waits for consent and then sends once', () => {
    recordFunnelEventOnConsent('article_viewed', { slug: 'a' });
    rejectAll();
    expect(fetchMock).not.toHaveBeenCalled();
    acceptAll();
    acceptAll();
    expect(sent().map((e) => e.event)).toEqual(['article_viewed']);
  });

  it('sends nothing once the page has closed', () => {
    recordFunnelEventOnConsent('article_viewed', { slug: 'a' })();
    acceptAll();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
