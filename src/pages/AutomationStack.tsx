import { Link } from 'react-router-dom';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import {
  AUTOMATION_STACK,
  AUTOMATION_STACK_META,
  AUTOMATION_STACK_PATH,
  AUTOMATION_STACK_PUBLISHED,
  automationStackArticle,
  STACK_STATUS,
  stackGaps,
} from '@/lib/automation-stack';
import { bookAuditPath } from '@/lib/crm-paths';
import NotFound from './NotFound';

interface AutomationStackProps {
  published?: boolean;
}

const StackPage = ({ published }: Required<AutomationStackProps>) => (
  <div className="min-h-screen flex flex-col">
    <SEO
      title={AUTOMATION_STACK_META.title}
      description={AUTOMATION_STACK_META.description}
      url={`https://danpearson.net${AUTOMATION_STACK_PATH}`}
      type="article"
      publishedTime={AUTOMATION_STACK_META.written}
      noIndex={!published}
      structuredData={{ type: 'article', data: automationStackArticle() }}
    />
    <Navigation />
    <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
      <article className="mobile-section max-w-3xl mx-auto space-y-12">
        <header className="max-w-[68ch] space-y-4">
          {!published && (
            <p role="note" className="rounded-xl border border-border bg-card p-4 text-foreground">
              Draft. Not listed or indexed, and not yet checked by Dan.
            </p>
          )}
          <h1 className="mobile-heading-lg text-foreground">{AUTOMATION_STACK_META.heading}</h1>
          <p className="text-lg leading-relaxed text-muted-foreground">
            {AUTOMATION_STACK_META.intro}
          </p>
        </header>

        <div className="divide-y divide-border border-y border-border">
          {AUTOMATION_STACK.map((entry) => {
            const gaps = stackGaps(entry);
            return (
              <section key={entry.id} aria-labelledby={entry.id} className="space-y-5 py-10">
                <div className="max-w-[68ch] space-y-2">
                  <h2 id={entry.id} className="text-2xl font-semibold text-foreground">
                    {entry.name}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    <strong className="text-foreground">{STACK_STATUS[entry.status]}.</strong>{' '}
                    {entry.statusNote}
                  </p>
                </div>
                <p className="max-w-[68ch] text-base leading-relaxed text-foreground">
                  {entry.does}
                </p>
                <dl className="max-w-[68ch] space-y-4">
                  {entry.replaced && <Detail term="What it replaced">{entry.replaced}</Detail>}
                  {entry.broke && <Detail term="What broke">{entry.broke}</Detail>}
                  {!published && gaps.length > 0 && (
                    <Detail term="Dan to add">{gaps.join(' and ')}</Detail>
                  )}
                </dl>
              </section>
            );
          })}
        </div>

        <footer className="max-w-[68ch] space-y-5">
          <p className="text-base text-muted-foreground">
            The same questions apply to a CRM: what runs, who would notice if it stopped, and what
            record it leaves. The{' '}
            <Link to="/ai-crm-automation" className="text-primary underline underline-offset-4">
              twelve-point audit
            </Link>{' '}
            asks them.
          </p>
          <Button size="lg" asChild className="text-base">
            <Link to={bookAuditPath('automation-stack')}>Book an audit</Link>
          </Button>
        </footer>
      </article>
    </main>
    <Footer />
  </div>
);

const Detail = ({ term, children }: { term: string; children: string }) => (
  <div>
    <dt className="font-semibold text-foreground">{term}</dt>
    <dd className="mt-1 text-base leading-relaxed text-muted-foreground">{children}</dd>
  </div>
);

/**
 * The automation behind Pearson Media. Until it is `published` this is a 404,
 * except on the development server, which shows the draft for Dan to read.
 */
const AutomationStack = ({ published = AUTOMATION_STACK_PUBLISHED }: AutomationStackProps) =>
  published || import.meta.env.DEV ? <StackPage published={published} /> : <NotFound />;

export default AutomationStack;
