/**
 * First-party funnel events (LEAP-009). A page records one with
 *
 *   recordFunnelEvent('scorecard_started');
 *
 * The vocabulary is declared in ../../supabase/functions/_shared/funnel-events.ts,
 * which the edge function ships with. To send an event that is still marked
 * live: false there, set it to true in the same change.
 *
 * Consent: these follow the same choice as Google Analytics. Without analytics
 * consent nothing is sent and no session id exists, so visitors who decline or
 * ignore the banner are missing from every count. That was picked over an
 * anonymous counter for everyone because the policies promise measurement by
 * consent, and because step conversion needs a session id.
 *
 * The session id is random, lives in sessionStorage until the tab closes, and
 * is dropped when consent is withdrawn. Never send it with a form: it must not
 * be possible to join these rows to a lead.
 */
import {
  FUNNEL_EVENTS,
  FUNNEL_RETENTION_MONTHS,
  type FunnelCta,
  type FunnelEventName,
  type FunnelEventRow,
  type FunnelLocation,
  type FunnelProperties,
} from '../../supabase/functions/_shared/funnel-events.ts';
import { hasConsent, onConsentChange } from '@/lib/consent';
import { logger } from '@/lib/logger';
import { shouldSuppressForOddTraffic } from '@/lib/traffic-detection';

export {
  FUNNEL_EVENTS,
  FUNNEL_RETENTION_MONTHS,
  type FunnelCta,
  type FunnelEventName,
  type FunnelLocation,
};

const FUNCTIONS_URL = import.meta.env.VITE_FUNCTIONS_URL || 'https://functions.danpearson.net';
const SESSION_KEY = 'funnel-session';

let sessionId: string | null = null;

function getSessionId(): string {
  if (sessionId) return sessionId;
  try {
    sessionId = sessionStorage.getItem(SESSION_KEY);
  } catch {
    // Blocked storage: the copy in memory lasts until the next reload.
  }
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    try {
      sessionStorage.setItem(SESSION_KEY, sessionId);
    } catch {
      // As above.
    }
  }
  return sessionId;
}

/** Forgets the session. Runs when analytics consent is withdrawn. */
export function resetFunnelSession(): void {
  sessionId = null;
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing was stored.
  }
}

/** Call once at startup. */
export function initFunnelEvents(): void {
  onConsentChange((consent) => {
    if (!consent.analytics) resetFunnelSession();
  });
}

/**
 * Sends one event and forgets about it: no result, no throw, no wait. Does
 * nothing without analytics consent, on admin and auth pages, or for visits
 * the odd-traffic rules keep out of Google Analytics. That rule goes by
 * country, so a bot from an allowed one that accepts cookies is still counted.
 */
export function recordFunnelEvent<N extends FunnelEventName>(
  event: N,
  properties: FunnelProperties<N> = {}
): void {
  try {
    if (!hasConsent('analytics') || shouldSuppressForOddTraffic()) return;
    if (/^\/(admin|auth)(\/|$)/.test(window.location.pathname)) return;

    const row: FunnelEventRow = {
      event,
      session_id: getSessionId(),
      properties: properties as Record<string, string>,
    };
    // A string body goes out as text/plain, which needs no CORS preflight, and
    // keepalive lets it finish if the click also leaves the page.
    fetch(`${FUNCTIONS_URL}/track-event`, {
      method: 'POST',
      body: JSON.stringify(row),
      keepalive: true,
      credentials: 'omit',
    }).then(
      (response) => {
        if (!response.ok) logger.warn(`Funnel event ${event} refused: ${response.status}`);
      },
      (error) => logger.warn(`Funnel event ${event} not sent:`, error)
    );
  } catch (error) {
    logger.warn(`Funnel event ${event} not sent:`, error);
  }
}

/**
 * Records the event now or, if the visitor has not agreed yet, when they do.
 * For a view, which on a first visit usually happens while the banner is still
 * up. Returns a function that stops waiting; call it when the page closes.
 */
export function recordFunnelEventOnConsent<N extends FunnelEventName>(
  event: N,
  properties?: FunnelProperties<N>
): () => void {
  if (hasConsent('analytics')) {
    recordFunnelEvent(event, properties);
    return () => {};
  }
  const stop = onConsentChange((consent) => {
    if (!consent.analytics) return;
    stop();
    recordFunnelEvent(event, properties);
  });
  return stop;
}
