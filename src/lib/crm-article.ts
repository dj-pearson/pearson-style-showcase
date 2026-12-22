import { CRM_ARTICLE_INDEX } from '@/content/crm-article-index.generated';

/**
 * Apart from article-cta.ts because every article page needs this at once,
 * while the end-of-article offer and its copy load as the reader nears them.
 */
export const isCrmCategory = (category?: string | null) => /\bcrm\b/i.test(category ?? '');

/** Ask Dan answers from the CRM articles, so only they offer it. */
export const isCrmArticle = (slug: string, category?: string | null): boolean =>
  isCrmCategory(category) || CRM_ARTICLE_INDEX.some((article) => article.slug === slug);
