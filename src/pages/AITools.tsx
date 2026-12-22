import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import StructuredData from '@/components/SEO/StructuredData';
import ToolLink from '@/components/ai-tools/ToolLink';
import { useAnalytics } from '@/components/Analytics';
import { Button } from '@/components/ui/button';
import { publicDb } from '@/integrations/supabase/public-client';
import {
  AI_TOOLS_PATH,
  AI_TOOLS_PRERENDER_KEY,
  crmFilters,
  crmNames,
  filterByCrm,
  hasToolPage,
  publicTool,
  RELEVANCE_TEXT,
  reviewSummary,
  shownTools,
  toolList,
  toolListCopy,
  toolListItems,
  toolPath,
  type AIToolRow,
  type ToolView,
} from '@/lib/ai-tools';
import { bookAuditPath, SCORECARD_PATH } from '@/lib/crm-paths';
import { readPrerenderData } from '@/lib/prerenderData';

/** A tool in the CRM directory. */
const DirectoryRow = ({ tool }: { tool: ToolView }) => (
  <li className="grid gap-x-10 gap-y-2 py-6 md:grid-cols-[1fr_16rem]">
    <div className="max-w-[68ch]">
      <h3 className="text-lg font-semibold text-foreground">
        {hasToolPage(tool) ? (
          <Link
            to={toolPath(tool.slug)}
            className="inline-flex min-h-[44px] items-center text-primary underline underline-offset-4"
          >
            {tool.title}
          </Link>
        ) : (
          <ToolLink tool={tool}>{tool.title}</ToolLink>
        )}
      </h3>
      <p className="text-base leading-relaxed text-muted-foreground">{tool.description}</p>
    </div>
    <dl className="space-y-1 text-sm text-muted-foreground md:pt-3">
      <div>
        <dt className="sr-only">Review</dt>
        <dd className="font-semibold text-foreground">{reviewSummary(tool.review)}</dd>
      </div>
      <div>
        <dt className="inline">Connects to </dt>
        <dd className="inline">{crmNames(tool) ?? 'a CRM I have not recorded'}</dd>
      </div>
      <div>
        <dt className="sr-only">Type</dt>
        <dd>
          {tool.category}, {tool.relevance && RELEVANCE_TEXT[tool.relevance].label.toLowerCase()}
        </dd>
      </div>
    </dl>
  </li>
);

/**
 * Tools nobody has sorted. Name, category and link only: their descriptions
 * are vendor claims from before the directory, with nothing behind them.
 */
const UnsortedTools = ({ tools }: { tools: ToolView[] }) => (
  <ul className="grid gap-x-10 border-t border-border sm:grid-cols-2">
    {tools.map((tool) => (
      <li
        key={tool.id}
        className="flex flex-wrap items-center justify-between gap-x-4 border-b border-border py-1"
      >
        <span>
          <ToolLink tool={tool}>{tool.title}</ToolLink>
        </span>
        <span className="text-sm text-muted-foreground">{tool.category}</span>
      </li>
    ))}
  </ul>
);

