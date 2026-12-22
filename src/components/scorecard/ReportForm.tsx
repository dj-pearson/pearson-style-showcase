import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { trackNewsletterSignup } from '@/components/Analytics';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import { logger } from '@/lib/logger';
import { NEWSLETTER_PITCH } from '@/lib/newsletter-pitch';
import { validateEmail } from '@/lib/security';
import type { NewsletterSource } from '../../../supabase/functions/_shared/newsletter-consent.ts';
import { REPORT_REQUEST_RETENTION_DAYS } from '../../../supabase/functions/_shared/retention.ts';
import { TRIAGE_CONSENT } from '../../../supabase/functions/_shared/triage-consent.ts';

type Newsletter = 'not asked' | 'confirm' | 'already' | 'failed';

interface ReportFormProps {
  /** The edge function that sends it, and its body without the address. */
  endpoint: string;
  request: Record<string, unknown>;
  source: NewsletterSource;
  heading?: string;
  intro?: string;
  /** What is kept and why, shown under the button. */
  consent?: string;
  /** Also offer a written read of the result. Only crm-scorecard takes one. */
  offerTriage?: boolean;
}

/**
 * Emails a report the visitor is looking at. The newsletter box is a separate
 * request: it starts the usual double opt-in, and only when it is ticked. The
 * written read is part of this one, and also only when its box is ticked.
 */
