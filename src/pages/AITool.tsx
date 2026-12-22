import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import ToolLink from '@/components/ai-tools/ToolLink';
import { useAnalytics } from '@/components/Analytics';
import { Button } from '@/components/ui/button';
import { publicDb } from '@/integrations/supabase/public-client';
import {
  AI_TOOLS_PATH,
  benchmarkEntry,
  hasToolPage,
  isToolIndexed,
  longDate,
  publicTool,
  RELEVANCE_TEXT,
  reviewedChecks,
  reviewSummary,
  toolFacts,
  toolMeta,
  toolPrerenderKey,
  type AIToolRow,
  type ToolView,
} from '@/lib/ai-tools';
import { bookAuditPath, SCORECARD_PATH } from '@/lib/crm-paths';
import { readPrerenderData } from '@/lib/prerenderData';
import { validateSlug } from '@/lib/security';
import NotFound from './NotFound';

/** One sorted tool. A draft, an unsorted tool or an unknown slug is a 404. */
const AITool = () => {
  const { trackCTA } = useAnalytics();
  const { slug: param = '' } = useParams<{ slug: string }>();
  const slug = validateSlug(param);
  const prerendered = slug ? readPrerenderData<ToolView>(toolPrerenderKey(slug)) : undefined;

  const {
    data: tool,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['ai-tool', slug],
    queryFn: async () => {
      const { data, error: readError } = await publicDb
        .from('ai_tools')
        .select('*')
        .eq('slug', slug as string)
        .eq('status', 'Active')
        .maybeSingle();
      // 42703: the slug column isn't there yet, so no tool has a page.
      if (readError?.code === '42703') return null;
      if (readError) throw readError;
      const view = data ? publicTool(data as AIToolRow) : null;
      return view && hasToolPage(view) ? view : null;
    },
    enabled: slug !== null,
    staleTime: 10 * 60 * 1000,
    initialData: prerendered?.data,
    initialDataUpdatedAt: prerendered?.updatedAt,
  });

  if (!slug || (!isLoading && !error && !tool)) return <NotFound />;

  const meta = tool ? toolMeta(tool) : null;
  const benchmark = benchmarkEntry(slug);

  return (
    <div className="min-h-screen flex flex-col">
      {tool && meta ? (
        <SEO
          title={meta.title}
          description={meta.description}
          url={meta.url}
          noIndex={!isToolIndexed(tool)}
          structuredData={{
            type: 'breadcrumb',
            data: {
              items: [
                { name: 'Home', url: 'https://danpearson.net' },
                { name: 'CRM tools', url: `https://danpearson.net${AI_TOOLS_PATH}` },
                { name: tool.title, url: meta.url },
              ],
            },
          }}
        />
      ) : (
        <SEO title="CRM tool | Dan Pearson" description="A CRM tool." noIndex={true} />
      )}
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section max-w-3xl mx-auto">
          {tool ? (
            <article className="space-y-12">
              <header className="max-w-[68ch] space-y-4">
                <Link
                  to={AI_TOOLS_PATH}
                  className="inline-flex min-h-[44px] items-center text-primary underline underline-offset-4"
                >
                  All tools
                </Link>
                <h1 className="mobile-heading-lg text-foreground">{tool.title}</h1>
                <p className="text-lg leading-relaxed text-muted-foreground">{tool.description}</p>
              </header>

              <section className="max-w-[68ch] space-y-4">
                <h2 className="text-2xl font-semibold text-foreground">
                  {reviewSummary(tool.review)}
                </h2>
                {tool.review ? (
                  <>
                    <p className="text-base leading-relaxed text-muted-foreground">
                      Reviewed {longDate(tool.review.on)}. How: {tool.review.note}
                    </p>
                    {tool.review.checks.length > 0 && (
                      <dl className="divide-y divide-border border-y border-border">
                        {reviewedChecks(tool.review).map((check) => (
                          <div key={check.id} className="py-4">
                            <dt className="font-semibold text-foreground">
                              {check.group}: {check.name}
                            </dt>
                            <dd className="text-base text-muted-foreground">{check.question}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </>
                ) : (
                  <p className="text-base leading-relaxed text-muted-foreground">
                    I haven't checked this tool against the{' '}
                    <Link
                      to="/ai-crm-automation"
                      className="text-primary underline underline-offset-4"
                    >
                      twelve audit checks
                    </Link>
                    , so there is no verdict here, good or bad.
                  </p>
                )}
                {benchmark && (
                  <p>
                    <Link to={benchmark.href} className="text-primary underline underline-offset-4">
                      {benchmark.label}
                    </Link>
                  </p>
                )}
              </section>

              <section className="space-y-4">
                <h2 className="text-2xl font-semibold text-foreground">Facts</h2>
                <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                  {toolFacts(tool).map(({ term, value }) => (
                    <div key={term}>
                      <dt className="text-sm text-muted-foreground">{term}</dt>
                      <dd className="text-base text-foreground">{value}</dd>
                    </div>
                  ))}
                </dl>
                {tool.relevance && (
                  <p className="max-w-[68ch] text-sm text-muted-foreground">
                    {RELEVANCE_TEXT[tool.relevance].label}: {RELEVANCE_TEXT[tool.relevance].rule}
                  </p>
                )}
                <p className="max-w-[68ch] text-sm text-muted-foreground">
                  {tool.source ? (
                    <>
                      The description and the CRM list come from{' '}
                      <a
                        href={tool.source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline underline-offset-4"
                      >
                        the vendor's own page
                        <span className="sr-only"> (opens in new tab)</span>
                      </a>
                      , read {longDate(tool.source.checkedOn)}.
                    </>
                  ) : (
                    'No source is recorded for the description and the CRM list.'
                  )}
                </p>
                {tool.link && (
                  <p>
                    <ToolLink tool={tool}>Visit {tool.title}</ToolLink>
                  </p>
                )}
                {tool.referral && (
                  <p className="max-w-[68ch] text-sm text-muted-foreground">
                    If you sign up through it, the vendor may give me a credit or a commission.
                  </p>
                )}
              </section>

              <footer className="flex flex-wrap gap-3">
                <Button size="lg" asChild className="text-base">
                  <Link
                    to={SCORECARD_PATH}
                    onClick={() => trackCTA('Score your CRM', 'AI Tools', SCORECARD_PATH)}
                  >
                    Score your CRM
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild className="text-base">
                  <Link
                    to={bookAuditPath(`ai-tools-${slug}`)}
                    onClick={() => trackCTA('Book an audit', 'AI Tools', '/book-audit')}
                  >
                    Book an audit
                  </Link>
                </Button>
              </footer>
            </article>
          ) : isLoading ? (
            <p role="status" className="flex items-center gap-3 text-muted-foreground">
              <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden="true" />
              Loading the tool...
            </p>
          ) : (
            <div role="alert" className="max-w-[68ch] space-y-5">
              <h1 className="mobile-heading-lg text-foreground">The tool didn't load</h1>
              <p className="text-base text-muted-foreground">Something failed on my end.</p>
              <Button onClick={() => refetch()}>Try again</Button>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default AITool;
