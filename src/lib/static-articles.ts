import {
  CRM_ARTICLE_INDEX,
  type StaticArticleSummary,
} from '@/content/crm-article-index.generated';
import { SERIES_ENTRIES } from '@/content/series-index.generated';
import { SERIES, seriesEntryPath } from '@/lib/series';
import { publicDb } from '@/integrations/supabase/public-client';
import { logger } from '@/lib/logger';

/**
 * The shape a listing page needs from an article, whichever source it came
 * from. Deliberately narrower than Tables<'articles'> - a listing renders a
 * card, not a body.
 */
export interface ArticleListing {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  category: string | null;
  tags: string[] | null;
  image_url: string | null;
  created_at: string;
  read_time: string | null;
  view_count: number | null;
  featured: boolean | null;
  author: string | null;
  /** Where it lives, when that is not /news/<slug>. */
  href?: string;
}

/**
 * The listing shape for one built-in article. Shared by the listing merge and
 * by search so a built-in article looks identical whichever way it is reached.
 */
function toListing(article: StaticArticleSummary): ArticleListing {
  return {
    id: `static-${article.slug}`,
    slug: article.slug,
    title: article.title,
    excerpt: article.excerpt,
    category: article.category,
    tags: article.tags,
    image_url: null,
    created_at: `${article.published_at}T12:00:00.000Z`,
    read_time: article.read_time,
    // No row means nobody counted, which is not the same as no views. Null, so
    // a card leaves the number out; orderings treat it as zero.
    view_count: null,
    featured: article.featured,
    author: article.author,
  };
}

/**
 * Merges the articles built into the site with whatever the database returned.
 *
 * A database row always wins on a slug collision: once an article is seeded it
 * can be edited in the admin, and the edited copy is the truth. The static
 * entries exist to cover articles that are prerendered and linked but have no
 * row yet (US-074), which without this are absent from every listing on the
 * site even though their pages render (US-082).
 */
export function mergeStaticArticles<T extends { slug: string }>(
  rows: T[] | null | undefined
): (T | ArticleListing)[] {
  const fromDatabase = rows ?? [];
  const seen = new Set(fromDatabase.map((row) => row.slug));

  const missing = CRM_ARTICLE_INDEX.filter((article) => !seen.has(article.slug)).map(toListing);

  return [...fromDatabase, ...missing];
}

/**
 * The built-in articles matching a predicate, minus any slug the caller already
 * has covered. Listing pages that filter server-side (a category archive, an
 * author archive) have no merged list to filter, so they select from the index
 * directly.
 */
export function selectStaticArticles(
  predicate: (article: ArticleListing) => boolean,
  excludeSlugs?: Iterable<string>
): ArticleListing[] {
  const excluded = new Set(excludeSlugs ?? []);
  return CRM_ARTICLE_INDEX.filter((article) => !excluded.has(article.slug))
    .map(toListing)
    .filter(predicate);
}

/**
 * Which built-in slugs already exist as database rows, whatever category or
 * author that row now carries. Bounded to the known slugs, so it is one cheap
 * lookup, and it lets an archive drop the build-time copy of an article that
 * has since been seeded and edited rather than showing stale metadata beside
 * the live row.
 */
export async function fetchSeededStaticSlugs(): Promise<Set<string>> {
  const { data, error } = await publicDb
    .from('articles')
    .select('slug')
    .in('slug', STATIC_ARTICLE_SLUGS);

  if (error) {
    // A failed lookup must not empty the archive: fall back to showing the
    // build-time copies, which is the behaviour when nothing is seeded.
    logger.error('Seeded static slug lookup failed:', error);
    return new Set();
  }

  return new Set((data ?? []).map((row) => row.slug));
}

/** Series entries in the listing shape. Only search uses it: they have no /news page. */
const seriesListings: ArticleListing[] = SERIES_ENTRIES.map((entry) => ({
  id: `${entry.series}-${entry.slug}`,
  slug: entry.slug,
  title: entry.title,
  excerpt: entry.excerpt,
  category: SERIES[entry.series].section,
  tags: entry.tags,
  image_url: null,
  created_at: `${entry.published_at}T12:00:00.000Z`,
  read_time: entry.read_time,
  view_count: null,
  featured: false,
  author: entry.author,
  href: seriesEntryPath(entry.series, entry.slug),
}));

/**
 * Finds built-in articles and series entries matching a search term.
 *
 * Site search queries the database only, so an article that is prerendered but
 * has no row yet is unfindable by title even though its page is live and linked
 * from /news. This searches the same fields the database query does - title,
 * excerpt, category and tags - over the build-time index, and skips any slug
 * the database already returned so a seeded article is never listed twice.
 */
export function searchStaticArticles(
  query: string,
  options: { limit?: number; excludeSlugs?: Iterable<string> } = {}
): ArticleListing[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];

  const excluded = new Set(options.excludeSlugs ?? []);
  const matches = [...CRM_ARTICLE_INDEX.map(toListing), ...seriesListings].filter((article) => {
    if (excluded.has(article.slug)) return false;
    return [article.title, article.excerpt, article.category, ...(article.tags ?? [])].some(
      (text) => text?.toLowerCase().includes(needle)
    );
  });

  return options.limit === undefined ? matches : matches.slice(0, options.limit);
}

/** Every slug the site can serve from its own build. */
export const STATIC_ARTICLE_SLUGS: string[] = CRM_ARTICLE_INDEX.map((article) => article.slug);

/**
 * Featured first, then newest. The database queries already order this way, so
 * a merged list has to be re-sorted or the appended entries all land at the end
 * regardless of date.
 */
export function sortArticleListing<
  T extends { featured?: boolean | null; created_at?: string | null },
>(articles: T[]): T[] {
  return [...articles].sort((a, b) => {
    if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
    return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
  });
}