const AITools = () => {
  const { trackCTA } = useAnalytics();
  const [params, setParams] = useSearchParams();
  const prerendered = readPrerenderData<ToolView[]>(AI_TOOLS_PRERENDER_KEY);

  const {
    data: tools,
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['ai_tools'],
    queryFn: async () => {
      // `*` because a build can go live before the directory columns exist.
      const { data, error } = await publicDb.from('ai_tools').select('*').eq('status', 'Active');
      if (error) throw error;
      return ((data ?? []) as AIToolRow[]).map(publicTool);
    },
    initialData: prerendered?.data,
    initialDataUpdatedAt: prerendered?.updatedAt,
  });

  const list = useMemo(() => toolList(tools ?? []), [tools]);
  const filters = crmFilters(list.directory);
  const crm = filters.find(({ value }) => value === params.get('crm')) ?? null;
  const shown = filterByCrm(list.directory, crm?.value ?? null);
  const copy = toolListCopy(list);
  const reviewed = list.directory.filter(({ review }) => review).length;
  const hasReferral = shownTools(list)
    .concat(list.unsorted)
    .some(({ referral }) => referral);

  const itemList = useMemo(
    () => ({
      name: crm ? `${copy.listName} for ${crm.label}` : copy.listName,
      description: copy.description,
      itemListOrder: 'https://schema.org/ItemListUnordered',
      items: toolListItems(shownTools(list, crm?.value ?? null)),
    }),
    [copy, crm, list]
  );

  const pick = (value: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set('crm', value);
        else next.delete('crm');
        return next;
      },
      { replace: true, preventScrollReset: true }
    );

  return (
    <div className="min-h-screen flex flex-col">
      {tools ? (
        <>
          <SEO
            title={copy.title}
            description={copy.description}
            keywords="CRM tools, HubSpot add-ons, Salesforce add-ons, Pipedrive integrations, sales stack"
            url={`https://danpearson.net${AI_TOOLS_PATH}`}
            noIndex={shownTools(list).length === 0}
          />
          <StructuredData type="itemlist" data={itemList} replacePrerendered />
        </>
      ) : (
        <SEO
          title="Tools | Dan Pearson"
          description="A list of software tools, with what has been reviewed."
          url={`https://danpearson.net${AI_TOOLS_PATH}`}
        />
      )}
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section max-w-5xl mx-auto space-y-14">
          {tools ? (
            <>
              <header className="max-w-[68ch] space-y-4">
                <h1 className="mobile-heading-lg text-foreground">{copy.heading}</h1>
                <p className="text-lg leading-relaxed text-muted-foreground">{copy.intro}</p>
              </header>

              {list.isDirectory ? (
                <section aria-labelledby="directory" className="space-y-5">
                  <div className="space-y-2">
                    <h2 id="directory" className="text-2xl font-semibold text-foreground">
                      {crm ? `Tools for ${crm.label}` : 'All tools'}
                    </h2>
                    <p role="status" className="text-base text-muted-foreground">
                      {shown.length} {shown.length === 1 ? 'tool' : 'tools'}, in alphabetical order.{' '}
                      {reviewed} of {list.directory.length} in the directory reviewed so far.
                    </p>
                  </div>
                  {filters.length > 0 && (
                    <div role="group" aria-label="Filter by CRM" className="flex flex-wrap gap-2">
                      {[{ value: null, label: 'All CRMs' }, ...filters].map(({ value, label }) => (
                        <Button
                          key={label}
                          variant={(crm?.value ?? null) === value ? 'default' : 'outline'}
                          aria-pressed={(crm?.value ?? null) === value}
                          onClick={() => pick(value)}
                          className="min-h-[44px]"
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  )}
                  <ul className="divide-y divide-border border-y border-border">
                    {shown.map((tool) => (
                      <DirectoryRow key={tool.id} tool={tool} />
                    ))}
                  </ul>
                  <dl className="max-w-[68ch] space-y-2 text-sm text-muted-foreground">
                    {(['core', 'adjacent'] as const).map((relevance) => (
                      <div key={relevance}>
                        <dt className="inline font-semibold">
                          {RELEVANCE_TEXT[relevance].label}:{' '}
                        </dt>
                        <dd className="inline">{RELEVANCE_TEXT[relevance].rule}</dd>
                      </div>
                    ))}
                    <div>
                      <dt className="inline font-semibold">Reviewed: </dt>
                      <dd className="inline">
                        I checked which of the twelve audit checks the tool addresses. Its page says
                        how, and where the description comes from.
                      </dd>
                    </div>
                  </dl>
                </section>
              ) : list.unsorted.length > 0 ? (
                <UnsortedTools tools={list.unsorted} />
              ) : (
                <p className="text-base text-muted-foreground">No tools are listed right now.</p>
              )}

              {list.isDirectory && list.unsorted.length > 0 && (
                <details className="space-y-4">
                  <summary className="min-h-[44px] cursor-pointer py-2 text-base font-semibold text-foreground">
                    Older list of general AI tools ({list.unsorted.length})
                  </summary>
                  <p className="max-w-[68ch] text-base text-muted-foreground">
                    Listed before this page was about CRM tools, and not reviewed.
                  </p>
                  <UnsortedTools tools={list.unsorted} />
                </details>
              )}

              {hasReferral && (
                <p className="max-w-[68ch] text-sm text-muted-foreground">
                  If you sign up through a referral link, the vendor may give me a credit or a
                  commission.
                </p>
              )}

              <section className="max-w-[68ch] space-y-4">
                <h2 className="text-2xl font-semibold text-foreground">
                  Which gap would a tool fill?
                </h2>
                <p className="text-base leading-relaxed text-muted-foreground">
                  Score your CRM on the same twelve checks first. It takes twelve questions, it's
                  free, and it shows which checks a new tool would have to fix.
                </p>
                <div className="flex flex-wrap gap-3">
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
                      to={bookAuditPath('ai-tools')}
                      onClick={() => trackCTA('Book an audit', 'AI Tools', '/book-audit')}
                    >
                      Book an audit
                    </Link>
                  </Button>
                </div>
                <p className="text-base text-muted-foreground">
                  Is a tool missing, or a fact here wrong?{' '}
                  <Link to="/connect" className="text-primary underline underline-offset-4">
                    Tell me
                  </Link>
                  .
                </p>
              </section>
            </>
          ) : isLoading ? (
            <p role="status" className="flex items-center gap-3 text-muted-foreground">
              <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden="true" />
              Loading the tools...
            </p>
          ) : (
            <div role="alert" className="max-w-[68ch] space-y-5">
              <h1 className="mobile-heading-lg text-foreground">The tool list didn't load</h1>
              <p className="text-base text-muted-foreground">Something failed on my end.</p>
              <Button onClick={() => refetch()} disabled={isFetching}>
                Try again
              </Button>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default AITools;
