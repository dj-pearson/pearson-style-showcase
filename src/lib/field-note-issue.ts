import { SERIES_ENTRIES } from '@/content/series-index.generated';
import { getCanonicalUrl } from '@/lib/seo';
import { seriesEntryPath } from '@/lib/series';

/** A published field note as the start of a newsletter issue (LEAP-017). */

export interface IssueDraft {
  subject: string;
  body_markdown: string;
}

export const FIELD_NOTES = SERIES_ENTRIES.filter((entry) => entry.series === 'field-notes');

/**
 * What the email can show: links need a full address, and an image would
 * print as its markdown, so its line goes. The note's own address is added.
 */
export function toIssueMarkdown(body: string, url: string): string {
  const text = body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\]\(\/(?!\/)/g, `](${new URL(url).origin}/`)
    .replace(/\]\(#/g, `](${url}#`)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return `${text}\n\n[Read this note on the site](${url})`;
}

export async function fieldNoteIssue(slug: string): Promise<IssueDraft> {
  const note = FIELD_NOTES.find((entry) => entry.slug === slug);
  const { SERIES_BODIES } = await import('@/content/series-bodies.generated');
  const body = SERIES_BODIES[`field-notes/${slug}`];
  if (!note || body === undefined) throw new Error(`No published field note ${slug}`);
  return {
    subject: note.title,
    body_markdown: toIssueMarkdown(body, getCanonicalUrl(seriesEntryPath('field-notes', slug))),
  };
}
