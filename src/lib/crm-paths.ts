/**
 * Paths that pages in the initial bundle link to. This file imports nothing:
 * the footer is on every page, so taking a path from crm-automation.ts or
 * lead-form.ts would load the whole offer, or zod, before first paint.
 */

/** The free self-serve version of the audit. */
export const SCORECARD_PATH = '/tools/crm-automation-scorecard';

/** What manual CRM entry costs a year, beside what the AI tiers cost. */
export const CALCULATOR_PATH = '/tools/crm-automation-roi-calculator';

/** A sample sales call turned into a CRM record, with its sources. */
export const CALL_DEMO_PATH = '/tools/call-to-crm-demo';

/** /book-audit, naming the link that led there. Articles pass their slug. */
export const bookAuditPath = (ctaId: string): string =>
  `/book-audit?cta=${encodeURIComponent(ctaId)}`;

/** The capture benchmark. A 404 until an edition is in content/benchmarks/. */
export const CRM_CAPTURE_PATH = '/benchmarks/crm-capture';
