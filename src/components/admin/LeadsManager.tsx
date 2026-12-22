import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { CRM_OPTIONS, isAuditSeatCount, PIPELINE_AUTOMATION_LADDER } from '@/lib/crm-automation';
import { logger } from '@/lib/logger';
import { cn } from '@/lib/utils';

/** Matches the stage check constraint in 20261221000301_lead_capture.sql. */
export const LEAD_STAGES = ['new', 'qualified', 'booked', 'won', 'lost'] as const;
type LeadStage = (typeof LEAD_STAGES)[number];

type LeadTable = 'contact_submissions' | 'audit_requests';

interface LeadRow {
  id: string;
  name: string;
  email: string;
  submitted_at: string;
  stage: LeadStage;
  /** Null on contact messages from before 20261221000301. */
  notification_status: 'pending' | 'sent' | 'failed' | null;
  cta_id: string | null;
  referring_page: string | null;
  landing_page: string | null;
  referrer_url: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  // contact_submissions
  subject?: string | null;
  message?: string;
  // audit_requests
  seat_count?: number;
  crm?: string;
  ladder_rung?: number;
  biggest_complaint?: string;
  scorecard_result_id?: string | null;
  intent?: string | null;
}

interface Lead extends LeadRow {
  table: LeadTable;
}

interface StageEvent {
  id: string;
  from_stage: string;
  to_stage: string;
  changed_at: string;
}

const PAGE_SIZE = 25;
const QUERY_KEY = ['admin-leads'];

// The generated types predate 20261221000301_lead_capture.sql, so these tables
// are queried untyped and rows are cast.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: LeadTable | 'lead_stage_events') => supabase.from(name as any) as any;

async function fetchTable(name: LeadTable, stage: LeadStage | 'all', limit: number) {
  let query = table(name)
    .select('*', { count: 'exact' })
    .order('submitted_at', { ascending: false })
    .limit(limit);
  if (stage !== 'all') query = query.eq('stage', stage);
  const { data, count, error } = await query;
  if (error) throw error;
  return {
    leads: ((data ?? []) as LeadRow[]).map((row): Lead => ({ ...row, table: name })),
    count: (count as number | null) ?? 0,
  };
}

/**
 * The newest `limit` leads across both tables. Reading that many from each is
 * what makes the merged order right: either table could hold all of them.
 */
async function fetchLeads(stage: LeadStage | 'all', limit: number) {
  const [contacts, audits] = await Promise.all([
    fetchTable('contact_submissions', stage, limit),
    fetchTable('audit_requests', stage, limit),
  ]);
  return {
    total: contacts.count + audits.count,
    leads: [...contacts.leads, ...audits.leads]
      .sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at))
      .slice(0, limit),
  };
}

const formatTime = (iso: string) => format(new Date(iso), 'MMM d, yyyy, h:mm a');

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};

/** The strongest thing known about where they came from. */
const sourceOf = (lead: Lead): string =>
  [lead.utm_source, lead.utm_medium, lead.utm_campaign].filter(Boolean).join(' / ') ||
  (lead.referrer_url ? hostOf(lead.referrer_url) : 'Direct or unknown');

const summaryOf = (lead: Lead): string =>
  lead.table === 'audit_requests'
    ? `${lead.seat_count} seats on ${CRM_OPTIONS.find((o) => o.value === lead.crm)?.label ?? lead.crm}`
    : lead.subject || 'No subject';

const SELECT =
  'h-11 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

