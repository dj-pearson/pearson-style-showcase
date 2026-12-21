import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import ReportForm from '@/components/scorecard/ReportForm';
import ScoringRules from '@/components/scorecard/ScoringRules';
import ShareResult, { type SaveState } from '@/components/scorecard/ShareResult';
import { AuditPrompt, ScorecardSummary } from '@/components/scorecard/ScorecardSummary';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import { recordFunnelEvent } from '@/lib/funnel-events';
import { logger } from '@/lib/logger';
import {
  CHECK_GROUPS,
  parseAnswers,
  RUNGS,
  scoreAnswers,
  SCORECARD_QUESTIONS,
  type CheckGroup,
  type ScorecardAnswers,
  type ScorecardQuestion,
} from '@/lib/scorecard';

const TOTAL = SCORECARD_QUESTIONS.length;

const GROUP_INTRO: Record<CheckGroup, string> = {
  Capture: 'How information gets into the CRM.',
  Data: 'Whether what is in there can be used.',
  Flow: 'Whether leads and deals keep moving.',
  Trust: 'Whether people believe it.',
};

interface QuestionProps {
  question: ScorecardQuestion;
  value: number | undefined;
  missing: boolean;
  onAnswer: (position: number) => void;
}

const Question = ({ question, value, missing, onAnswer }: QuestionProps) => (
  <fieldset aria-describedby={missing ? `${question.id}-error` : undefined} className="space-y-3">
    <legend className="max-w-[68ch]">
      <span className="block text-base font-semibold text-foreground">{question.name}</span>
      <span className="block text-base leading-relaxed text-muted-foreground">
        {question.question}
      </span>
    </legend>
    <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
      {question.choices.map((choice, position) => (
        <label
          key={choice}
          className="flex min-h-[44px] cursor-pointer items-center gap-3 px-4 py-3 text-base hover:bg-muted/40 has-[:checked]:bg-primary/10"
        >
          <input
            type="radio"
            name={question.id}
            value={position}
            checked={value === position}
            onChange={() => onAnswer(position)}
            className="h-5 w-5 shrink-0 accent-primary"
          />
          {choice}
        </label>
      ))}
    </div>
    {missing && (
      <p id={`${question.id}-error`} className="text-sm font-medium text-destructive">
        Choose an answer
      </p>
    )}
  </fieldset>
);

