import { REPORT_REQUEST_RETENTION_DAYS } from '../_shared/retention.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes the addresses reports were sent to, once they are past the period
 * the privacy policy gives. Scorecard results themselves stay longer (see
 * scorecard-result-retention.ts): their links are shared, and they hold nothing
 * about a person. A calculator request has no
 * shared result, so its figures go with the address.
 */
export async function deleteOldReportRequests(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  table: 'crm_audit_report_requests' | 'calculator_report_requests',
  now = new Date()
) {
  const cutoff = new Date(now.getTime() - REPORT_REQUEST_RETENTION_DAYS * DAY_MS);
  const { count, error } = await supabase
    .from(table)
    .delete({ count: 'exact' })
    .lt('created_at', cutoff.toISOString());
  if (error) throw error;
  return { issuesFound: 0, issuesFixed: 0, reportRequestsDeleted: count };
}
