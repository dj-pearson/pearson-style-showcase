import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { supabase } from '@/integrations/supabase/client';
import { FUNNEL_EVENTS, type FunnelEventName } from '@/lib/funnel-events';
import { cn } from '@/lib/utils';

/** What funnel_report() returns (20261221000601_funnel_events.sql). */
export interface FunnelReportData {
  events: Array<{
    event: string;
    events: number;
    sessions: number;
    first_recorded_on: string;
  }>;
  /** Visits that reached both events, for every pair. */
  overlap: Array<{ from_event: string; to_event: string; sessions: number }>;
  articles: Array<{ slug: string; sessions: number; audit_clicks: number; audit_requests: number }>;
  leads: { audit_requests: number; booked: number };
}

const LABELS: Record<FunnelEventName, string> = {
  article_viewed: 'Article read for 5 seconds',
  audit_cta_clicked: 'Audit button clicked',
  audit_requested: 'Audit questions sent',
  booking_opened: 'Calendar opened',
  payment_completed: 'Payment',
  scorecard_started: 'Scorecard started',
  scorecard_completed: 'Scorecard finished',
  roi_calculated: 'ROI calculated',
  call_demo_run: 'Call demo opened a record',
  cta_clicked: 'Any other button clicked',
  contact_sent: 'Contact message sent',
  newsletter_requested: 'Newsletter signup sent',
  export_downloaded: 'Workflow export downloaded',
};

/** `chained` steps show the share of the step above that reached them. */
const GROUPS: Array<{ title: string; chained: boolean; steps: FunnelEventName[] }> = [
  {
    title: 'From article to payment',
    chained: true,
    steps: [
      'article_viewed',
      'audit_cta_clicked',
      'audit_requested',
      'booking_opened',
      'payment_completed',
    ],
  },
  { title: 'Scorecard', chained: true, steps: ['scorecard_started', 'scorecard_completed'] },
  {
    title: 'Everything else',
    chained: false,
    steps: [
      'call_demo_run',
      'roi_calculated',
      'contact_sent',
      'newsletter_requested',
      'export_downloaded',
      'cta_clicked',
    ],
  },
];

export type StepState =
  { measured: true; sessions: number; events: number } | { measured: false; reason: string };

/**
 * A step with no rows is a real zero only when this step is known to work (it
 * was recorded before the range began) and something was recorded during the
 * range. Otherwise the tracking may simply not have been running.
 */
export function stepState(report: FunnelReportData, step: FunnelEventName, from: string) {
  const row = report.events.find((e) => e.event === step);
  if (row && row.sessions > 0) {
    return { measured: true, sessions: row.sessions, events: row.events } satisfies StepState;
  }
  if (!FUNNEL_EVENTS[step].live) {
    return { measured: false, reason: 'not built yet' } satisfies StepState;
  }
  const recording = report.events.some((e) => e.events > 0);
  if (row && row.first_recorded_on < from && recording) {
    return { measured: true, sessions: 0, events: 0 } satisfies StepState;
  }
  return { measured: false, reason: 'no events recorded in this range' } satisfies StepState;
}

/** "25% (1 of 4)", or null when either side is unmeasured or empty. */
export function conversion(
  report: FunnelReportData,
  previous: FunnelEventName,
  step: FunnelEventName,
  from: string
): string | null {
  const before = stepState(report, previous, from);
  const after = stepState(report, step, from);
  if (!before.measured || !after.measured || before.sessions === 0) return null;
  const both =
    report.overlap.find((o) => o.from_event === previous && o.to_event === step)?.sessions ?? 0;
  return `${Math.round((both / before.sessions) * 100)}% (${both} of ${before.sessions})`;
}

const utcDay = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

const RANGES = [7, 30, 90];
const UNMEASURED = 'text-muted-foreground';
const NUMBER = 'text-right tabular-nums';
/** The site breaks long words on phones, which splits numbers across lines. */
const TABLE =
  '[&_td]:break-normal [&_td]:px-2 [&_th]:break-normal [&_th]:px-2 sm:[&_td]:px-4 sm:[&_th]:px-4';

const StepRows = ({
  report,
  from,
  group,
}: {
  report: FunnelReportData;
  from: string;
  group: (typeof GROUPS)[number];
}) =>
  group.steps.map((step, index) => {
    const state = stepState(report, step, from);
    const rate =
      group.chained && index > 0 ? conversion(report, group.steps[index - 1], step, from) : null;
    return (
      <TableRow key={step}>
        <TableCell className="font-medium">{LABELS[step]}</TableCell>
        {state.measured ? (
          <>
            <TableCell className={NUMBER}>{state.sessions}</TableCell>
            <TableCell className={NUMBER}>{state.events}</TableCell>
          </>
        ) : (
          <TableCell colSpan={2} className={cn('text-right', UNMEASURED)}>
            Unmeasured: {state.reason}
          </TableCell>
        )}
        {group.chained && (
          <TableCell className={cn(NUMBER, rate === null && UNMEASURED)}>
            {index === 0 ? 'First step' : (rate ?? 'Unmeasured')}
          </TableCell>
        )}
      </TableRow>
    );
  });

