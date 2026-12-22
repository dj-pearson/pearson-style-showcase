import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, ExternalLink, Loader2 } from 'lucide-react';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import NewsletterSignup from '@/components/NewsletterSignup';
import { useAnalytics } from '@/components/Analytics';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { useProfileSettings } from '@/hooks/useProfileSettings';
import {
  AUDIT_SEAT_BAND,
  CRM_OPTIONS,
  isAuditSeatCount,
  PIPELINE_AUTOMATION_LADDER,
  SERVICE_TIERS,
} from '@/lib/crm-automation';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import {
  CONTACT_EMAIL,
  leadEmail,
  leadName,
  useLeadSource,
  useSubmissionId,
  type LeadResponse,
} from '@/lib/lead-form';
import { logger } from '@/lib/logger';
import { schedulerUrl } from '@/lib/scheduler';

const AUDIT = SERVICE_TIERS[0];
const BAND = `${AUDIT_SEAT_BAND.min} to ${AUDIT_SEAT_BAND.max} seats`;

const LINK = 'text-primary underline underline-offset-2';

const isOneOf = (options: readonly { value: string }[], value: string) =>
  options.some((option) => option.value === value);

const RUNGS = PIPELINE_AUTOMATION_LADDER.map((rung) => ({ ...rung, value: String(rung.rung) }));

// Every field is a string because that is what the inputs hold; onSubmit
// converts the two numbers.
const auditSchema = z.object({
  seats: z.string().regex(/^[1-9]\d{0,5}$/, 'Enter the number of seats as a whole number'),
  crm: z.string().refine((value) => isOneOf(CRM_OPTIONS, value), 'Choose your CRM'),
  rung: z
    .string()
    .refine((value) => isOneOf(RUNGS, value), 'Choose the description that fits best'),
  complaint: z
    .string()
    .trim()
    .min(10, 'Tell me a little more: 10 characters or longer')
    .max(1000, 'Keep it under 1000 characters'),
  name: leadName,
  email: leadEmail,
});

type AuditFormData = z.infer<typeof auditSchema>;

interface Sent {
  email: string;
  seats: number;
  notified: boolean;
}

function outOfBandReason(seats: number): string {
  return seats < AUDIT_SEAT_BAND.min
    ? `The audit is built for teams of ${BAND}. Below that, the fee is hard to earn back.`
    : `The audit is built for teams of ${BAND}. Above that, ${AUDIT.duration} isn't enough time to cover the business.`;
}

/** What replaces the form once the answers are stored. */
const AuditSent = ({ email, seats, notified }: Sent) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { data: settings } = useProfileSettings();
  const { trackBookingIntent } = useAnalytics();
  const scheduler = schedulerUrl(settings?.calendly_url);
  const inBand = isAuditSeatCount(seats);

  // The button that had focus is gone, and on a phone the form was taller
  // than what replaces it.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView({ block: 'center' });
  }, []);

  return (
    <section aria-labelledby="audit-sent" className="space-y-5 text-base leading-relaxed">
      <h1
        id="audit-sent"
        ref={headingRef}
        tabIndex={-1}
        className="mobile-heading-lg text-foreground focus:outline-none"
      >
        {inBand ? 'Your answers are saved.' : 'Saved, but this audit is the wrong size for you.'}
      </h1>

      {inBand ? (
        scheduler ? (
          <>
            <p className="text-muted-foreground">
              Pick a time and I&apos;ll have read them before we talk.
            </p>
            <Button size="lg" asChild>
              <a
                href={scheduler}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackBookingIntent('Pick a time', 'Book audit', scheduler)}
              >
                Pick a time
                <ExternalLink aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </Button>
            <p className="text-muted-foreground">
              Calendar not loading? Do nothing. I&apos;ll email times to{' '}
              <span className="font-medium text-foreground">{email}</span>.
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">
            Dan will email times to <span className="font-medium text-foreground">{email}</span>{' '}
            within one business day.
          </p>
        )
      ) : (
        <>
          <p className="text-muted-foreground">
            {outOfBandReason(seats)} The{' '}
            <Link to="/topics/ai-crm-automation" className={LINK}>
              guides
            </Link>{' '}
            show how to do this yourself, and the newsletter tells you when there&apos;s a new one.
          </p>
          <NewsletterSignup compact source="book-audit" />
        </>
      )}

      {!notified && (
        <p className="text-muted-foreground">
          The email that tells me about your answers failed, so I may see them late. If you
          haven&apos;t heard from me in a business day, write to{' '}
          <span className="font-medium text-foreground">{CONTACT_EMAIL}</span>.
        </p>
      )}
    </section>
  );
};

