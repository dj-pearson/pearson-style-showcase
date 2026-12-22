import { SCORECARD_RESULT_RETENTION_MONTHS } from '../_shared/retention.ts';
import { monthsCutoff } from './funnel-retention.ts';

/**
 * Deletes scorecard results past the period the privacy policy gives. The share
 * link stops working with it. An audit request that came from a result keeps
 * its own copy of what matters and is not touched.
 */
// deno-lint-ignore no-explicit-any
export async function deleteOldScorecardResults(supabase: any, now = new Date()) {
  const { count, error } = await supabase
    .from('crm_audit_results')
    .delete({ count: 'exact' })
    .lt('created_at', monthsCutoff(now, SCORECARD_RESULT_RETENTION_MONTHS));
  if (error) throw error;
  return { issuesFound: 0, issuesFixed: 0, resultsDeleted: count };
}
