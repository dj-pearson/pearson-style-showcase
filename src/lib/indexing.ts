/**
 * Which articles search engines may index. Declared once: the React pages
 * import this module, and scripts/prerender.mjs loads the same file for the
 * robots meta it writes and for sitemap.xml, news-sitemap.xml, llms.txt and
 * rss.xml. Change the policy here, not in article rows.
 *
 * The site is about AI CRM automation, and most of the archive is generated
 * articles about something else. Those stay readable at their URLs but carry
 * `noindex`. An article is indexed when Dan wrote it; anything else is off by
 * default, so an unknown or missing author is noindexed.
 *
 * A byline alone does not prove that: generate-ai-article (the daily brief)
 * and amazon-article-pipeline (the buying guides) both publish as "Dan
 * Pearson". They are recognised by the category each one always writes.
 *
 * Do not disallow these URLs in robots.txt. A crawler has to fetch the page to
 * see the noindex.
 *
 * Keep this file free of imports: the prerenderer transpiles it on its own.
 */

/** Robots meta values, shared so the static head and React's head agree. */
export const ROBOTS_INDEX = 'index, follow';
/** Links still count: a noindexed article points at the pages that matter. */
export const ROBOTS_NOINDEX = 'noindex, follow';

export const INDEXED_AUTHORS: readonly string[] = ['Dan Pearson'];

/** Categories written only by the pipelines in supabase/functions. */
export const AUTOMATED_CATEGORIES: readonly string[] = [
  'AI News', // generate-ai-article
  'Product Reviews', // amazon-article-pipeline
];

/** Slugs indexed whatever their author or category say. */
export const INDEXED_SLUGS: readonly string[] = [];

/**
 * Slugs kept out whatever their author says. Three general AI articles from
 * 2025 that are not about CRM (the owner's decision, 2026-12-22).
 */
export const NOINDEXED_SLUGS: readonly string[] = [
  'how-ai-is-reshaping-modern-business-operations',
  'lovableai-the-revolutionary-ai-app-builder-transforming-software-development-in-2025',
  'ai-agents-the-next-frontier-in-business-automation',
];

export interface IndexableArticle {
  slug: string;
  author?: string | null;
  category?: string | null;
}

const has = (list: readonly string[], value: string | null | undefined) => {
  const wanted = (value ?? '').trim().toLowerCase();
  return list.some((entry) => entry.toLowerCase() === wanted);
};

export function isArticleIndexed({ slug, author, category }: IndexableArticle): boolean {
  if (NOINDEXED_SLUGS.includes(slug)) return false;
  if (INDEXED_SLUGS.includes(slug)) return true;
  return has(INDEXED_AUTHORS, author) && !has(AUTOMATED_CATEGORIES, category);
}

/**
 * Whether a page that lists articles (a category, tag, author or topic hub)
 * may be indexed: it needs at least one indexed article. An empty list is a
 * thin page and is not indexed either.
 */
export function isListingIndexed(articles: readonly IndexableArticle[]): boolean {
  return articles.some(isArticleIndexed);
}
