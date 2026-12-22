import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import ArticleCta from '@/components/article/ArticleCta';
import { PUBLISHED_EDITIONS } from '@/lib/benchmark-editions';
import {
  BENCHMARK_CTA,
  benchmarkDataPath,
  benchmarkDataset,
  benchmarkMeta,
  benchmarkView,
  longDate,
  methodology,
  scoreDetail,
  scoreText,
  TERMS_FINDINGS,
  type BenchmarkTool,
  type CheckView,
  type Edition,
} from '@/lib/crm-benchmark';
import { CRM_CAPTURE_PATH } from '@/lib/crm-paths';
import NotFound from './NotFound';

const LINK = 'text-primary underline underline-offset-4';
const H2 = 'text-2xl font-semibold text-foreground';
const TEXT = 'max-w-[68ch] text-base leading-relaxed text-muted-foreground';

interface CrmCaptureBenchmarkProps {
  /** Newest first. */
  editions?: readonly Edition[];
}

/** The capture benchmark of AI CRM tools. A 404 until an edition is published. */
const CrmCaptureBenchmark = ({ editions = PUBLISHED_EDITIONS }: CrmCaptureBenchmarkProps) => {
  if (!editions.length) return <NotFound />;

  const [edition, ...earlier] = editions;
  const view = benchmarkView(edition);
  const meta = benchmarkMeta(view);

  return (
    <div className="min-h-screen flex flex-col">
      <SEO
        title={meta.title}
        description={meta.description}
        url={`https://danpearson.net${CRM_CAPTURE_PATH}`}
        structuredData={{
          type: 'dataset',
          data: {
            ...benchmarkDataset(view),
            creator: {
              '@type': 'Person',
              name: 'Dan Pearson',
              url: 'https://danpearson.net/about',
            },
          },
        }}
      />
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section max-w-5xl mx-auto space-y-14">
          <header className="max-w-[68ch] space-y-4">
            <h1 className="mobile-heading-lg text-foreground">{meta.heading}</h1>
            <p className="text-lg leading-relaxed text-muted-foreground">{meta.intro}</p>
            <p className="text-base text-muted-foreground">
              Edition of <time dateTime={edition.edition}>{longDate(edition.edition)}</time>. Tested
              by {edition.tester}.
            </p>
            {edition.findings.map((finding) => (
              <p key={finding} className="text-lg leading-relaxed text-foreground">
                {finding}
              </p>
            ))}
          </header>

          <section aria-labelledby="results" className="space-y-5">
            <h2 id="results" className={H2}>
              Results
            </h2>
            <ResultsTable checks={view.checks} tools={edition.tools} />
          </section>

          <section aria-labelledby="checks" className="space-y-4">
            <h2 id="checks" className={H2}>
              How each check was tested
            </h2>
            <div className="divide-y divide-border border-y border-border">
              {view.checks.map((check) => (
                <CheckNotes key={check.id} check={check} tools={edition.tools} />
              ))}
            </div>
          </section>

          <section aria-labelledby="method" className="space-y-6">
            <h2 id="method" className={H2}>
              Method
            </h2>
            {methodology(view).map(({ heading, text }) => (
              <div key={heading} className="space-y-1">
                <h3 className="text-lg font-semibold text-foreground">{heading}</h3>
                <p className={TEXT}>{text}</p>
              </div>
            ))}
          </section>

          <section aria-labelledby="tools" className="space-y-6">
            <h2 id="tools" className={H2}>
              The tools
            </h2>
            {edition.tools.map((tool) => (
              <ToolNotes key={tool.id} tool={tool} />
            ))}
          </section>

          <section aria-labelledby="data" className="space-y-3">
            <h2 id="data" className={H2}>
              The data
            </h2>
            <p>
              <a href={benchmarkDataPath(edition.edition)} className={LINK}>
                Every observation, the calls and emails, and the scores (JSON)
              </a>
            </p>
            {earlier.map((old) => (
              <p key={old.edition}>
                <a href={benchmarkDataPath(old.edition)} className={LINK}>
                  Edition of {longDate(old.edition)} (JSON)
                </a>
              </p>
            ))}
          </section>

          <ArticleCta slug={BENCHMARK_CTA.id} category={BENCHMARK_CTA.category} />
        </div>
      </main>
      <Footer />
    </div>
  );
};

