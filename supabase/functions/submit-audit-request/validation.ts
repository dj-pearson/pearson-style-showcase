/**
 * Input validation for the /book-audit intake.
 *
 * The CRM list, the ladder rungs and the seat band live in
 * src/lib/crm-automation.ts, which the edge runtime does not ship. This checks
 * shape and size only, so the lists have one definition and a new CRM or rung
 * does not need this function redeployed.
 */
import { text } from '../_shared/leads.ts';
import { validateEmail } from '../send-contact-email/validation.ts';

export interface AuditRequestInput {
  name: string;
  email: string;
  seat_count: number;
  crm: string;
  ladder_rung: number;
  biggest_complaint: string;
  scorecard_result_id: string | null;
  /**
   * What the visitor came for. Left out when there is none, so an ordinary
   * request does not need the column from migration 20261221001201.
   */
  intent?: AuditIntent;
}

/** Matches the check on audit_requests.intent. */
export const AUDIT_INTENTS = ['supervision'] as const;
export type AuditIntent = (typeof AUDIT_INTENTS)[number];

const isIntegerBetween = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function validateAuditRequest(
  body: Record<string, unknown>
): { ok: true; input: AuditRequestInput } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });

  const name = text(body.name, 100);
  if (name.length < 2) return fail('Name must be at least 2 characters');

  const email = text(body.email, 255);
  if (!validateEmail(email)) return fail('Invalid email address');

  if (!isIntegerBetween(body.seat_count, 1, 1_000_000)) {
    return fail('Seat count must be a whole number of 1 or more');
  }

  const crm = text(body.crm, 60);
  if (!/^[a-z0-9-]{1,40}$/.test(crm)) return fail('Choose a CRM');

  if (!isIntegerBetween(body.ladder_rung, 0, 99)) return fail('Choose a ladder rung');

  const complaint = text(body.biggest_complaint, 2000);
  if (complaint.length < 10) return fail('Describe the problem in at least 10 characters');

  // From the URL, so a mangled one is dropped rather than blocking the request.
  const resultId = text(body.scorecard_result_id, 100);

  const intent = AUDIT_INTENTS.find((known) => known === body.intent);

  return {
    ok: true,
    input: {
      name,
      email,
      seat_count: body.seat_count,
      crm,
      ladder_rung: body.ladder_rung,
      biggest_complaint: complaint,
      scorecard_result_id: /^[A-Za-z0-9_-]{1,64}$/.test(resultId) ? resultId : null,
      ...(intent ? { intent } : {}),
    },
  };
}
