import { lazy, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, Navigate } from 'react-router-dom';
import Navigation from '../components/Navigation';
import Footer from '../components/Footer';
import SEO from '../components/SEO';
import MarkdownRenderer from '../components/MarkdownRenderer';
import { ReadingProgress } from '../components/ReadingProgress';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Calendar,
  Clock,
  Eye,
  ArrowLeft,
  Share2,
  Linkedin,
  Twitter,
  Link as LinkIcon,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search as SearchIcon,
} from 'lucide-react';
import { publicDb } from '@/integrations/supabase/public-client';
import { Tables } from '@/integrations/supabase/types';
import { Link } from 'react-router-dom';
import { useArticleFunnelView, useArticleView } from '@/hooks/useArticleView';
import { useAffiliateTracking } from '@/hooks/useAffiliateTracking';
import { useToast } from '@/hooks/use-toast';
import { validateUrlParam } from '@/lib/security';
import { isArticleIndexed } from '@/lib/indexing';
import { articlePrerenderKey, readPrerenderData, toStaticArticleRow } from '@/lib/prerenderData';
import { ARTICLE_HEADER } from '@/lib/prerender-classes';
import AuthorByline from '../components/article/AuthorByline';
import Breadcrumbs from '../components/Breadcrumbs';
import StructuredData from '../components/SEO/StructuredData';
import RelatedArticles from '../components/article/RelatedArticles';
import KeyTakeaways, { extractKeyTakeaways } from '../components/article/KeyTakeaways';
import TableOfContents from '../components/article/TableOfContents';
import OptimizedImage from '../components/OptimizedImage';
import LazySection from '../components/LazySection';
import { isCrmArticle } from '@/lib/crm-article';
import { useAnalytics } from '@/components/Analytics';

// Below the article, so they don't compete with its text for the first load.
const VerticalCaseStudies = lazy(() => import('@/components/case-studies/VerticalCaseStudies'));
const AskDan = lazy(() => import('../components/AskDan'));
const ArticleCta = lazy(() => import('../components/article/ArticleCta'));

// Fallback for og:image, the Article image and the publisher logo. The 512px
// icon is what index.html already serves as the site-wide og:image.
// 1200x630 card for og:image and the Article image; the square icon stays the publisher logo.
const DEFAULT_SOCIAL_IMAGE = 'https://danpearson.net/og-default.png';
const PUBLISHER_LOGO = 'https://danpearson.net/android-chrome-512x512.png';

type SharePlatform = 'linkedin' | 'x' | 'copy' | 'native';

/** The article URL with share attribution, so visits from a share show up as such. */
function buildShareUrl(platform: SharePlatform): string {
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set('utm_source', platform);
  url.searchParams.set('utm_medium', 'share');
  return url.toString();
}

type Article = Tables<'articles'>;

/**
 * Loads the build-time copy of a prerendered article and shapes it like a row
 * from the articles table. Imported dynamically so none of the article bodies
 * reach the initial bundle - the chunk is only fetched on the fallback path.
 */
async function loadStaticArticle(slug: string): Promise<Article | null> {
  try {
    const { findStaticArticle } = await import('@/content/crm-articles.generated');
    const staticArticle = findStaticArticle(slug);
    return staticArticle ? toStaticArticleRow(staticArticle) : null;
  } catch {
    return null;
  }
}

