/**
 * On since 2026-12-22, when Dan agreed to check every read himself, which is
 * what the box promises. Set it to false to stop offering new ones; requests
 * already made stay in the admin.
 */
export const TRIAGE_OFFERED: boolean = true;

/**
 * The box a visitor ticks to get a written read of their scorecard result, in
 * the words they see. crm-scorecard stores these words with the request, and
 * generate-audit-triage sends to nobody without them. A change here applies to
 * new requests only.
 */
export const TRIAGE_CONSENT =
  "Also send me a short written read of this result: which gaps matter most and what to fix first. AI drafts it from my answers and Dan Pearson checks it before it's sent. It's one more email, and it doesn't put me on a list.";
