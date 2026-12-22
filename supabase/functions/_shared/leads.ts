/**
 * Lead capture shared by send-contact-email and submit-audit-request.
 *
 * The row is written before any mail is sent, so a mail outage costs a
 * notification and never a lead. Each row says whether the owner was told:
 * notification_status is pending, then sent or failed.
 *
 * A form reuses its submission_id when it sends the same content again. The
 * second insert hits the unique index on submission_id, and storeLead treats
 * that as the first one having worked: no second row, and no second email
 * unless the first one failed.
 *
 * No remote imports, so the handlers can be tested without a network. The live
 * client and mailer are built in lead-deps.ts.
 */

export type LeadTable = 'contact_submissions' | 'audit_requests';

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export interface LeadDb {
  // The query builder's own types need the generated schema, which these
  // functions do not load.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(table: string): any;
}

export interface LeadDeps {
  db: LeadDb;
  /** Where owner notifications go. */
  ownerEmail: string;
  /**
   * Resolves once the provider accepted the message. Rejects with
   * EmailRefused when it certainly did not go out, and with anything else when
   * that can't be known.
   */
  sendEmail(email: OutgoingEmail): Promise<void>;
}

/** The message was not sent: refused by the provider, or never offered to it. */
export class EmailRefused extends Error {}

interface LeadLog {
  error(message: string, error?: unknown): void;
}

const UNIQUE_VIOLATION = '23505';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A mail provider that never answers must not turn a stored lead into a 504. */
export const SEND_TIMEOUT_MS = 10_000;

/**
 * Trimmed and capped, or '' for anything that is not a string. NUL goes too:
 * Postgres refuses it in a text column, which would fail the whole insert.
 */
export function text(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.replaceAll('\0', '').trim().slice(0, maxLength) : '';
}

/** Mail providers reject a subject with a line break in it. */
export const oneLine = (value: string): string => value.replace(/\s+/g, ' ');

/** The form's id, or a fresh one for a page cached from before forms sent it. */
export function submissionId(value: unknown): string {
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value : crypto.randomUUID();
}

const orNull = (value: string): string | null => value || null;

/**
 * Where the lead came from. Every field is optional and a bad one becomes
 * null: broken attribution is no reason to refuse someone's message.
 */
export function attributionColumns(body: Record<string, unknown>) {
  const raw =
    body.attribution && typeof body.attribution === 'object'
      ? (body.attribution as Record<string, unknown>)
      : {};
  const referrer = text(raw.referrer, 500);
  return {
    cta_id: orNull(text(body.cta_id, 200)),
    referring_page: orNull(text(body.referring_page, 500)),
    landing_page: orNull(text(raw.landing_page, 500)),
    referrer_url: /^https?:\/\//i.test(referrer) ? referrer : null,
    utm_source: orNull(text(raw.utm_source, 200)),
    utm_medium: orNull(text(raw.utm_medium, 200)),
    utm_campaign: orNull(text(raw.utm_campaign, 200)),
    utm_term: orNull(text(raw.utm_term, 200)),
    utm_content: orNull(text(raw.utm_content, 200)),
  };
}

/**
 * Insert the lead, or recognise it as one already stored. Throws when it could
 * not be stored, which callers must report as a failure.
 *
 * `notifyId` is the row to send mail for, or null when another request for the
 * same submission has sent it or is sending it. `alreadyNotified` tells those
 * two apart: true only when the stored row says the owner's email went out.
 */
export async function storeLead(
  db: LeadDb,
  table: LeadTable,
  row: Record<string, unknown> & { submission_id: string }
): Promise<{ notifyId: string | null; alreadyNotified: boolean }> {
  const { data, error } = await db
    .from(table)
    .insert({ ...row, notification_status: 'pending' })
    .select('id')
    .single();
  if (!error) return { notifyId: data.id, alreadyNotified: false };
  if (error.code !== UNIQUE_VIOLATION) {
    throw new Error(`${table} insert failed (${error.code ?? 'no code'}): ${error.message}`);
  }

  // Already stored. If its notification failed, this retry takes it over; the
  // status filter lets only one of two simultaneous retries do so.
  const { data: claimed, error: claimError } = await db
    .from(table)
    .update({ notification_status: 'pending' })
    .eq('submission_id', row.submission_id)
    .eq('notification_status', 'failed')
    .select('id');
  if (claimError) throw new Error(`${table} retry lookup failed: ${claimError.message}`);
  if (claimed?.[0]) return { notifyId: claimed[0].id, alreadyNotified: false };

  // Pending means another request is still sending it, or died trying. Either
  // way nobody can say yet that the owner was told. Nor can we when this read
  // fails, and the lead itself is safe, so that is no reason for an error.
  const { data: stored } = await db
    .from(table)
    .select('notification_status')
    .eq('submission_id', row.submission_id)
    .maybeSingle();
  return { notifyId: null, alreadyNotified: stored?.notification_status === 'sent' };
}

export async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer from the mail provider in ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tell the owner, and record on the row whether that worked. Never throws: the
 * lead is already stored. Returns whether the email went out.
 */
export async function notifyOwner(
  deps: LeadDeps,
  table: LeadTable,
  id: string,
  email: Omit<OutgoingEmail, 'to'>,
  log: LeadLog,
  timeoutMs: number = SEND_TIMEOUT_MS
): Promise<boolean> {
  let sent = false;
  try {
    await withTimeout(deps.sendEmail({ ...email, to: deps.ownerEmail }), timeoutMs);
    sent = true;
  } catch (error) {
    log.error(`Owner notification failed; the lead is stored in ${table} as ${id}`, error);
  }

  try {
    const { error } = await deps.db
      .from(table)
      .update({ notification_status: sent ? 'sent' : 'failed' })
      .eq('id', id);
    if (error) throw new Error(error.message);
  } catch (error) {
    log.error(`Could not record the notification status on ${table} ${id}`, error);
  }
  return sent;
}
