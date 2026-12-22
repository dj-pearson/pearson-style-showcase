import { REPORT_REQUEST_RETENTION_DAYS } from '../_shared/retention.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes the addresses scorecard reports were sent to, once they are past the
 * period the privacy policy gives. The results themselves stay: their links
 * are shared, and they hold nothing about a person.
 */
// deno-lint-ignore no-explicit-any
export async function deleteOldReportRequests(supabase: any, now = new Date()) {
  const cutoff = new Date(now.getTime() - REPORT_REQUEST_RETENTION_DAYS * DAY_MS);
  const { count, error } = await supabase
    .from('crm_audit_report_requests')
    .delete({ count: 'exact' })
    .lt('created_at', cutoff.toISOString());
  if (error) throw error;
  return { issuesFound: 0, issuesFixed: 0, reportRequestsDeleted: count };
}
