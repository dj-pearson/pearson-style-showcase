import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAnalytics } from '@/components/Analytics';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import { bookAuditPath } from '@/lib/crm-paths';
import { logger } from '@/lib/logger';
import {
  QUESTION_MAX,
  QUESTION_MIN,
  type AnswerSource,
  type AskDanAnswer,
} from '../../supabase/functions/_shared/ask-dan-limits.ts';
import { ASK_DAN_RETENTION_DAYS } from '../../supabase/functions/_shared/retention.ts';

const LINK = 'text-primary underline underline-offset-2';

type Status =
  | { kind: 'idle' | 'looking' }
  | { kind: 'error'; message: string }
  | { kind: 'answered'; question: string; sources: AnswerSource[] };

/** A question box that answers with paragraphs from the published articles. */
const AskDan = () => {
  const { trackCTA } = useAnalytics();
  const { pathname } = useLocation();
  const id = useId();
  const [question, setQuestion] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const inputRef = useRef<HTMLInputElement>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (status.kind === 'looking') return;
    const asked = question.trim();
    if (asked.length < QUESTION_MIN) {
      setStatus({ kind: 'error', message: 'Ask a full question, in a few words.' });
      inputRef.current?.focus();
      return;
    }
    setStatus({ kind: 'looking' });
    const { data, error } = await invokeEdgeFunction<AskDanAnswer>('ask-dan', {
      body: { question: asked },
    });
    if (error || !Array.isArray(data?.sources)) {
      logger.error('Asking a question failed:', error);
      const message = error?.message ?? '';
      setStatus({
        kind: 'error',
        message: /try again/i.test(message)
          ? message
          : /too many/i.test(message)
            ? "That's all the questions you can ask this hour."
            : 'That question could not be answered. Try again.',
      });
      return;
    }
    setStatus({ kind: 'answered', question: asked, sources: data.sources });
  };

  const audit = (
    <p className="text-base text-foreground">
      Want an answer about your own CRM?{' '}
      <Link
        to={bookAuditPath('ask-dan')}
        state={{ from: pathname }}
        onClick={() => trackCTA('Book an audit', 'Ask Dan', '/book-audit')}
        className={LINK}
      >
        Book an audit
      </Link>
    </p>
  );

  return (
    <section aria-labelledby={`${id}-heading`} className="max-w-[68ch] space-y-4">
      <h2 id={`${id}-heading`} className="text-2xl sm:text-3xl font-bold text-foreground">
        Ask Dan&apos;s articles
      </h2>
      <p className="text-base leading-relaxed text-muted-foreground">
        This is an automated answer, not Dan typing. A program finds the paragraphs in his published
        articles that answer you and shows them word for word.
      </p>
      <form onSubmit={onSubmit} noValidate className="space-y-3">
        <Label htmlFor={`${id}-question`} className="block text-base">
          Your question about CRM automation
        </Label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Input
            id={`${id}-question`}
            ref={inputRef}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={QUESTION_MAX}
            autoComplete="off"
            aria-describedby={`${id}-note ${id}-status`}
            aria-invalid={status.kind === 'error' ? true : undefined}
            className="h-11 text-base"
          />
          <Button
            type="submit"
            size="lg"
            aria-disabled={status.kind === 'looking'}
            className="h-11 shrink-0 text-base"
          >
            {status.kind === 'looking' ? 'Looking' : 'Find the answer'}
          </Button>
        </div>
        <p id={`${id}-note`} className="text-sm leading-relaxed text-muted-foreground">
          Your question goes to an AI provider and is kept for {ASK_DAN_RETENTION_DAYS} days,
          without your name, email or IP address, so Dan can see what the articles miss. Leave out
          names.{' '}
          <Link to="/privacy" className={LINK}>
            Privacy policy
          </Link>
        </p>
      </form>
      <div id={`${id}-status`} role="status" className="space-y-5">
        {status.kind === 'looking' && <p className="sr-only">Looking for the answer</p>}
        {status.kind === 'error' && <p className="text-base text-destructive">{status.message}</p>}
        {status.kind === 'answered' && (
          <>
            <p className="text-base text-muted-foreground">You asked: {status.question}</p>
            {status.sources.length === 0 && (
              <p className="text-base leading-relaxed text-foreground">
                Not covered. None of the published articles answers that.
              </p>
            )}
            {status.sources.map(({ slug, title, path, passages }) => (
              <figure key={slug} className="space-y-2">
                <blockquote className="space-y-3 text-base leading-relaxed text-foreground">
                  {passages.map(({ heading, text }) => (
                    <div key={text} className="space-y-1">
                      {heading && <p className="font-semibold">{heading}</p>}
                      <p className="whitespace-pre-line">{text}</p>
                    </div>
                  ))}
                </blockquote>
                <figcaption className="text-sm text-muted-foreground">
                  From{' '}
                  <Link to={path} className={LINK}>
                    {title}
                  </Link>
                </figcaption>
              </figure>
            ))}
            {audit}
          </>
        )}
      </div>
    </section>
  );
};

export default AskDan;