const Article = () => {
  const { slug: rawSlug } = useParams<{ slug: string }>();
  const { toast } = useToast();
  const { trackShare } = useAnalytics();
  // Set after mount so the prerendered markup and the first client render match.
  const [canNativeShare, setCanNativeShare] = useState(false);
  useEffect(() => {
    setCanNativeShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  }, []);
  const slug = rawSlug ? validateUrlParam(rawSlug) : null;
  // The prerendered page embeds this query's result, so the first commit is
  // the article rather than a skeleton over the HTML already on screen.
  const prerendered = slug
    ? readPrerenderData<Article | null>(articlePrerenderKey(slug))
    : undefined;

  const {
    data: article,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ['article', slug],
    queryFn: async () => {
      if (!slug) throw new Error('No slug provided');

      const { data, error } = await publicDb
        .from('articles')
        .select('*')
        .eq('slug', slug)
        .eq('published', true)
        .maybeSingle();

      // On a prerendered page the build already embedded this slug's answer.
      // Reusing it on the fallback paths below skips downloading the generated
      // article bundle (~49 KB gzip) just to rebuild the same row.
      const embedded = prerendered?.data ?? null;

      if (error) {
        // The prerendered markdown is a usable answer even when the database
        // is unreachable, so a fetch failure falls through to it rather than
        // straight to an error screen.
        const fallback = embedded ?? (await loadStaticArticle(slug));
        if (fallback) return fallback;
        throw error;
      }

      // A prerendered slug with no row behind it is the live state of
      // production for all twelve CRM articles (US-074): the page serves a
      // complete article to a crawler and, without this, "Article Not Found"
      // to the human reading it. Render the same markdown the page was built
      // from instead. Only an embedded markdown copy is reused here; an
      // embedded database row with no live row means the article was
      // unpublished after the build. Client-side navigation has no embedded
      // data and still loads the static copy.
      if (!data) {
        if (embedded?.id?.startsWith('static-')) return embedded;
        return (await loadStaticArticle(slug)) ?? null;
      }

      return data as Article | null;
    },
    enabled: !!slug,
    initialData: prerendered?.data,
    initialDataUpdatedAt: prerendered?.updatedAt,
  });

  // Extract key takeaways for AI search optimization
  const keyTakeaways = article?.content ? extractKeyTakeaways(article.content) : [];

  // Track affiliate link clicks
  useAffiliateTracking(article?.id || '');

  // Count the read. Skipped for an article served from the build-time markdown:
  // there is no row behind it, so there is nothing to count yet.
  useArticleView(slug, Boolean(article) && !article?.id?.startsWith('static-'));
  useArticleFunnelView(slug, Boolean(article));

  const handleShare = async (platform: SharePlatform) => {
    const url = buildShareUrl(platform);
    const title = article?.title || '';
    // Track only a share that happened. window.open with noopener always
    // returns null, so for LinkedIn and X a call that didn't throw is the
    // best signal available.
    const shared = () => {
      if (slug) trackShare(platform, slug);
    };

    switch (platform) {
      case 'linkedin':
        window.open(
          `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
          '_blank',
          'noopener,noreferrer'
        );
        shared();
        break;
      case 'x':
        window.open(
          `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`,
          '_blank',
          'noopener,noreferrer'
        );
        shared();
        break;
      case 'native':
        try {
          await navigator.share({ title, url });
          shared();
        } catch {
          // Dismissing the share sheet rejects too; nothing to report.
        }
        break;
      case 'copy':
        try {
          await navigator.clipboard.writeText(url);
          shared();
          toast({ title: 'Link copied', description: 'The article link is on your clipboard.' });
        } catch {
          toast({
            title: "Couldn't copy the link",
            description: url,
          });
        }
        break;
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  if (!slug) {
    return <Navigate to="/news" replace />;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col">
        {/* SEO fallback during loading - ensures crawlers see valid meta tags */}
        <SEO
          title={`Article | Dan Pearson`}
          description="Read the latest insights on AI automation, business development, and technology from Dan Pearson."
          keywords="AI automation, business automation, technology insights, Dan Pearson"
          url={`https://danpearson.net/news/${slug}`}
          type="article"
        />
        <Navigation />
        <main
          id="main-content"
          className="flex-1 pt-20 px-4 md:px-6"
          role="status"
          aria-label="Loading article"
        >
          <div className="container mx-auto max-w-4xl">
            <div className="animate-pulse space-y-8">
              {/* Breadcrumb skeleton */}
              <div className="flex gap-2 items-center">
                <div className="h-4 bg-muted rounded w-12"></div>
                <div className="h-4 bg-muted rounded w-4"></div>
                <div className="h-4 bg-muted rounded w-16"></div>
              </div>
              {/* Category badge */}
              <div className="h-6 bg-muted rounded w-24"></div>
              {/* Title */}
              <div className="h-10 bg-muted rounded w-3/4"></div>
              {/* Excerpt */}
              <div className="h-6 bg-muted rounded w-2/3"></div>
              {/* Meta info */}
              <div className="flex gap-6">
                <div className="h-4 bg-muted rounded w-32"></div>
                <div className="h-4 bg-muted rounded w-24"></div>
                <div className="h-4 bg-muted rounded w-20"></div>
              </div>
              {/* Tags */}
              <div className="flex gap-2">
                <div className="h-6 bg-muted rounded w-16"></div>
                <div className="h-6 bg-muted rounded w-20"></div>
                <div className="h-6 bg-muted rounded w-14"></div>
              </div>
              {/* Image placeholder */}
              <div className="h-64 bg-muted rounded"></div>
              {/* Content paragraphs */}
              <div className="space-y-4">
                <div className="h-4 bg-muted rounded"></div>
                <div className="h-4 bg-muted rounded"></div>
                <div className="h-4 bg-muted rounded w-5/6"></div>
                <div className="h-4 bg-muted rounded"></div>
                <div className="h-4 bg-muted rounded w-4/5"></div>
              </div>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  // A failed fetch and a missing article are different things and used to
  // share one screen. Telling a reader on a dropped connection that the article
  // "doesn't exist" is wrong, sends them away from a page that is fine, and -
  // because the prerendered HTML has already been replaced by this point -
  // turns a transient outage into a soft 404 for a crawler that renders JS.
  if (error) {
    return (
      <div className="min-h-screen flex flex-col">
        <SEO
          title="Article | Dan Pearson"
          description="Read the latest insights on AI automation, business development, and technology from Dan Pearson."
          url={`https://danpearson.net/news/${slug}`}
          type="article"
        />
        <Navigation />
        <main id="main-content" className="flex-1 pt-20 px-4 md:px-6" role="main">
          <div className="container mx-auto max-w-4xl">
            <div className="text-center py-16" role="alert">
              <h1 className="text-2xl font-bold mb-4">This article didn't load</h1>
              <p className="text-muted-foreground mb-8">
                Something went wrong on the way to the server. The article is still there.
              </p>
              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                <Button onClick={() => refetch()} disabled={isFetching}>
                  {isFetching ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />
                      Retrying
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2" aria-hidden="true" />
                      Try again
                    </>
                  )}
                </Button>
                <Button variant="outline" asChild>
                  <Link to="/news">
                    <ArrowLeft className="w-4 h-4 mr-2" aria-hidden="true" />
                    Back to News
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!article) {
    return (
      <div className="min-h-screen flex flex-col">
        {/* noIndex: the URL resolved but there is nothing here, so it must not
            be indexed as a thin page. */}
        <SEO
          title="Article Not Found | Dan Pearson"
          description="The article you're looking for doesn't exist or has been removed."
          url={`https://danpearson.net/news/${slug}`}
          type="website"
          noIndex={true}
        />
        <Navigation />
        <main id="main-content" className="flex-1 pt-20 px-4 md:px-6" role="main">
          <div className="container mx-auto max-w-4xl">
            <div className="text-center py-16" role="alert">
              <h1 className="text-2xl font-bold mb-4">Article Not Found</h1>
              <p className="text-muted-foreground mb-8">
                The article you're looking for doesn't exist or has been removed.
              </p>
              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                <Button asChild>
                  <Link to="/news">
                    <ArrowLeft className="w-4 h-4 mr-2" aria-hidden="true" />
                    Back to News
                  </Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link to={`/search?q=${encodeURIComponent(slug)}`}>
                    <SearchIcon className="w-4 h-4 mr-2" aria-hidden="true" />
                    Search for it
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const breadcrumbItems = [
    { label: 'Home', path: '/' },
    { label: 'News', path: '/news' },
    { label: article.title, path: `/news/${article.slug}` },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <ReadingProgress />
      <SEO
        title={`${article.seo_title || article.title} | Dan Pearson`}
        description={article.seo_description || article.excerpt}
        keywords={
          article.seo_keywords
            ? article.seo_keywords.join(', ')
            : `${article.title}, AI automation, business automation, ${article.category}`
        }
        url={`https://danpearson.net/news/${article.slug}`}
        type="article"
        noIndex={!isArticleIndexed(article)}
        image={
          article.social_image_url && article.social_image_url.startsWith('http')
            ? article.social_image_url
            : article.social_image_url
              ? `https://danpearson.net${article.social_image_url}`
              : article.image_url && article.image_url.startsWith('http')
                ? article.image_url
                : article.image_url
                  ? `https://danpearson.net${article.image_url}`
                  : DEFAULT_SOCIAL_IMAGE
        }
        publishedTime={article.created_at || undefined}
        modifiedTime={article.updated_at || undefined}
        section={article.category}
        tags={article.tags || []}
        citationSource={`Dan Pearson - ${article.category}`}
        contentSummary={
          keyTakeaways.length > 0
            ? keyTakeaways.slice(0, 3).join('. ')
            : article.excerpt || undefined
        }
      />

      {/* Enhanced Article Schema with Author Authority & AI Search Optimization */}
      <StructuredData
        type="article"
        data={{
          headline: article.title,
          description: article.excerpt,
          image:
            article.social_image_url && article.social_image_url.startsWith('http')
              ? article.social_image_url
              : article.social_image_url
                ? `https://danpearson.net${article.social_image_url}`
                : article.image_url && article.image_url.startsWith('http')
                  ? article.image_url
                  : article.image_url
                    ? `https://danpearson.net${article.image_url}`
                    : DEFAULT_SOCIAL_IMAGE,
          author: {
            '@type': 'Person',
            name: article.author || 'Dan Pearson',
            url: 'https://danpearson.net/about',
            jobTitle: 'AI CRM Automation Consultant',
            worksFor: {
              '@type': 'Organization',
              name: 'Pearson Media LLC',
            },
            sameAs: ['https://linkedin.com/in/danpearson', 'https://github.com/dj-pearson'],
          },
          publisher: {
            '@type': 'Person',
            name: 'Dan Pearson',
            url: 'https://danpearson.net',
            logo: {
              '@type': 'ImageObject',
              url: PUBLISHER_LOGO,
            },
          },
          datePublished: article.created_at,
          dateModified: article.updated_at || article.created_at,
          mainEntityOfPage: {
            '@type': 'WebPage',
            '@id': `https://danpearson.net/news/${article.slug}`,
          },
          keywords: (article.tags || []).join(', '),
          articleSection: article.category,
          wordCount: article.content ? article.content.trim().split(/\s+/).length : 0,
          slug: article.slug,

          // AI Search Optimization: Entity linking
          // Use tags as "about" topics and category as primary topic
          about: [article.category, ...(article.tags || [])].filter(Boolean),

          // Mentions: Extract key entities (tags serve as entity mentions)
          mentions: article.tags || [],

          // Speakable: CSS selectors for content suitable for voice search
          speakable: [
            '#key-takeaways-heading',
            '[itemprop="headline"]',
            '[itemprop="description"]',
          ],

          // Abstract: Key takeaways summary for AI engines
          abstract:
            keyTakeaways.length > 0
              ? `Key points: ${keyTakeaways.slice(0, 3).join('. ')}`
              : article.excerpt,
        }}
      />

      {/* Breadcrumb Schema */}
      <StructuredData
        type="breadcrumb"
        data={{
          items: breadcrumbItems.map((item, index) => ({
            name: item.label,
            url: `https://danpearson.net${item.path}`,
          })),
        }}
      />

      <Navigation />
      <main id="main-content" className="flex-1 pt-20 px-4 md:px-6">
        <div className="container mx-auto max-w-4xl">
          {/* Breadcrumbs */}
          <div className="mb-6">
            {/* Breadcrumbs adds Home itself; passing it again showed "Home > Home". */}
            <Breadcrumbs items={breadcrumbItems.slice(1)} />
          </div>

          {/* Semantic Article Structure */}
          <article className="space-y-8" itemScope itemType="https://schema.org/Article">
            <header className={ARTICLE_HEADER.header}>
              <div className={ARTICLE_HEADER.badges}>
                <Badge className={ARTICLE_HEADER.categoryBadge} itemProp="articleSection">
                  {article.category}
                </Badge>
                {article.featured && (
                  <Badge variant="secondary" className={ARTICLE_HEADER.featuredBadge}>
                    Featured
                  </Badge>
                )}
              </div>

              <h1 className={ARTICLE_HEADER.title} itemProp="headline">
                {article.title}
              </h1>

              <p className={ARTICLE_HEADER.lead} itemProp="description">
                {article.excerpt}
              </p>

              <div className={ARTICLE_HEADER.meta}>
                <div className={ARTICLE_HEADER.metaItem}>
                  <Calendar className={ARTICLE_HEADER.metaIcon} aria-hidden="true" />
                  <time itemProp="datePublished" dateTime={article.created_at!}>
                    <span className="sr-only">Published on </span>
                    {formatDate(article.created_at!)}
                  </time>
                </div>
                {article.updated_at && article.updated_at !== article.created_at && (
                  <div className={ARTICLE_HEADER.metaItem}>
                    <span className={ARTICLE_HEADER.metaLabel}>Updated:</span>
                    <time itemProp="dateModified" dateTime={article.updated_at}>
                      {formatDate(article.updated_at)}
                    </time>
                  </div>
                )}
                <div className={ARTICLE_HEADER.metaItem}>
                  <Clock className={ARTICLE_HEADER.metaIcon} aria-hidden="true" />
                  <span>
                    <span className="sr-only">Reading time: </span>
                    {article.read_time}
                  </span>
                </div>
                {article.view_count != null && (
                  <div className={ARTICLE_HEADER.metaItem}>
                    <Eye className={ARTICLE_HEADER.metaIcon} aria-hidden="true" />
                    <span>
                      <span className="sr-only">Article has </span>
                      {article.view_count} views
                    </span>
                  </div>
                )}
                <div itemProp="author" itemScope itemType="https://schema.org/Person">
                  <span>
                    By <span itemProp="name">{article.author || 'Dan Pearson'}</span>
                  </span>
                </div>
              </div>

              {article.tags && article.tags.length > 0 && (
                <div className={ARTICLE_HEADER.badges}>
                  {article.tags.map((tag, index) => (
                    <Badge key={index} variant="outline" className={ARTICLE_HEADER.tagBadge}>
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}
            </header>

            {/* Article Image - Optimized with lazy loading, WebP support, and responsive sizing */}
            {article.image_url && (
              <figure className="relative aspect-video rounded-lg overflow-hidden bg-muted">
                <OptimizedImage
                  src={article.image_url}
                  alt={article.title}
                  className="w-full h-full"
                  priority={true}
                  width={1200}
                  height={675}
                  sizes="(max-width: 768px) 100vw, (max-width: 1024px) 90vw, 896px"
                />
                {article.image_url && (
                  <figcaption className="sr-only">Featured image for {article.title}</figcaption>
                )}
              </figure>
            )}

            {/* Key Takeaways - AI Search Optimization */}
            {keyTakeaways.length > 0 && (
              <KeyTakeaways takeaways={keyTakeaways} articleTitle={article.title} />
            )}

            {/* Article Content */}
            <TableOfContents content={article.content ?? ''} />

            <div className="prose prose-invert max-w-none" itemProp="articleBody">
              {article.content ? (
                <>
                  <MarkdownRenderer content={article.content} />

                  {/* Affiliate Disclosure */}
                  {article.content.includes('amazon.com') && (
                    <aside
                      className="mt-8 p-4 bg-cyan-500/10 border border-cyan-500/30 rounded-lg"
                      role="note"
                      aria-label="Affiliate disclosure"
                    >
                      <div className="flex items-start gap-3">
                        <ExternalLink
                          className="w-5 h-5 text-cyan-400 mt-0.5 flex-shrink-0"
                          aria-hidden="true"
                        />
                        <div className="text-sm text-muted-foreground">
                          <strong className="text-cyan-400">Affiliate Disclosure:</strong> This
                          article contains Amazon affiliate links. As an Amazon Associate, I earn
                          from qualifying purchases at no extra cost to you.
                        </div>
                      </div>
                    </aside>
                  )}
                </>
              ) : (
                <div className="text-center py-12 text-muted-foreground">
                  <p>Article content is not available.</p>
                </div>
              )}
            </div>

            <LazySection reserveClassName="">
              <VerticalCaseStudies slug={article.slug} />
            </LazySection>
            {isCrmArticle(article.slug, article.category) && (
              <LazySection className="mt-12" reserveClassName="min-h-[440px] sm:min-h-[330px]">
                <AskDan key={article.slug} />
              </LazySection>
            )}

            <LazySection reserveClassName="mt-12 min-h-[220px] sm:min-h-[130px]">
              <ArticleCta slug={article.slug} category={article.category} />
            </LazySection>

            {/* Author Byline - E-E-A-T Signal */}
            <div className="mt-12 pt-8 border-t border-border">
              <AuthorByline authorName={article.author || 'Dan Pearson'} />
            </div>

            {/* Share Section - Accessible with proper ARIA labels */}
            <aside className="mt-12 pt-8 border-t border-border" aria-label="Share article">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <p id="share-heading" className="text-lg font-semibold text-foreground">
                  Share this article
                </p>
                <div
                  className="flex flex-wrap gap-3 justify-center"
                  role="group"
                  aria-labelledby="share-heading"
                >
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => handleShare('linkedin')}
                    className="mobile-button border-border hover:border-cyan-500"
                    aria-label={`Share "${article.title}" on LinkedIn`}
                  >
                    <Linkedin className="w-4 h-4 mr-2" aria-hidden="true" />
                    LinkedIn
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => handleShare('x')}
                    className="mobile-button border-border hover:border-cyan-500"
                    aria-label={`Share "${article.title}" on X`}
                  >
                    <Twitter className="w-4 h-4 mr-2" aria-hidden="true" />X
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => handleShare('copy')}
                    className="mobile-button border-border hover:border-cyan-500"
                    aria-label="Copy article link to clipboard"
                  >
                    <LinkIcon className="w-4 h-4 mr-2" aria-hidden="true" />
                    Copy Link
                  </Button>
                  {canNativeShare && (
                    <Button
                      variant="outline"
                      size="lg"
                      onClick={() => handleShare('native')}
                      className="mobile-button border-border hover:border-cyan-500"
                      aria-label="Share with another app"
                    >
                      <Share2 className="w-4 h-4 mr-2" aria-hidden="true" />
                      More
                    </Button>
                  )}
                </div>
              </div>
            </aside>
          </article>

          {/* Related Articles - Smart Tag-Based Matching for Internal Linking SEO */}
          <RelatedArticles
            currentArticleId={article.id}
            currentArticleSlug={article.slug}
            category={article.category}
            tags={article.tags || []}
            maxArticles={3}
          />

          {/* Article Footer */}
          <nav className="mt-16 pt-8 border-t border-border" aria-label="Article navigation">
            <div className="text-center">
              <Button size="lg" className="mobile-button" asChild>
                <Link to="/news">
                  <ArrowLeft className="w-4 h-4 mr-2" aria-hidden="true" />
                  Back to All Articles
                </Link>
              </Button>
            </div>
          </nav>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default Article;