interface ResultsProps {
  checks: CheckView[];
  tools: BenchmarkTool[];
}

const ResultsTable = ({ checks, tools }: ResultsProps) => (
  // Focusable so a keyboard can scroll it on a narrow screen.
  <div
    role="region"
    aria-labelledby="results"
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    tabIndex={0}
    className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >
    <table className="w-full min-w-[40rem] border-collapse text-left text-base">
      <caption className="pb-3 text-left text-base text-muted-foreground">
        Things captured correctly, out of those that should have been
      </caption>
      <thead>
        <tr className="border-b border-border align-bottom">
          <th scope="col" className="py-3 pr-4 font-semibold text-foreground">
            Check
          </th>
          {tools.map((tool) => (
            <th key={tool.id} scope="col" className="py-3 pr-4 font-semibold text-foreground">
              {tool.name}
              <span className="block text-sm font-normal text-muted-foreground">{tool.tier}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {checks.map((check) => (
          <tr key={check.id} className="border-b border-border align-top">
            <th scope="row" className="py-3 pr-4 font-medium text-foreground">
              {check.name}
            </th>
            {check.cells.map(({ toolId, score }) => (
              <td key={toolId} className="py-3 pr-4 text-muted-foreground">
                {score ? (
                  <>
                    <span className="font-semibold tabular-nums text-foreground">
                      {scoreText(score)}
                    </span>
                    <span className="block text-sm tabular-nums">{scoreDetail(score)}</span>
                  </>
                ) : (
                  'not tested'
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const CheckNotes = ({ check, tools }: { check: CheckView; tools: BenchmarkTool[] }) => {
  // The six checks this kit can't test have the same reason for every tool.
  const [first] = check.cells;
  const same = check.cells.every((cell) => !cell.score && cell.note === first.note);
  return (
    <div className="space-y-2 py-5">
      <h3 className="text-lg font-semibold text-foreground">{check.name}</h3>
      {same ? (
        <p className={TEXT}>Not tested. {first.note}</p>
      ) : (
        <dl className="space-y-2">
          {check.cells.map((cell, index) => (
            <div key={cell.toolId} className={TEXT}>
              <dt className="font-medium text-foreground">
                {tools[index].name}:{' '}
                {cell.testedOn ? `tested ${longDate(cell.testedOn)}` : 'not tested'}
              </dt>
              <dd>{cell.note}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
};

const ToolNotes = ({ tool }: { tool: BenchmarkTool }) => (
  <div className="space-y-2">
    <h3 className="text-lg font-semibold text-foreground">
      {tool.name}, {tool.tier}
    </h3>
    <p className={TEXT}>{tool.setup}</p>
    <p className={TEXT}>
      {tool.price}{' '}
      <a href={tool.pricingUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
        {tool.name} pricing
      </a>
      {tool.pricingReadOn && `, read on ${longDate(tool.pricingReadOn)}`}.
    </p>
    <p className={TEXT}>
      {tool.terms.finding && `${TERMS_FINDINGS[tool.terms.finding]}.`}{' '}
      {tool.terms.urls.map((url, index) => (
        <span key={url}>
          <a href={url} target="_blank" rel="noopener noreferrer" className={LINK}>
            {tool.name} terms{index > 0 && ` (${index + 1})`}
          </a>
          {', '}
        </span>
      ))}
      {tool.terms.readOn && `read on ${longDate(tool.terms.readOn)}.`}
    </p>
  </div>
);

export default CrmCaptureBenchmark;
