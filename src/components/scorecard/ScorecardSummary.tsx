import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAnalytics } from '@/components/Analytics';
import { PIPELINE_AUTOMATION_LADDER, SERVICE_TIERS } from '@/lib/crm-automation';
import {
  RUNGS,
  SCORECARD_QUESTIONS,
  scoreAnswers,
  scorecardAuditPath,
  type ScorecardAnswers,
} from '@/lib/scorecard';
import { cn } from '@/lib/utils';

const AUDIT = SERVICE_TIERS[0];
const H2 = 'text-xl sm:text-2xl font-bold text-foreground';

/** Everything the answers say, on the visitor's own result and on a shared link. */
export const ScorecardSummary = ({ answers }: { answers: ScorecardAnswers }) => {
  const result = scoreAnswers(answers);
  const current = PIPELINE_AUTOMATION_LADDER.find(({ rung }) => rung === result.rung);
  const firstFix = result.fixes[0];

  return (
    <div className="space-y-12">
      <section aria-label="Your place on the Ladder" className="space-y-5">
        <ol className="max-w-md space-y-1">
          {PIPELINE_AUTOMATION_LADDER.map(({ rung, name }) => {
            const here = rung === result.rung;
            return (
              <li
                key={rung}
                aria-current={here ? 'step' : undefined}
                className={cn(
                  'flex items-baseline gap-3 rounded-lg px-4 py-2 text-base',
                  here
                    ? 'bg-primary font-semibold text-primary-foreground'
                    : 'text-muted-foreground'
                )}
              >
                <span className="tabular-nums">{rung}</span>
                <span>{name}</span>
              </li>
            );
          })}
        </ol>
        <div className="max-w-[68ch] space-y-4 text-base sm:text-lg leading-relaxed">
          <p className="text-foreground">{current?.reality}</p>
          <p className="text-muted-foreground">{result.reason}</p>
          <p className="text-muted-foreground">{RUNGS[result.rung].next}</p>
        </div>
      </section>

      <section aria-labelledby="weakest-group" className="space-y-4">
        <h2 id="weakest-group" className={H2}>
          {result.weakestGroup
            ? `Weakest group: ${result.weakestGroup}`
            : 'No weakest group: every answer is the top one'}
        </h2>
        <ul className="max-w-md space-y-3">
          {result.groups.map(({ group, points, max }) => (
            <li key={group}>
              <div className="flex justify-between text-base">
                <span className={cn(group === result.weakestGroup && 'font-semibold')}>
                  {group}
                </span>{' '}
                <span className="tabular-nums text-muted-foreground">
                  {points} of {max} points
                </span>
              </div>
              <div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${(points / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
        {result.weakestGroup && firstFix && firstFix.group !== result.weakestGroup && (
          <p className="max-w-[68ch] text-base leading-relaxed text-muted-foreground">
            The first fix below is in {firstFix.group} all the same, because that is what keeps you
            off the next rung.
          </p>
        )}
      </section>

      {result.fixes.length > 0 && (
        <section aria-labelledby="fixes" className="space-y-4">
          <h2 id="fixes" className={H2}>
            Fix {result.fixes.length === 1 ? 'this' : 'these'} first
          </h2>
          <ol className="max-w-[68ch] list-decimal space-y-5 pl-6 marker:font-semibold marker:text-primary">
            {result.fixes.map((check) => (
              <li key={check.id} className="pl-2 text-base leading-relaxed">
                <h3 className="font-semibold text-foreground">{check.fix.title}</h3>
                <p className="text-sm text-muted-foreground">
                  {check.name}, answered: {check.choices[answers[check.id]]}
                </p>
                <p className="mt-1 text-muted-foreground">{check.fix.text}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      <details className="max-w-[68ch] text-base">
        <summary className="min-h-[44px] cursor-pointer py-2 font-semibold text-foreground">
          All twelve answers
        </summary>
        <dl className="mt-2 divide-y divide-border">
          {SCORECARD_QUESTIONS.map((check) => (
            <div key={check.id} className="py-3 sm:flex sm:justify-between sm:gap-6">
              <dt className="text-foreground">{check.name}</dt>
              <dd className="text-muted-foreground sm:text-right">
                {check.choices[answers[check.id]]}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
};

/** The way on to the paid audit, carrying the result when it was saved. */
export const AuditPrompt = ({ resultId }: { resultId: string | null }) => {
  const { trackCTA } = useAnalytics();
  const { pathname } = useLocation();
  return (
    <section aria-labelledby="audit-next" className="max-w-[68ch] space-y-4">
      <h2 id="audit-next" className={H2}>
        Want it measured instead of estimated?
      </h2>
      <p className="text-base leading-relaxed text-muted-foreground">
        The audit runs the same twelve checks against your records and gives you a written roadmap.
        It&apos;s {AUDIT.priceLabel} and takes {AUDIT.duration}.
      </p>
      <Button size="lg" asChild className="w-full sm:w-auto text-base">
        <Link
          to={scorecardAuditPath(resultId)}
          state={{ from: pathname }}
          onClick={() => trackCTA('Book an audit', 'Scorecard result', '/book-audit')}
        >
          Book an audit
        </Link>
      </Button>
    </section>
  );
};
