/**
 * What the newsletter records about consent (LEAP-007). Pure, no imports, so
 * the signup form can import the types and the Deno tests run offline.
 */

/** Forms that may sign someone up. Add the value here before a form sends it. */
export const NEWSLETTER_SOURCES = [
  'homepage',
  'news',
  'article',
  'scorecard',
  'calculator',
  'book-audit',
] as const;

export type NewsletterSource = (typeof NEWSLETTER_SOURCES)[number];

/**
 * The source from a signup body: null when the caller sent none, undefined
 * when it sent something that is not on the list.
 */
export function parseNewsletterSource(value: unknown): NewsletterSource | null | undefined {
  if (value === undefined || value === null) return null;
  return NEWSLETTER_SOURCES.find((source) => source === value);
}

/**
 * How we know a subscriber agreed. The same list is the CHECK constraint in
 * 20261221000401_newsletter_issues_and_nurture.sql, which explains each value;
 * src/lib/__tests__/newsletter-config.test.ts compares the two.
 */
export const CONSENT_BASES = ['double_opt_in', 'legacy_single_opt_in'] as const;

export type ConsentBasis = (typeof CONSENT_BASES)[number];

export interface ConsentRecord {
  consent_basis: ConsentBasis;
  consented_at: string;
}

/** The consent columns to write. Throws on an unknown basis instead of picking one. */
export function consentRecord(basis: unknown, at: string): ConsentRecord {
  const known = CONSENT_BASES.find((b) => b === basis);
  if (!known) throw new Error(`Unknown consent basis: ${String(basis)}`);
  return { consent_basis: known, consented_at: at };
}
