import { useQuery } from '@tanstack/react-query';
import { useParams, Navigate, Link } from 'react-router-dom';
import Navigation from '../components/Navigation';
import Footer from '../components/Footer';
import SEO from '../components/SEO';
import { ArticleCard } from '../components/ArticleCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Tag as TagIcon } from 'lucide-react';
import { publicDb } from '@/integrations/supabase/public-client';
import { Tables } from '@/integrations/supabase/types';
import { ArticleListSkeleton } from '@/components/skeletons';
import Breadcrumbs from '@/components/Breadcrumbs';
import { validateUrlParam } from '@/lib/security';
import { isListingIndexed } from '@/lib/indexing';
import {
  fetchSeededStaticSlugs,
  selectStaticArticles,
  sortArticleListing,
} from '@/lib/static-articles';

type Article = Tables<'articles'>;

// useParams hands back what the router matched; a link that was encoded twice
// (or typed with %20) still arrives escaped. Decode once, tolerating bad input.
const decodeParam = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const TagArchive = () => {
  const { tag: rawTag } = useParams<{ tag: string }>();
  // Tags are matched case-insensitively against their slug form (spaces become
  // hyphens), so the param can be normalised to that form for the query and
  // the canonical alike.
  const validTag = rawTag ? validateUrlParam(decodeParam(rawTag)) : null;
  const tag = validTag ? validTag.toLowerCase().replace(/\s+/g, '-') : null;

  const {
    data: articles,
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['articles', 'tag', tag],
    queryFn: async () => {
      if (!tag) throw new Error('No tag provided');

      // Fetch published articles with a reasonable limit and filter by tag
      const { data, error } = await publicDb
        .from('articles')
        .select(
          'id, slug, title, excerpt, category, tags, image_url, created_at, read_time, view_count, featured, author'
        )
        .eq('published', true)
        .order('featured', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200);

      if (error) throw error;

      // Filter articles that have this tag (case-insensitive)
      const tagLower = tag.toLowerCase();
      const hasTag = (article: { tags?: string[] | null }) =>
        article.tags?.some((t) => t.toLowerCase().replace(/\s+/g, '-') === tagLower) ?? false;

      const filtered = (data as Article[]).filter(hasTag);

      // Articles built into the site with no row yet carry tags too, and an
      // article page links straight here - without them the link from a
      // prerendered article lands on an empty archive (US-074/US-082).
      const builtIn = selectStaticArticles(hasTag, await fetchSeededStaticSlugs());

      return sortArticleListing([...filtered, ...builtIn]) as Article[];
    },
    enabled: !!tag,
  });

  // Get unique categories from articles with this tag
  const tagCategories = articles
    ? Array.from(new Set(articles.map((a) => a.category).filter(Boolean))).sort()
    : [];

  // Get related tags
  const relatedTags = articles
    ? Array.from(
        new Set(
          articles
            .flatMap((a) => a.tags || [])
            .filter((t) => t.toLowerCase().replace(/\s+/g, '-') !== tag?.toLowerCase())
        )
      )
        .sort()
        .slice(0, 8)
    : [];

  if (!tag) {
    return <Navigate to="/news" replace />;
  }

  // A failed load, an empty tag, or one holding only noindexed articles stays
  // out of the index.
  const noIndex = !isLoading && (!!error || !isListingIndexed(articles ?? []));

  // Format tag name for display
  const tagDisplay = tag
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

  // Generate SEO-friendly description
  const tagDescription = `Discover ${articles?.length || 'our collection of'} articles tagged with ${tagDisplay}. Expert insights, tutorials, and analysis.`;
  const tagKeywords = `${tagDisplay}, ${tag} articles, ${tagCategories.join(', ')}, ${relatedTags.slice(0, 5).join(', ')}`;

  const breadcrumbItems = [
    { label: 'Home', path: '/' },
    { label: 'News', path: '/news' },
    { label: tagDisplay, path: `/news/tag/${encodeURIComponent(tag)}` },
  ];

  const breadcrumbStructuredData = breadcrumbItems.map((item) => ({
    name: item.label,
    url: `https://danpearson.net${item.path === '/' ? '' : item.path}`,
  }));

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <SEO
        title={`${tagDisplay} - Dan Pearson`}
        description={tagDescription}
        keywords={tagKeywords}
        url={`https://danpearson.net/news/tag/${encodeURIComponent(tag)}`}
        type="website"
        noIndex={noIndex}
        structuredData={{
          type: 'breadcrumb',
          data: { items: breadcrumbStructuredData },
        }}
      />

      <Navigation />

      <main id="main-content" className="flex-1 pt-20 px-4 md:px-6 pb-16">
        <div className="container mx-auto max-w-7xl">
          {/* Breadcrumbs */}
          <Breadcrumbs items={breadcrumbItems} className="mb-6" />

          {/* Tag Header */}
          <div className="mb-12">
            <div className="flex items-center gap-3 mb-4">
              <TagIcon className="w-8 h-8 text-tech-cyan" aria-hidden="true" />
              <h1 className="text-4xl md:text-5xl font-bold text-foreground">{tagDisplay}</h1>
            </div>
            <p className="text-xl text-muted-foreground mb-6">{tagDescription}</p>

            {/* Categories */}
            {tagCategories.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-6">
                <span className="text-sm text-muted-foreground">Categories:</span>
                {tagCategories.map((category) => (
                  <Link key={category} to={`/news/category/${category}`}>
                    <Badge
                      variant="secondary"
                      className="hover:bg-tech-cyan/10 hover:border-tech-cyan transition-colors cursor-pointer"
                    >
                      {category
                        ?.split('-')
                        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                        .join(' ')}
                    </Badge>
                  </Link>
                ))}
              </div>
            )}

            {/* Related Tags */}
            {relatedTags.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-6">
                <span className="text-sm text-muted-foreground">Related tags:</span>
                {relatedTags.map((relatedTag) => (
                  <Link
                    key={relatedTag}
                    to={`/news/tag/${relatedTag.toLowerCase().replace(/\s+/g, '-')}`}
                  >
                    <Badge
                      variant="outline"
                      className="hover:bg-tech-cyan/10 hover:border-tech-cyan transition-colors cursor-pointer"
                    >
                      {relatedTag}
                    </Badge>
                  </Link>
                ))}
              </div>
            )}

            {/* Back to News Button */}
            <Button variant="outline" className="gap-2" asChild>
              <Link to="/news">
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Back to All Articles
              </Link>
            </Button>
          </div>

          {/* Loading State */}
          {isLoading && <ArticleListSkeleton count={6} />}

          {/* Error State */}
          {error && (
            <div className="text-center py-12" role="alert">
              <p className="text-destructive mb-4">Failed to load articles</p>
              <Button onClick={() => refetch()} disabled={isFetching}>
                {isFetching ? 'Retrying' : 'Try Again'}
              </Button>
            </div>
          )}

          {/* No Articles Found */}
          {!isLoading && !error && articles?.length === 0 && (
            <div className="text-center py-12">
              <TagIcon
                className="w-16 h-16 text-muted-foreground mx-auto mb-4"
                aria-hidden="true"
              />
              <h2 className="text-2xl font-semibold mb-2">No articles found</h2>
              <p className="text-muted-foreground mb-6">
                There are no published articles with this tag yet.
              </p>
              <Button asChild>
                <Link to="/news">Browse All Articles</Link>
              </Button>
            </div>
          )}

          {/* Articles Grid */}
          {!isLoading && !error && articles && articles.length > 0 && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {articles.map((article) => (
                  <ArticleCard key={article.id} article={article} />
                ))}
              </div>

              {/* Article Count */}
              <div className="mt-12 text-center text-muted-foreground">
                Showing {articles.length} {articles.length === 1 ? 'article' : 'articles'} tagged
                with {tagDisplay}
              </div>
            </>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default TagArchive;
