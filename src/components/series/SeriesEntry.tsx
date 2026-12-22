import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Calendar, Clock, Download } from 'lucide-react';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import StructuredData from '@/components/SEO/StructuredData';
import Breadcrumbs from '@/components/Breadcrumbs';
import MarkdownRenderer from '@/components/MarkdownRenderer';
import { ReadingProgress } from '@/components/ReadingProgress';
import ArticleCta from '@/components/article/ArticleCta';
import AuthorByline from '@/components/article/AuthorByline';
import TableOfContents from '@/components/article/TableOfContents';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SERIES_ENTRIES } from '@/content/series-index.generated';
import { useArticleFunnelView } from '@/hooks/useArticleView';
import { recordFunnelEvent } from '@/lib/funnel-events';
import { ARTICLE_HEADER, ARTICLE_LAYOUT } from '@/lib/prerender-classes';
import { readPrerenderData, seriesPrerenderKey } from '@/lib/prerenderData';
import { getCanonicalUrl } from '@/lib/seo';
import {
  SERIES,
  SERIES_FACTS,
  formatBytes,
  seriesEntryPath,
  type SeriesConfig,
  type SeriesId,
} from '@/lib/series';
import NotFound from '@/pages/NotFound';

/** Loaded on its own, so the bodies stay out of every other page. */
async function loadBody(key: string): Promise<string> {
  const { SERIES_BODIES } = await import('@/content/series-bodies.generated');
  const body = SERIES_BODIES[key];
  if (body === undefined) throw new Error(`No body for ${key}`);
  return body;
}

const formatDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

/** One entry of a series. An unpublished or unknown slug is a 404. */
const SeriesEntry = ({ series }: { series: SeriesId }) => {
  const { slug = '' } = useParams<{ slug: string }>();
  const config: SeriesConfig = SERIES[series];
  const entry = SERIES_ENTRIES.find((item) => item.series === series && item.slug === slug);
  const prerendered = readPrerenderData<string>(seriesPrerenderKey(series, slug));

  const {
    data: body,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['series', series, slug],
    queryFn: () => loadBody(`${series}/${slug}`),
    enabled: Boolean(entry),
    // It changes only with a deploy.
    staleTime: Infinity,
    initialData: prerendered?.data,
  });

  useArticleFunnelView(slug, Boolean(entry));

  if (!entry) return <NotFound />;

  const url = getCanonicalUrl(seriesEntryPath(series, slug));
  const { download } = entry;

  return (
    <div className={ARTICLE_LAYOUT.root}>
      <ReadingProgress />
      <SEO
        title={`${entry.seo_title} | Dan Pearson`}
        description={entry.seo_description}
        keywords={entry.seo_keywords.join(', ')}
        url={url}
        type="article"
        publishedTime={`${entry.published_at}T12:00:00Z`}
        modifiedTime={`${entry.updated_at}T12:00:00Z`}
        section={config.section}
        tags={entry.tags}
      />
      <StructuredData
        type="article"
        data={{
          headline: entry.title,
          description: entry.seo_description,
          image: 'https://danpearson.net/og-default.png',
          datePublished: entry.published_at,
          dateModified: entry.updated_at,
          mainEntityOfPage: { '@type': 'WebPage', '@id': url },
          keywords: entry.seo_keywords.join(', '),
          articleSection: config.section,
        }}
      />
      <Navigation />
      <main id="main-content" className={ARTICLE_LAYOUT.main}>
        <div className={ARTICLE_LAYOUT.container}>
          <Breadcrumbs
            items={[
              { label: config.name, path: config.path },
              { label: entry.title, path: seriesEntryPath(series, slug) },
            ]}
            className={ARTICLE_LAYOUT.breadcrumbsWrap}
          />
          <article className={ARTICLE_LAYOUT.article}>
            <header className={ARTICLE_HEADER.header}>
              <div className={ARTICLE_HEADER.badges}>
                <Badge className={ARTICLE_HEADER.categoryBadge}>{config.section}</Badge>
              </div>
              <h1 className={ARTICLE_HEADER.title}>{entry.title}</h1>
              <p className={ARTICLE_HEADER.lead}>{entry.excerpt}</p>
              <div className={ARTICLE_HEADER.meta}>
                <div className={ARTICLE_HEADER.metaItem}>
                  <Calendar className={ARTICLE_HEADER.metaIcon} aria-hidden="true" />
                  <time dateTime={entry.published_at}>
                    <span className="sr-only">Published on </span>
                    {formatDate(entry.published_at)}
                  </time>
                </div>
                <div className={ARTICLE_HEADER.metaItem}>
                  <Clock className={ARTICLE_HEADER.metaIcon} aria-hidden="true" />
                  <span>
                    <span className="sr-only">Reading time: </span>
                    {entry.read_time}
                  </span>
                </div>
                <span>By {entry.author}</span>
              </div>
            </header>

            <dl className={SERIES_FACTS.list}>
              {entry.facts.map(({ label, value }) => (
                <div key={label} className={SERIES_FACTS.row}>
                  <dt className={SERIES_FACTS.label}>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>

            {download && (
              <Button asChild variant="outline" className="mobile-button">
                <a
                  href={`${config.path}/exports/${download.name}`}
                  download={download.name}
                  onClick={() => recordFunnelEvent('export_downloaded', { slug })}
                >
                  <Download className="w-4 h-4 mr-2" aria-hidden="true" />
                  Download the workflow ({formatBytes(download.bytes)} JSON)
                </a>
              </Button>
            )}

            {body !== undefined && (
              <>
                <TableOfContents content={body} />
                <div className={ARTICLE_LAYOUT.body}>
                  <MarkdownRenderer content={body} />
                </div>
              </>
            )}
            {body === undefined && !isError && <p role="status">Loading the text.</p>}
            {body === undefined && isError && (
              <div role="alert">
                <p className="mb-4">The text didn't load. It is still on the server.</p>
                <Button onClick={() => refetch()}>Try again</Button>
              </div>
            )}

            <ArticleCta slug={slug} category={config.section} />
            <AuthorByline authorName={entry.author} />
            <p className="pb-12">
              <Link to={config.path} className="text-primary hover:underline">
                {config.back}
              </Link>
            </p>
          </article>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default SeriesEntry;