const BookAudit = () => {
  const [sent, setSent] = useState<Sent | null>(null);
  const [failed, setFailed] = useState(false);
  const [params] = useSearchParams();
  const submissionIdFor = useSubmissionId();
  const source = useLeadSource('book-audit-direct');
  const { trackAuditRequest } = useAnalytics();
  // Requested now so the calendar link is ready when the form is sent.
  useProfileSettings();

  const form = useForm<AuditFormData>({
    resolver: zodResolver(auditSchema),
    defaultValues: { seats: '', crm: '', rung: '', complaint: '', name: '', email: '' },
  });
  const { isSubmitting } = form.formState;

  const seats = form.watch('seats');
  const outOfBand = /^[1-9]\d{0,5}$/.test(seats) && !isAuditSeatCount(Number(seats));

  const onSubmit = async (data: AuditFormData) => {
    setFailed(false);
    trackAuditRequest('submit');
    const { data: stored, error } = await invokeEdgeFunction<LeadResponse>('submit-audit-request', {
      body: {
        submission_id: submissionIdFor(data),
        name: data.name,
        email: data.email,
        seat_count: Number(data.seats),
        crm: data.crm,
        ladder_rung: Number(data.rung),
        biggest_complaint: data.complaint,
        scorecard_result_id: params.get('scorecard'),
        intent: params.get('intent'),
        ...source,
      },
    });

    if (error) {
      logger.error('Audit request failed:', error);
      trackAuditRequest('failure');
      setFailed(true);
      return;
    }
    trackAuditRequest('success');
    setSent({
      email: data.email,
      seats: Number(data.seats),
      notified: stored?.notified !== false,
    });
  };

  return (
    <div className="min-h-screen flex flex-col">
      <SEO
        title="CRM Audit Intake: Four Questions, Then a Call | Dan Pearson"
        description="Start a CRM automation audit: your seat count, your CRM, how much of the pipeline is automated today, and what it gets wrong. Then we set a time to talk."
        keywords="book CRM automation audit, CRM audit intake, HubSpot audit, Salesforce audit, pipeline audit"
        url="https://danpearson.net/book-audit"
      />
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section max-w-2xl mx-auto">
          {!sent && (
            <header className="mb-10">
              <h1 className="mobile-heading-lg text-foreground mb-4">
                Four questions, then we talk
              </h1>
              <p className="mobile-body text-muted-foreground">
                I read your answers before the call, so it starts with your pipeline and skips the
                introductions.
              </p>
              <p className="text-base text-muted-foreground mt-3">
                The audit is {AUDIT.priceLabel} and takes {AUDIT.duration}.{' '}
                <Link to="/ai-crm-automation" className={LINK}>
                  What it covers
                </Link>
              </p>
            </header>
          )}

          <p role="status" className="sr-only">
            {isSubmitting ? 'Saving your answers...' : ''}
          </p>

          {sent ? (
            <AuditSent {...sent} />
          ) : (
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-8">
                <FormField
                  control={form.control}
                  name="seats"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-base font-semibold">
                        How many people work in the CRM?
                      </FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          inputMode="numeric"
                          autoComplete="off"
                          className="mobile-input max-w-[10rem]"
                        />
                      </FormControl>
                      <FormDescription>Count paid seats.</FormDescription>
                      <FormMessage />
                      <p role="status" className="text-base leading-relaxed empty:hidden">
                        {outOfBand && (
                          <>
                            {outOfBandReason(Number(seats))} The{' '}
                            <Link to="/topics/ai-crm-automation" className={LINK}>
                              free guides
                            </Link>{' '}
                            are a better start. You can still send this if you&apos;d like me to
                            have it.
                          </>
                        )}
                      </p>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="crm"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-base font-semibold">Which CRM?</FormLabel>
                      <FormControl>
                        {/* The native control: a phone shows its own picker. */}
                        <select
                          {...field}
                          className="mobile-input block w-full sm:max-w-xs rounded-md border border-input bg-background px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
                        >
                          <option value="" disabled>
                            Choose one
                          </option>
                          {CRM_OPTIONS.map(({ value, label }) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="rung"
                  render={({ field, fieldState }) => (
                    <fieldset
                      aria-describedby={fieldState.error ? 'rung-error' : undefined}
                      className="space-y-2"
                    >
                      <legend className="text-base font-semibold">
                        Which of these sounds like your team today?
                      </legend>
                      <div className="divide-y divide-border rounded-xl border border-border">
                        {RUNGS.map((rung, index) => (
                          <label
                            key={rung.value}
                            className="flex cursor-pointer items-start gap-3 p-4 hover:bg-muted/40 has-[:checked]:bg-primary/10"
                          >
                            <input
                              type="radio"
                              name={field.name}
                              value={rung.value}
                              checked={field.value === rung.value}
                              onChange={() => field.onChange(rung.value)}
                              onBlur={field.onBlur}
                              ref={index === 0 ? field.ref : undefined}
                              className="mt-1 h-5 w-5 shrink-0 accent-primary"
                            />
                            <span>
                              <span className="block font-medium text-foreground">
                                {rung.rung}. {rung.name}
                              </span>
                              <span className="block text-sm leading-relaxed text-muted-foreground">
                                {rung.reality}
                              </span>
                            </span>
                          </label>
                        ))}
                      </div>
                      {fieldState.error && (
                        <p id="rung-error" className="text-sm font-medium text-destructive">
                          {fieldState.error.message}
                        </p>
                      )}
                    </fieldset>
                  )}
                />

                <FormField
                  control={form.control}
                  name="complaint"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-base font-semibold">
                        What does your pipeline get wrong most often?
                      </FormLabel>
                      <FormControl>
                        <Textarea {...field} className="min-h-[120px]" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid gap-6 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-base font-semibold">Name</FormLabel>
                        <FormControl>
                          <Input {...field} autoComplete="name" className="mobile-input" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-base font-semibold">Work email</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type="email"
                            autoComplete="email"
                            spellCheck={false}
                            className="mobile-input"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {failed && (
                  <div
                    role="alert"
                    className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm"
                  >
                    <AlertCircle
                      className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <p>
                      Your answers weren&apos;t saved. Try again, or send them to me at{' '}
                      <span className="font-medium">{CONTACT_EMAIL}</span>.
                    </p>
                  </div>
                )}

                <div className="space-y-4">
                  <Button
                    type="submit"
                    size="lg"
                    disabled={isSubmitting}
                    className="w-full sm:w-auto text-base"
                  >
                    {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                    {isSubmitting ? 'Sending...' : 'Send my answers'}
                  </Button>
                  <p className="text-sm text-muted-foreground">
                    I use your answers to prepare for the call, and keep a note of the page and link
                    that brought you here. See the{' '}
                    <Link to="/privacy" className={LINK}>
                      Privacy Policy
                    </Link>
                    .
                  </p>
                </div>
              </form>
            </Form>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default BookAudit;
