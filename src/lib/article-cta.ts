import { CRM_ARTICLE_INDEX, type CtaKind } from '@/content/crm-article-index.generated';
import { SCORECARD_PATH, SERVICE_TIERS } from '@/lib/crm-automation';
import type { FunnelCta } from '../../supabase/functions/_shared/funnel-events.ts';

/**
 * What an article offers when it ends. The React page (ArticleCta) and the
 * static copy in scripts/prerender.mjs both read this. Keep it free of
 * browser code: the prerenderer bundles it.
 */

export interface LinkCta {
  kind: 'link';
  text: string;
  label: FunnelCta;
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

const SCORECARD: LinkCta = {
  kind: 'link',
  text: 'Which rung is your CRM on? Answer twelve questions and see it straight away, with the three fixes to make first. Free, no email needed.',
  label: 'Score your CRM',
  href: SCORECARD_PATH,
};

/**
 * calculator has no page yet (LEAP-005), so it shows the audit card. Give it
 * its own card here when its page ships.
 */
const CTA_BY_KIND: Record<CtaKind, ArticleCtaContent> = {
  'book-audit': BOOK_AUDIT,
  newsletter: { kind: 'newsletter' },
  scorecard: SCORECARD,
  calculator: BOOK_AUDIT,
};

const isCrmCategory = (category?: string | null) => /\bcrm\b/i.test(category ?? '');

/** Database articles have no ctaKind: CRM ones get the audit, the rest the newsletter. */
const defaultKind = (category?: string | null): CtaKind =>
  isCrmCategory(category) ? 'book-audit' : 'newsletter';

/** Ask Dan answers from the CRM articles, so only they offer it. */
export const isCrmArticle = (slug: string, category?: string | null): boolean =>
  isCrmCategory(category) || CRM_ARTICLE_INDEX.some((article) => article.slug === slug);

export function articleCta(slug: string, category?: string | null): ArticleCtaContent {
  const declared = CRM_ARTICLE_INDEX.find((article) => article.slug === slug)?.ctaKind;
  return CTA_BY_KIND[declared ?? defaultKind(category)];
}