const LeadDetails = ({ lead }: { lead: Lead }) => {
  const history = useQuery({
    queryKey: [...QUERY_KEY, 'history', lead.table, lead.id],
    queryFn: async () => {
      const { data, error } = await table('lead_stage_events')
        .select('id, from_stage, to_stage, changed_at')
        .eq('lead_table', lead.table)
        .eq('lead_id', lead.id)
        .order('changed_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as StageEvent[];
    },
  });

  const rung = PIPELINE_AUTOMATION_LADDER.find((r) => r.rung === lead.ladder_rung);
  const facts: Array<[string, string | null | undefined]> = [
    ['Ladder rung', rung ? `${rung.rung}. ${rung.name}` : lead.ladder_rung?.toString()],
    ['Asked about', lead.intent],
    ['Scorecard result', lead.scorecard_result_id],
    ['Clicked from', lead.referring_page],
    ['First page of the visit', lead.landing_page],
    ['Referrer', lead.referrer_url],
    ['UTM term', lead.utm_term],
    ['UTM content', lead.utm_content],
  ];

  return (
    <div className="space-y-4 pb-5 text-sm">
      <p className="max-w-[70ch] whitespace-pre-wrap break-words text-base">
        {lead.biggest_complaint ?? lead.message}
      </p>
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="mb-2 break-all sm:mb-0">{value}</dd>
            </div>
          ))}
      </dl>
      <div>
        <h4 className="mb-1 font-medium">Stage history</h4>
        {history.isLoading ? (
          <p className="text-muted-foreground">Loading...</p>
        ) : history.isError ? (
          <p className="text-destructive">The history couldn&apos;t be loaded.</p>
        ) : history.data?.length ? (
          <ul className="space-y-1">
            {history.data.map((event) => (
              <li key={event.id}>
                {event.from_stage} to {event.to_stage}{' '}
                <time dateTime={event.changed_at} className="text-muted-foreground">
                  {formatTime(event.changed_at)}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">No stage changes yet.</p>
        )}
      </div>
    </div>
  );
};

/** Contact messages and audit requests in one list, newest first. */
const LeadsManager = () => {
  const [stage, setStage] = useState<LeadStage | 'all'>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [openId, setOpenId] = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: [...QUERY_KEY, 'list', stage, limit],
    queryFn: () => fetchLeads(stage, limit),
    placeholderData: keepPreviousData,
  });

  const changeStage = useMutation({
    mutationFn: async ({ lead, to }: { lead: Lead; to: LeadStage }) => {
      const { data: updated, error } = await table(lead.table)
        .update({ stage: to })
        .eq('id', lead.id)
        .select('id');
      if (error) throw error;
      // Row level security hides a refused update: no error, no rows.
      if (!updated?.length) throw new Error('No row was updated');
    },
    onError: (error) => {
      logger.error('Lead stage change failed:', error);
      toast({
        title: 'Stage not changed',
        description: 'Check that you are signed in with two-factor, then try again.',
        variant: 'destructive',
      });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  });

  const leads = data?.leads ?? [];
  const total = data?.total ?? 0;

  return (
    <Card>
      <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle>Leads</CardTitle>
          <CardDescription>
            {data
              ? `Showing ${leads.length} of ${total} contact messages and audit requests`
              : 'Contact messages and audit requests'}
          </CardDescription>
        </div>
        <div className="flex gap-2">
          <select
            aria-label="Filter by stage"
            value={stage}
            onChange={(event) => {
              setStage(event.target.value as LeadStage | 'all');
              setLimit(PAGE_SIZE);
            }}
            className={SELECT}
          >
            <option value="all">All stages</option>
            {LEAD_STAGES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh leads"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={cn(isFetching && 'animate-spin')} />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="py-8 text-muted-foreground">Loading leads...</p>
        ) : isError ? (
          <p role="alert" className="py-8 text-destructive">
            The leads couldn&apos;t be loaded, so this is not an empty list. Refresh to try again.
          </p>
        ) : leads.length === 0 ? (
          <p className="py-8 text-muted-foreground">
            {stage === 'all' ? 'No leads yet.' : `No leads at stage "${stage}".`}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {leads.map((lead) => {
              const open = openId === lead.id;
              const saving = changeStage.isPending && changeStage.variables.lead.id === lead.id;
              return (
                <li key={`${lead.table}-${lead.id}`}>
                  <div className="flex flex-col gap-3 py-4 md:flex-row md:items-start md:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{lead.name}</span>
                        <Badge variant={lead.table === 'audit_requests' ? 'default' : 'secondary'}>
                          {lead.table === 'audit_requests' ? 'Audit' : 'Contact'}
                        </Badge>
                        {lead.seat_count !== undefined && !isAuditSeatCount(lead.seat_count) && (
                          <Badge variant="outline">Outside seat band</Badge>
                        )}
                        {(lead.notification_status === 'failed' ||
                          lead.notification_status === 'pending') && (
                          <Badge variant="destructive">
                            {lead.notification_status === 'failed'
                              ? 'Email to you failed'
                              : 'Email to you not confirmed'}
                          </Badge>
                        )}
                      </div>
                      <p className="break-words text-sm">
                        <a
                          href={`mailto:${lead.email}`}
                          className="text-primary underline underline-offset-2"
                        >
                          {lead.email}
                        </a>
                        , {summaryOf(lead)}
                      </p>
                      <p className="break-words text-sm text-muted-foreground">
                        <time dateTime={lead.submitted_at}>{formatTime(lead.submitted_at)}</time>.
                        Source: {sourceOf(lead)}. CTA: {lead.cta_id ?? 'not recorded'}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <select
                        aria-label={`Stage for ${lead.name}`}
                        value={saving ? changeStage.variables.to : lead.stage}
                        disabled={saving}
                        onChange={(event) =>
                          changeStage.mutate({ lead, to: event.target.value as LeadStage })
                        }
                        className={SELECT}
                      >
                        {LEAD_STAGES.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="ghost"
                        aria-expanded={open}
                        aria-label={`Details for ${lead.name}`}
                        onClick={() => setOpenId(open ? null : lead.id)}
                      >
                        Details
                        <ChevronDown className={cn('transition-transform', open && 'rotate-180')} />
                      </Button>
                    </div>
                  </div>
                  {open && <LeadDetails lead={lead} />}
                </li>
              );
            })}
          </ul>
        )}
        {!isError && leads.length < total && (
          <Button
            variant="outline"
            className="mt-4"
            disabled={isFetching}
            onClick={() => setLimit((current) => current + PAGE_SIZE)}
          >
            Load more
          </Button>
        )}
      </CardContent>
    </Card>
  );
};

export default LeadsManager;
