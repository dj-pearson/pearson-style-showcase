/**
 * Take a subscriber off the list by the id in their unsubscribe link.
 *
 * Two spellings of one address used to be two rows, and
 * 20261221000401_newsletter_issues_and_nurture.sql merged them. A link signed
 * for the row that went away has to unsubscribe the one that stayed. Kept
 * apart from index.ts so the tests can pass in a database.
 */
export interface UnsubscribeDb {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(table: string): any;
}

async function markUnsubscribed(db: UnsubscribeDb, id: string): Promise<boolean> {
  const { data, error } = await db
    .from('newsletter_subscribers')
    .update({
      active: false,
      unsubscribed_at: new Date().toISOString(),
      confirmation_token_hash: null,
      confirmation_sent_at: null,
    })
    .eq('id', id)
    .select('id');
  if (error) throw new Error(`unsubscribe update failed: ${error.message}`);
  return (data ?? []).length > 0;
}

/**
 * Throws when the database could not answer. A row that has been deleted is
 * not an error: there is nobody left to mail.
 */
export async function unsubscribe(db: UnsubscribeDb, id: string): Promise<void> {
  if (await markUnsubscribed(db, id)) return;

  const { data, error } = await db
    .from('newsletter_subscriber_merges')
    .select('merged_into')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`merged subscriber lookup failed: ${error.message}`);
  if (data) await markUnsubscribed(db, data.merged_into);
}
