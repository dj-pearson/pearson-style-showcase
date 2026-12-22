import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import { useAnalytics } from '@/components/Analytics';
import CallView from '@/components/call-demo/CallView';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SAMPLE_CALLS } from '@/content/call-demo-samples';
import {
  checkExtraction,
  normalizeTranscript,
  TRANSCRIPT_MAX,
  TRANSCRIPT_MIN,
  type CallRecord,
} from '@/lib/call-demo';
import { SERVICE_TIERS } from '@/lib/crm-automation';
import { bookAuditPath, CALL_DEMO_PATH } from '@/lib/crm-paths';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import { recordFunnelEvent } from '@/lib/funnel-events';
import { logger } from '@/lib/logger';

const H2 = 'text-xl sm:text-2xl font-bold text-foreground';
const AUDIT = SERVICE_TIERS[0];
const MAX = TRANSCRIPT_MAX.toLocaleString('en-US');

interface PastedCall {
  transcript: string;
  record: CallRecord;
}

const CallToCrmDemo = () => {
  const { trackCTA } = useAnalytics();
  const [sampleId, setSampleId] = useState(SAMPLE_CALLS[0].id);
  const [pasted, setPasted] = useState<PastedCall | null>(null);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'idle' | 'reading' | { error: string }>('idle');
  const resultRef = useRef<HTMLDivElement>(null);
  const attempt = useRef(0);

  const sample = SAMPLE_CALLS.find(({ id }) => id === sampleId) ?? SAMPLE_CALLS[0];
  const shown = useMemo<PastedCall>(() => {
    if (pasted) return pasted;
    const transcript = normalizeTranscript(sample.transcript);
    return { transcript, record: checkExtraction(sample.proposed, transcript, sample.callDate) };
  }, [pasted, sample]);

  // The result is above the paste box that asked for it.
  useEffect(() => {
    if (!pasted) return;
    resultRef.current?.focus({ preventScroll: true });
    resultRef.current?.scrollIntoView?.({ block: 'start' });
  }, [pasted]);

  const openSample = (id: string) => {
    // A pasted call still being read must not replace the sample just chosen.
    attempt.current++;
    setStatus('idle');
    setPasted(null);
    setSampleId(id);
    recordFunnelEvent('call_demo_run', { call: 'sample' });
  };

  const length = normalizeTranscript(text).length;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (status === 'reading') return;
    if (length < TRANSCRIPT_MIN || length > TRANSCRIPT_MAX) {
      setStatus({
        error:
          length > TRANSCRIPT_MAX
            ? `That is ${length.toLocaleString('en-US')} characters. Cut it to ${MAX} or fewer.`
            : `Paste at least ${TRANSCRIPT_MIN} characters of the call.`,
      });
      return;
    }
    const mine = ++attempt.current;
    const transcript = normalizeTranscript(text);
    setStatus('reading');
    const { data, error } = await invokeEdgeFunction<{ record?: CallRecord }>('demo-extract', {
      body: { transcript },
    });
    if (mine !== attempt.current) return;
    if (error || !data?.record) {
      logger.error('Reading the pasted call failed:', error);
      const message = error?.message ?? '';
      setStatus({
        error: /try again/i.test(message)
          ? message
          : /too many/i.test(message)
            ? 'That is all the calls you can have read this hour. The samples still work.'
            : 'The call could not be read. The samples still work.',
      });
      return;
    }
    setStatus('idle');
    setPasted({ transcript, record: data.record });
    recordFunnelEvent('call_demo_run', { call: 'pasted' });
  };

  const errorText = typeof status === 'object' ? status.error : null;

  return (
    <div className="min-h-screen flex flex-col">
      <SEO
        title="Call to CRM Demo: Every Field Shows Its Source | Dan Pearson"
        description="Watch a sales call turn into a CRM record. Every filled field points at the sentence it came from, and what nobody said stays blank. No sign-up."
        keywords="AI CRM data entry demo, call transcript to CRM, automatic CRM notes, HubSpot call logging AI, CRM automation example"
        url="https://danpearson.net/tools/call-to-crm-demo"
      />
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section mx-auto max-w-6xl space-y-14">
          <header className="max-w-[68ch] space-y-4">
            <h1 className="mobile-heading-lg text-foreground">Watch a call become a CRM record</h1>
            <p className="mobile-body text-muted-foreground">
              Every filled field points at the sentence it came from. If nobody said it, the field
              stays blank.
            </p>
            <p className="text-base text-muted-foreground">
              The three sample calls are made up, people and numbers included, and their records
              were prepared in advance. A call you paste is read by an AI model.
            </p>
          </header>

          <div className="space-y-6">
            <fieldset>
              <legend className="mb-3 text-base font-semibold text-foreground">
                Pick a made-up call
              </legend>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {SAMPLE_CALLS.map(({ id, title }) => (
                  <label
                    key={id}
                    className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-border px-4 py-2 text-base text-foreground hover:bg-muted/40 has-[:checked]:border-primary has-[:checked]:bg-primary/10"
                  >
                    <input
                      type="radio"
                      name="sample"
                      value={id}
                      checked={!pasted && id === sample.id}
                      onChange={() => openSample(id)}
                      className="h-5 w-5 shrink-0 accent-primary"
                    />
                    {title}
                  </label>
                ))}
              </div>
            </fieldset>
            <div
              ref={resultRef}
              tabIndex={-1}
              role="group"
              aria-label={pasted ? 'Your call' : `Sample call: ${sample.title}`}
              className="scroll-mt-24 space-y-6 focus:outline-none"
            >
              <p className="max-w-[68ch] text-base text-foreground">
                {pasted
                  ? 'This is the call you pasted. It was not saved, so it is gone when you leave the page.'
                  : sample.about}
              </p>
              <CallView
                key={pasted ? shown.transcript : sample.id}
                transcript={shown.transcript}
                record={shown.record}
              />
            </div>
          </div>

          <section aria-labelledby="checks" className="max-w-[68ch] space-y-4">
            <h2 id="checks" className={H2}>
              What is checked, and what isn&apos;t
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              The model may only quote the call. Ordinary code then looks for each quote in the
              transcript, word for word, and throws the answer away if it isn&apos;t there. Dates
              and amounts are worked out from the quote, and only an exact one counts: &ldquo;end of
              the quarter&rdquo; stays blank. A date without a year is taken as the next one.
            </p>
            <p className="text-base leading-relaxed text-muted-foreground">
              That proves the words were said. It doesn&apos;t prove they were the right words to
              pick, which is why a person should confirm a record like this before the CRM takes it.{' '}
              <Link
                to="/news/automating-call-logging-and-note-capture"
                className="text-primary underline underline-offset-2"
              >
                How a build like this works, stage by stage
              </Link>
            </p>
          </section>

          <section aria-labelledby="paste" className="max-w-[68ch] space-y-4">
            <h2 id="paste" className={H2}>
              Try it on your own call
            </h2>
            <form onSubmit={onSubmit} noValidate className="space-y-4">
              <Label htmlFor="transcript" className="block text-base">
                Transcript, up to {MAX} characters (about fifteen minutes of talk)
              </Label>
              <Textarea
                id="transcript"
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  if (errorText) setStatus('idle');
                }}
                rows={8}
                aria-describedby="transcript-note transcript-length transcript-status"
                aria-invalid={errorText ? true : undefined}
                className="text-base"
              />
              {length > 0 && (
                <p id="transcript-length" className="text-base text-muted-foreground">
                  {length.toLocaleString('en-US')} of {MAX} characters
                </p>
              )}
              <p id="transcript-note" className="text-base text-muted-foreground">
                The text goes to an AI provider to be read, and this site doesn&apos;t store it.
                Take out names and anything confidential first.{' '}
                <Link to="/privacy" className="text-primary underline underline-offset-2">
                  Privacy policy
                </Link>
              </p>
              <Button
                type="submit"
                size="lg"
                aria-disabled={status === 'reading'}
                className="w-full text-base sm:w-auto"
              >
                {status === 'reading' ? 'Reading the call' : 'Make the record'}
              </Button>
              <p role="status" id="transcript-status" className="text-base text-destructive">
                {errorText}
                {status === 'reading' && <span className="sr-only">Reading the call</span>}
              </p>
            </form>
          </section>

          <section aria-labelledby="audit-next" className="max-w-[68ch] space-y-4">
            <h2 id="audit-next" className={H2}>
              Would this work on your CRM?
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              The audit answers that first: how calls get into your CRM today, what goes missing,
              and what to fix before adding AI. It&apos;s {AUDIT.priceLabel} and takes{' '}
              {AUDIT.duration}.
            </p>
            <Button size="lg" asChild className="w-full text-base sm:w-auto">
              <Link
                to={bookAuditPath('demo')}
                state={{ from: CALL_DEMO_PATH }}
                onClick={() => trackCTA('Book an audit', 'Call demo', '/book-audit')}
              >
                Book an audit
              </Link>
            </Button>
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default CallToCrmDemo;
