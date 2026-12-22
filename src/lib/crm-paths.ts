/**
 * Paths that pages in the initial bundle link to. This file imports nothing:
 * the footer is on every page, so taking a path from crm-automation.ts or
 * lead-form.ts would load the whole offer, or zod, before first paint.
 */

/** The free self-serve version of the audit. */
export const SCORECARD_PATH = '/tools/crm-automation-scorecard';

/** /book-audit, naming the link that led there. Articles pass their slug. */
export const bookAuditPath = (ctaId: string): string =>
  `/book-audit?cta=${encodeURIComponent(ctaId)}`;
