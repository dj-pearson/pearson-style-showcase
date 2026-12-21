import { CRM_ARTICLE_INDEX, type CtaKind } from '@/content/crm-article-index.generated';
import { SERVICE_TIERS } from '@/lib/crm-automation';

/**
 * What an article offers when it ends. The React page (ArticleCta) and the
 * static copy in scripts/prerender.mjs both read this. Keep it free of
 * browser code: the prerenderer bundles it.
 */

export interface LinkCta {
  kind: 'link';
  text: string;
  label: string;
  /** The page, without the article's slug; the caller adds it as the CTA id. */
  href: string;
}

export type ArticleCtaContent = LinkCta | { kind: 'newsletter' };

const AUDIT = SERVICE_TIERS[0];

const BOOK_AUDIT: LinkCta = {
  kind: 'link',
  text: `Want this applied to your CRM? The audit is ${AUDIT.priceLabel} and takes ${AUDIT.duration}.`,
  label: 'Book an audit',
  href: '/book-audit',
};

/**
 * scorecard and calculator have no page yet (LEAP-003, LEAP-005), so they show
 * the audit card. Give each its own card here when its page ships.
 */
const CTA_BY_KIND: Record<CtaKind, ArticleCtaContent> = {
  'book-audit': BOOK_AUDIT,
  newsletter: { kind: 'newsletter' },
  scorecard: BOOK_AUDIT,
  calculator: BOOK_AUDIT,
};

/** Database articles have no ctaKind: CRM ones get the audit, the rest the newsletter. */
const defaultKind = (category?: string | null): CtaKind =>
  /\bcrm\b/i.test(category ?? '') ? 'book-audit' : 'newsletter';

export function articleCta(slug: string, category?: string | null): ArticleCtaContent {
  const declared = CRM_ARTICLE_INDEX.find((article) => article.slug === slug)?.ctaKind;
  return CTA_BY_KIND[declared ?? defaultKind(category)];
}
