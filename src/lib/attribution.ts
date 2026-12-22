import { hasConsent, onConsentChange } from '@/lib/consent';
import { redactIds } from '@/lib/redact-ids';

/**
 * First touch of the visit: the page they landed on, the site that sent them,
 * and any UTM tags. The contact form and /book-audit send it with a lead.
 *
 * It is read once, when the app starts, and always held in memory, which
 * covers the usual visit because navigation here never reloads the page. The
 * privacy policy promises that nothing optional is stored on the device
 * without consent, so sessionStorage (which only adds surviving a reload) is
 * used once analytics consent is given and cleared if it is withdrawn.
 */

export const UTM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
] as const;

export type Attribution = {
  landing_page: string;
  referrer: string;
} & Partial<Record<(typeof UTM_KEYS)[number], string>>;

const STORAGE_KEY = 'lead-attribution';
const MAX_VALUE = 200;

let current: Attribution | null = null;

/** Origin and path only: another site's query string may hold anything. */
function withoutQuery(url: string): string {
  try {
    const { origin, pathname } = new URL(url);
    return `${origin}${pathname}`;
  } catch {
    return '';
  }
}

function fromPage(): Attribution {
  const params = new URLSearchParams(window.location.search);
  const external = document.referrer && !document.referrer.startsWith(window.location.origin);
  const attribution: Attribution = {
    // Whoever shared a scorecard result is not this lead.
    landing_page: redactIds(window.location.pathname),
    referrer: external ? redactIds(withoutQuery(document.referrer)) : '',
  };
  for (const key of UTM_KEYS) {
    const value = params.get(key)?.trim();
    if (value) attribution[key] = value.slice(0, MAX_VALUE);
  }
  return attribution;
}

function readStored(): Attribution | null {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    return stored && typeof (stored as Attribution).landing_page === 'string'
      ? (stored as Attribution)
      : null;
  } catch {
    return null;
  }
}

function syncStorage(): void {
  try {
    if (hasConsent('analytics')) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Blocked or full storage: the copy in memory still works.
  }
}

/** The visit's first touch, captured on the first call. */
export function getAttribution(): Attribution {
  if (!current) {
    current = readStored() ?? fromPage();
    syncStorage();
  }
  return current;
}

/** Call at startup, before the router can change the URL. */
export function initAttribution(): void {
  getAttribution();
  onConsentChange(syncStorage);
}

/** Test hook: forget the visit. */
export function resetAttribution(): void {
  current = null;
}
