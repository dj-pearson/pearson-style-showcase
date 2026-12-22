import { useCallback, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { getAttribution } from '@/lib/attribution';
import { redactIds } from '@/lib/redact-ids';
import { validateUrlParam } from '@/lib/security';

/** What the contact form and the /book-audit intake have in common. */

// The address the rest of the site publishes (Footer, Connect, AuthorByline).
export const CONTACT_EMAIL = 'dan@danpearson.net';

/*
 * Letters from any script, plus the combining marks that accented and
 * non-Latin names are built from, and the four separators real names use:
 * space, hyphen, apostrophe (straight and the curly one phone keyboards
 * insert), and the period in an initial.
 *
 * The previous rule was /^[a-zA-Z\s]+$/, which rejected O'Brien, Mary-Jane,
 * Jose Garcia spelled with its accent, and every name not written in Latin
 * letters - people who then had no way to send a message at all.
 */
const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}\s'\u2019.-]*$/u;

export const leadName = z
  .string()
  .min(2, 'Name must be at least 2 characters')
  .max(50, 'Name must be less than 50 characters')
  .regex(NAME_PATTERN, 'Name must start with a letter and contain no digits or symbols');

export const leadEmail = z
  .string()
  .email('Please enter a valid email address')
  .max(100, 'Email must be less than 100 characters');

/** What both lead functions answer once the row is stored. */
export interface LeadResponse {
  /** False when the lead is stored but the email about it failed. */
  notified?: boolean;
}

/** /book-audit, naming the link that led there. Articles pass their slug. */
export const bookAuditPath = (ctaId: string): string =>
  `/book-audit?cta=${encodeURIComponent(ctaId)}`;

/**
 * An id per distinct submission. Sending the same values again gives the same
 * id, so a double click or a retry after a lost response is one lead on the
 * server. Changed values are a new submission.
 */
export function useSubmissionId(): (values: unknown) => string {
  const last = useRef({ values: '', id: '' });
  return useCallback((values: unknown) => {
    const serialized = JSON.stringify(values);
    if (!last.current.id || last.current.values !== serialized) {
      last.current = { values: serialized, id: newId() };
    }
    return last.current.id;
  }, []);
}

/** crypto.randomUUID is missing before Safari 15.4 and outside HTTPS. */
function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/**
 * The page on this site that linked here, if it is known. A scorecard result
 * loses its id: /book-audit sends the one the visitor chose in its own field.
 */
function referringPage(state: unknown): string | null {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from === 'string' && from.startsWith('/')) return redactIds(from);
  // A link opened in a new tab, or clicked before the app had loaded.
  const { origin, pathname } = window.location;
  if (!document.referrer.startsWith(`${origin}/`)) return null;
  const previous = new URL(document.referrer).pathname;
  return previous === pathname ? null : redactIds(previous);
}

/**
 * The source fields both lead functions accept. `defaultCtaId` names the page
 * itself, for visitors who arrived without a ?cta= in the link.
 */
export function useLeadSource(defaultCtaId: string) {
  const [params] = useSearchParams();
  const { state } = useLocation();
  return {
    cta_id: validateUrlParam(params.get('cta') ?? '') ?? defaultCtaId,
    referring_page: referringPage(state),
    attribution: getAttribution(),
  };
}
