import { FUNNEL_RETENTION_MONTHS } from '../_shared/funnel-events.ts';

/** The first UTC day to keep, as YYYY-MM-DD. */
export function funnelCutoff(now: Date): string {
  const cutoff = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - FUNNEL_RETENTION_MONTHS, 1)
  );
  // Day 31 in a month without one becomes that month's last day.
  const lastDay = new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0));
  cutoff.setUTCDate(Math.min(now.getUTCDate(), lastDay.getUTCDate()));
  return cutoff.toISOString().slice(0, 10);
}

/**
 * Deletes funnel events past the period the privacy policy gives. The period
 * is not a task setting, so nobody can make the policy untrue from the admin.
 */
// deno-lint-ignore no-explicit-any
export async function deleteOldFunnelEvents(supabase: any, now = new Date()) {
  const { count, error } = await supabase
    .from('funnel_events')
    .delete({ count: 'exact' })
    .lt('occurred_on', funnelCutoff(now));
  if (error) throw error;
  return { issuesFound: 0, issuesFixed: 0, eventsDeleted: count };
}
