import { ASK_DAN_RETENTION_DAYS } from '../_shared/retention.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Deletes Ask Dan questions past the period the privacy policy gives. */
// deno-lint-ignore no-explicit-any
export async function deleteOldQuestions(supabase: any, now = new Date()) {
  const cutoff = new Date(now.getTime() - ASK_DAN_RETENTION_DAYS * DAY_MS);
  const { count, error } = await supabase
    .from('ask_dan_log')
    .delete({ count: 'exact' })
    .lt('asked_on', cutoff.toISOString().slice(0, 10));
  if (error) throw error;
  return { issuesFound: 0, issuesFixed: 0, questionsDeleted: count };
}
