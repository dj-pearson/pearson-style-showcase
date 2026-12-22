import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAnalytics } from '@/components/Analytics';
import NewsletterSignup from '@/components/NewsletterSignup';
import { articleCta } from '@/lib/article-cta';

interface ArticleCtaProps {
  slug: string;
  category?: string | null;
}

/** The end of an article: one next step, chosen by the article's ctaKind. */
const ArticleCta = ({ slug, category }: ArticleCtaProps) => {
  const { trackCTA } = useAnalytics();
  const { pathname } = useLocation();
  const cta = articleCta(slug, category);

  return (
    <aside className="mt-12" aria-label="What next">
      {cta.kind === 'newsletter' ? (
        <NewsletterSignup compact source="article" />
      ) : (
        <div className="rounded-xl border border-primary/30 bg-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
          <p className="text-base sm:text-lg text-foreground max-w-[60ch]">{cta.text}</p>
          <Button size="lg" className="mobile-button shrink-0" asChild>
            <Link
              to={`${cta.href}?cta=${encodeURIComponent(slug)}`}
              state={{ from: pathname }}
              onClick={() => trackCTA(cta.label, 'Article end', cta.href)}
            >
              {cta.label}
            </Link>
          </Button>
        </div>
      )}
    </aside>
  );
};

export default ArticleCta;
