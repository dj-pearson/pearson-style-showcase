/**
 * Sends one report email that a visitor asked for, and keeps the record that
 * limits how many go out. Shared by crm-scorecard and crm-roi-report, each with
 * its own table of (id, email, status, created_at, ...).
 */
import {
  EmailRefused,
  SEND_TIMEOUT_MS,
  withTimeout,
  type LeadDb,
  type LeadDeps,
  type OutgoingEmail,
} from './leads.ts';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Report emails in any 24 hours, counted in the database so that changing
 * network address or restarting the server doesn't reset them. The second one
 * is what stops many clients together from mailing strangers in bulk.
 */
export const REPORTS_PER_ADDRESS = 3;
export const REPORTS_TOTAL = 100;

export type ReportOutcome = 'sent' | 'failed' | 'unknown' | 'limited';

export function check(what: string, error: { message: string } | null): void {
  if (error) throw new Error(`${what} failed: ${error.message}`);
}

/**
 * Report emails that went out, may have, or are going out since yesterday, for
 * one address or all. Only a certain failure is left out: if a timeout were,
 * a slow mail provider would switch both limits off.
 */
async function recentReports(db: LeadDb, table: string, email?: string): Promise<number> {
  let query = db
    .from(table)
    .select('id', { count: 'exact', head: true })
    .gte('created_at', new Date(Date.now() - DAY).toISOString())
    .neq('status', 'failed');
  if (email) query = query.eq('email', email);
  const { count, error } = await query;
  check('Report count', error);
  if (typeof count !== 'number') throw new Error('Report count failed: no count returned');
  return count;
}

/**
 * Stores `row`, sends `report` to row.email unless a limit is reached, and
 * records what happened. Throws when the database fails before the send.
 */
export async function sendRequestedReport(
  deps: LeadDeps,
  table: string,
  row: Record<string, unknown> & { email: string },
  report: Omit<OutgoingEmail, 'to'>,
  log: {
    warn(message: string, data?: Record<string, unknown>): void;
    error(message: string, error?: unknown): void;
  },
  sendTimeoutMs = SEND_TIMEOUT_MS
): Promise<ReportOutcome> {
  // Claim a place first and count after, so simultaneous requests see each
  // other: they can be refused one too many, never sent one too many.
  const { data: claimed, error: claimError } = await deps.db
    .from(table)
    .insert({ ...row, status: 'pending' })
    .select('id')
    .single();
  check('Report insert', claimError);

  if (
    (await recentReports(deps.db, table, row.email)) > REPORTS_PER_ADDRESS ||
    (await recentReports(deps.db, table)) > REPORTS_TOTAL
  ) {
    const { error } = await deps.db.from(table).delete().eq('id', claimed.id);
    check('Report release', error);
    log.warn(`Daily report limit reached in ${table}`);
    return 'limited';
  }

  let status: 'sent' | 'failed' | 'unknown';
  try {
    await withTimeout(
      deps.sendEmail({ to: row.email, replyTo: 'dan@danpearson.net', ...report }),
      sendTimeoutMs
    );
    status = 'sent';
  } catch (error) {
    status = error instanceof EmailRefused ? 'failed' : 'unknown';
    log.error(`Report ${claimed.id} in ${table}: ${status}`, error);
  }

  const { error: statusError } = await deps.db.from(table).update({ status }).eq('id', claimed.id);
  if (statusError) log.error(`Could not record the status of report ${claimed.id}`, statusError);
  return status;
}

/** The answer to give for each outcome. */
export const REPORT_RESPONSES: Record<ReportOutcome, [body: object, status: number]> = {
  sent: [{ status: 'sent' }, 200],
  unknown: [{ status: 'unknown' }, 202],
  failed: [{ error: 'The report was not sent' }, 502],
  // Doesn't say which limit, so nobody can test whether an address was used.
  limited: [{ error: 'Too many reports requested. Try again tomorrow.' }, 429],
};