/** Funnel step counts for a date range, under the lead list. */
const FunnelReport = () => {
  const [from, setFrom] = useState(() => utcDay(29));
  const [to, setTo] = useState(() => utcDay(0));
  const validRange = Boolean(from && to && from <= to);

  const { data, isError, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: ['admin-funnel', from, to],
    enabled: validRange,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      // The generated types predate 20261221000601_funnel_events.sql.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('funnel_report', {
        p_from: from,
        p_to: to,
      });
      if (error) throw error;
      return data as FunnelReportData;
    },
  });

  return (
    <Card>
      <CardHeader className="gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <CardTitle>Funnel</CardTitle>
          <CardDescription>
            What visitors did before they became leads. Days are UTC.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label htmlFor="funnel-from">From</Label>
            <Input
              id="funnel-from"
              type="date"
              className="h-11 w-40"
              value={from}
              max={to}
              onChange={(event) => setFrom(event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="funnel-to">To</Label>
            <Input
              id="funnel-to"
              type="date"
              className="h-11 w-40"
              value={to}
              min={from}
              onChange={(event) => setTo(event.target.value)}
            />
          </div>
          {RANGES.map((days) => (
            <Button
              key={days}
              variant="outline"
              className="h-11"
              aria-label={`Last ${days} days`}
              onClick={() => {
                setFrom(utcDay(days - 1));
                setTo(utcDay(0));
              }}
            >
              {days} days
            </Button>
          ))}
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh funnel"
            onClick={() => refetch()}
            disabled={isFetching || !validRange}
          >
            <RefreshCw className={cn(isFetching && 'animate-spin')} />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-8">
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          Only visitors who accepted analytics are here. Anyone who declined or ignored the banner
          is missing from every step, and since nothing is recorded about them, their share is
          unknown. Visits from countries your Traffic Watch rules exclude are left out too. A bot
          that accepts cookies is counted.
        </p>

        {!validRange ? (
          <p role="alert" className="text-destructive">
            Pick a start date on or before the end date.
          </p>
        ) : isError ? (
          <p role="alert" className="text-destructive">
            The funnel couldn&apos;t be loaded, so this doesn&apos;t mean there were no visits.
            Refresh to try again.
          </p>
        ) : !data ? (
          <p className="text-muted-foreground">Loading funnel...</p>
        ) : (
          <div className={cn('space-y-8', isPlaceholderData && 'opacity-60')}>
            {GROUPS.map((group) => (
              <section key={group.title} aria-label={group.title}>
                <h3 className="mb-2 font-semibold">{group.title}</h3>
                <Table className={TABLE}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Step</TableHead>
                      <TableHead className="text-right">Visits</TableHead>
                      <TableHead className="text-right">Times</TableHead>
                      {group.chained && (
                        <TableHead className="text-right">Of the step above</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <StepRows report={data} from={from} group={group} />
                  </TableBody>
                </Table>
                {group.steps.includes('booking_opened') && (
                  <p className="mt-3 max-w-[70ch] text-sm text-muted-foreground">
                    For comparison, the lead list holds {data.leads.audit_requests} audit{' '}
                    {data.leads.audit_requests === 1 ? 'request' : 'requests'} from these dates, and{' '}
                    {data.leads.booked} {data.leads.booked === 1 ? 'lead was' : 'leads were'} moved
                    to booked. Those come from the saved leads, so they include visitors who
                    declined analytics.
                  </p>
                )}
              </section>
            ))}

            <section aria-label="Articles">
              <h3 className="mb-2 font-semibold">
                Articles, and what readers did in the same visit
              </h3>
              {data.articles.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Unmeasured: no article views recorded in this range.
                </p>
              ) : (
                <Table className={TABLE}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Article (top 20)</TableHead>
                      <TableHead className="text-right">Visits</TableHead>
                      <TableHead className="text-right">Clicked an audit button</TableHead>
                      <TableHead className="text-right">Sent the questions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.articles.map((article) => (
                      <TableRow key={article.slug}>
                        <TableCell className="break-words font-medium">{article.slug}</TableCell>
                        <TableCell className={NUMBER}>{article.sessions}</TableCell>
                        <TableCell className={NUMBER}>{article.audit_clicks}</TableCell>
                        <TableCell className={NUMBER}>{article.audit_requests}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </section>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default FunnelReport;