const ReportForm = ({
  endpoint,
  request,
  source,
  heading = 'Email yourself the full report',
  intro = "It has everything on this page, plus what to do about each check that isn't at the top. The report is one email, and it doesn't put you on a list.",
  consent = `I keep the address and the time for ${REPORT_REQUEST_RETENTION_DAYS} days so the form can't be used to spam people.`,
  offerTriage = false,
}: ReportFormProps) => {
  const id = useId();
  const [email, setEmail] = useState('');
  const [newsletter, setNewsletter] = useState(false);
  const [triage, setTriage] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{
    email: string;
    /** False when nobody can say whether the report went out. */
    certain: boolean;
    newsletter: Newsletter;
    /** `unconfirmed`: asked for, but the server didn't say it was recorded. */
    triage: 'not asked' | 'recorded' | 'unconfirmed';
  } | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);

  // The button that had focus goes away with the form.
  useEffect(() => {
    if (sent) headingRef.current?.focus();
  }, [sent]);

  const subscribe = async (address: string): Promise<Newsletter> => {
    const { data, error } = await invokeEdgeFunction<{ status?: string }>('newsletter-signup', {
      body: { email: address, source },
    });
    if (error) {
      logger.error('Newsletter signup from the report form failed:', error);
      return 'failed';
    }
    if (data?.status === 'already_subscribed') return 'already';
    trackNewsletterSignup('success');
    return 'confirm';
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const address = validateEmail(email);
    setInvalid(!address);
    if (!address) {
      document.getElementById(`${id}-email`)?.focus();
      return;
    }
    setFailed(false);
    setSending(true);
    const { data, error } = await invokeEdgeFunction<{
      status?: string;
      triage_requested?: boolean;
    }>(endpoint, {
      body: { ...request, email: address, ...(triage && { triage: true }) },
    });
    if (error) logger.error('Sending the report failed:', error);
    // A TypeError is fetch losing the connection, perhaps after the request
    // arrived. Any other error is the server saying it did not send.
    if (error && !(error instanceof TypeError)) {
      setFailed(true);
    } else {
      setSent({
        email: address,
        certain: data?.status === 'sent',
        newsletter: newsletter ? await subscribe(address) : 'not asked',
        triage: !triage ? 'not asked' : data?.triage_requested ? 'recorded' : 'unconfirmed',
      });
      setNewsletter(false);
    }
    setSending(false);
  };

  return (
    <section aria-labelledby={`${id}-heading`} className="max-w-[68ch] space-y-4">
      <h2
        ref={headingRef}
        id={`${id}-heading`}
        tabIndex={-1}
        className="text-xl sm:text-2xl font-bold text-foreground focus:outline-none"
      >
        {heading}
      </h2>
      {/* Always in the page, so the change is announced. */}
      <div role="status" className="space-y-2 text-base leading-relaxed empty:hidden">
        {sent && (
          <>
            {sent.certain ? (
              <p>
                The report is on its way to{' '}
                <span className="font-medium text-foreground">{sent.email}</span>. Check spam if it
                isn&apos;t there in a few minutes.
              </p>
            ) : (
              <p>
                I didn&apos;t get an answer, so I can&apos;t tell whether the report went to{' '}
                <span className="font-medium text-foreground">{sent.email}</span>. Give it ten
                minutes and check spam. If it isn&apos;t there, ask for it again.
              </p>
            )}
            {sent.triage === 'recorded' && (
              <p>The written read comes as a separate email, once Dan has checked it.</p>
            )}
            {sent.triage === 'unconfirmed' && (
              <p>
                I can&apos;t tell whether your request for a written read was saved, so don&apos;t
                count on one.
              </p>
            )}
            {sent.newsletter === 'confirm' && (
              <p>
                The newsletter needs one more step: a second email has a link to confirm. You
                aren&apos;t subscribed until you click it.
              </p>
            )}
            {sent.newsletter === 'already' && <p>You&apos;re already on the newsletter list.</p>}
            {sent.newsletter === 'failed' && (
              <p>
                The newsletter signup didn&apos;t go through, so you aren&apos;t subscribed. You can
                sign up from the homepage.
              </p>
            )}
          </>
        )}
      </div>
      {sent && !sent.certain && (
        <Button variant="outline" size="lg" onClick={() => setSent(null)} className="text-base">
          Ask for it again
        </Button>
      )}
      {!sent && (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <p className="text-base leading-relaxed text-muted-foreground">{intro}</p>
          <div>
            <label htmlFor={`${id}-email`} className="block text-base font-semibold mb-2">
              Email address
            </label>
            <Input
              id={`${id}-email`}
              type="email"
              autoComplete="email"
              spellCheck={false}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setInvalid(false);
              }}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? `${id}-error` : undefined}
              className="mobile-input max-w-md"
            />
            {invalid && (
              <p id={`${id}-error`} className="mt-1 text-sm font-medium text-destructive">
                Enter a valid email address
              </p>
            )}
          </div>
          {offerTriage && (
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2 text-base leading-relaxed">
              <input
                type="checkbox"
                checked={triage}
                onChange={(event) => setTriage(event.target.checked)}
                className="mt-1 h-5 w-5 shrink-0 accent-primary"
              />
              {/* Stored with the request word for word, so it has to be what was read. */}
              <span>{TRIAGE_CONSENT}</span>
            </label>
          )}
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2 text-base leading-relaxed">
            <input
              type="checkbox"
              checked={newsletter}
              onChange={(event) => setNewsletter(event.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-primary"
            />
            <span>
              Also send me the newsletter.{' '}
              <span className="text-muted-foreground">{NEWSLETTER_PITCH.text}</span>
            </span>
          </label>
          {failed && (
            <p role="alert" className="text-base font-medium text-destructive">
              The report wasn&apos;t sent. If you&apos;ve asked for several today, you may have hit
              the limit; otherwise try again in a minute.
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            aria-disabled={sending}
            className="w-full sm:w-auto text-base"
          >
            {sending && <Loader2 className="animate-spin" aria-hidden="true" />}
            {sending ? 'Sending...' : 'Send the report'}
          </Button>
          <p className="text-sm text-muted-foreground">
            {consent}
            {offerTriage && ' A written read is deleted with them.'} See the{' '}
            <Link to="/privacy" className="text-primary underline underline-offset-2">
              Privacy Policy
            </Link>
            .
          </p>
        </form>
      )}
    </section>
  );
};

export default ReportForm;