const CrmScorecard = () => {
  const [answers, setAnswers] = useState<ScorecardAnswers>({});
  const [showMissing, setShowMissing] = useState(false);
  const [completed, setCompleted] = useState<ScorecardAnswers | null>(null);
  const [save, setSave] = useState<SaveState>('saving');
  const attempt = useRef(0);
  const sentStarted = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const answered = Object.keys(answers).length;

  // The form that had focus is gone, and it was much taller than the result.
  useEffect(() => {
    if (!completed) return;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [completed]);

  const saveResult = async (final: ScorecardAnswers) => {
    const mine = ++attempt.current;
    setSave('saving');
    const { data, error } = await invokeEdgeFunction<{ id?: string }>('crm-scorecard', {
      body: { action: 'save', answers: final },
    });
    // The answers may have been changed and scored again in the meantime.
    if (mine !== attempt.current) return;
    if (error || !data?.id) {
      logger.error('Saving the scorecard failed:', error);
      setSave('failed');
      return;
    }
    setSave({ id: data.id });
  };

  const onAnswer = (id: string, position: number) => {
    if (!sentStarted.current) {
      sentStarted.current = true;
      recordFunnelEvent('scorecard_started');
    }
    setAnswers((current) => ({ ...current, [id]: position }));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const final = parseAnswers(answers);
    if (!final) {
      setShowMissing(true);
      const first = SCORECARD_QUESTIONS.find(({ id }) => answers[id] === undefined);
      document.querySelector<HTMLInputElement>(`input[name="${first?.id}"]`)?.focus();
      return;
    }
    // Shown from the browser's own score, whether or not the save works.
    setCompleted(final);
    recordFunnelEvent('scorecard_completed', { rung: String(scoreAnswers(final).rung) });
    void saveResult(final);
  };

  const changeAnswers = () => {
    attempt.current++;
    setCompleted(null);
    window.scrollTo({ top: 0 });
  };

  const rung = completed && scoreAnswers(completed).rung;
  const resultId = typeof save === 'object' ? save.id : null;

  return (
    <div className="min-h-screen flex flex-col">
      <SEO
        title="Free CRM Automation Scorecard: Find Your Rung | Dan Pearson"
        description="Answer twelve questions about your CRM and see which rung of the Pipeline Automation Ladder you're on, with the three fixes to make first. No email needed."
        keywords="CRM automation scorecard, CRM audit checklist, CRM automation maturity assessment, CRM data quality score, free CRM audit"
        url="https://danpearson.net/tools/crm-automation-scorecard"
      />
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section max-w-3xl mx-auto">
          {completed && rung !== null ? (
            <div className="space-y-12">
              <header className="space-y-4">
                <h1
                  ref={headingRef}
                  tabIndex={-1}
                  className="mobile-heading-lg text-foreground focus:outline-none"
                >
                  You&apos;re on rung {rung}: {RUNGS[rung].name}
                </h1>
                <Button variant="outline" onClick={changeAnswers} className="min-h-[44px]">
                  Change my answers
                </Button>
              </header>
              <ScorecardSummary answers={completed} />
              <ShareResult save={save} onRetry={() => void saveResult(completed)} />
              {resultId && <ReportForm key={resultId} resultId={resultId} />}
              <AuditPrompt resultId={resultId} />
              <ScoringRules />
            </div>
          ) : (
            <>
              <header className="mb-12 max-w-[68ch]">
                <h1 className="mobile-heading-lg text-foreground mb-4">Score your own CRM</h1>
                <p className="mobile-body text-muted-foreground">
                  Twelve questions, the same twelve checks as my paid audit. You get your rung on
                  the Pipeline Automation Ladder and the three fixes to make first, on this page,
                  without giving an email address.
                </p>
                <p className="text-base text-muted-foreground mt-3">
                  Your answers are saved so you can share the result. Nothing about you or your
                  company is saved with them.{' '}
                  <a href="#scoring" className="text-primary underline underline-offset-2">
                    How the scoring works
                  </a>
                </p>
              </header>

              <form onSubmit={onSubmit} noValidate className="space-y-14">
                {CHECK_GROUPS.map((group) => (
                  <section key={group} aria-labelledby={`group-${group}`} className="space-y-8">
                    <div>
                      <h2
                        id={`group-${group}`}
                        className="text-xl sm:text-2xl font-bold text-foreground"
                      >
                        {group}
                      </h2>
                      <p className="text-base text-muted-foreground">{GROUP_INTRO[group]}</p>
                    </div>
                    {SCORECARD_QUESTIONS.filter((question) => question.group === group).map(
                      (question) => (
                        <Question
                          key={question.id}
                          question={question}
                          value={answers[question.id]}
                          missing={showMissing && answers[question.id] === undefined}
                          onAnswer={(position) => onAnswer(question.id, position)}
                        />
                      )
                    )}
                  </section>
                ))}

                <div className="space-y-3">
                  <Button type="submit" size="lg" className="w-full sm:w-auto text-base">
                    Show my rung
                  </Button>
                  <p role="status" className="text-base text-muted-foreground">
                    {showMissing && answered < TOTAL
                      ? `${TOTAL - answered} of ${TOTAL} still need an answer.`
                      : ''}
                  </p>
                </div>
              </form>

              <div className="mt-16 space-y-6">
                <ScoringRules />
                <p className="text-base">
                  <Link
                    to="/ai-crm-automation"
                    className="text-primary underline underline-offset-2"
                  >
                    Read about the Ladder and the full audit
                  </Link>
                </p>
              </div>
            </>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default CrmScorecard;
