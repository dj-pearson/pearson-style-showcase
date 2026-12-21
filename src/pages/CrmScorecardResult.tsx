import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import ScoringRules from '@/components/scorecard/ScoringRules';
import { AuditPrompt, ScorecardSummary } from '@/components/scorecard/ScorecardSummary';
import { SCORECARD_PATH } from '@/lib/crm-automation';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import { parseAnswers, RUNGS, scoreAnswers, scorecardResultPath } from '@/lib/scorecard';

interface SavedResult {
  answers: unknown;
  created_at: string;
}

/** A shared scorecard result. Holding the link is the only way to reach one. */
const CrmScorecardResult = () => {
  const { id = '' } = useParams<{ id: string }>();
  const { data, isLoading, error } = useQuery({
    queryKey: ['crm-scorecard', id],
    queryFn: async () => {
      const { data: saved, error: readError } = await invokeEdgeFunction<SavedResult>(
        'crm-scorecard',
        { body: { action: 'read', id } }
      );
      // The function's wording for an id it does not have; see handler.ts.
      if (readError?.message === 'No such result') return null;
      if (readError) throw readError;
      const answers = parseAnswers(saved?.answers);
      return answers && saved ? { answers, created: saved.created_at } : null;
    },
    staleTime: Infinity,
  });

  const rung = data ? scoreAnswers(data.answers).rung : null;

  return (
    <div className="min-h-screen flex flex-col">
      <SEO
        title="A CRM Automation Scorecard result | Dan Pearson"
        description="One team's result on the free CRM Automation Scorecard: its rung on the Pipeline Automation Ladder and what to fix first."
        url={`https://danpearson.net${scorecardResultPath(id)}`}
        noIndex={true}
      />
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section max-w-3xl mx-auto">
          {data && rung !== null ? (
            <div className="space-y-12">
              <header className="max-w-[68ch] space-y-3">
                <h1 className="mobile-heading-lg text-foreground">
                  Rung {rung}: {RUNGS[rung].name}
                </h1>
                <p className="text-base leading-relaxed text-muted-foreground">
                  Somebody scored their CRM on{' '}
                  {new Date(data.created).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}{' '}
                  and shared the result. &quot;You&quot; below means their team.
                </p>
              </header>
              <ScorecardSummary answers={data.answers} />
              <AuditPrompt resultId={id} />
              <p className="text-base">
                <Link to={SCORECARD_PATH} className="text-primary underline underline-offset-2">
                  Score your own CRM
                </Link>
              </p>
              <ScoringRules />
            </div>
          ) : isLoading ? (
            <p role="status" className="flex items-center gap-3 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              Loading the result...
            </p>
          ) : (
            <div role="status" className="max-w-[68ch] space-y-5">
              <h1 className="mobile-heading-lg text-foreground">
                {error ? "The result didn't load" : 'No result at this link'}
              </h1>
              <p className="text-base leading-relaxed text-muted-foreground">
                {error
                  ? 'Something failed on my end. Reload the page in a minute.'
                  : 'Part of the link may be missing. Ask for it again, or score your own CRM.'}
              </p>
              <Button size="lg" asChild className="text-base">
                <Link to={SCORECARD_PATH}>Score your own CRM</Link>
              </Button>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default CrmScorecardResult;
