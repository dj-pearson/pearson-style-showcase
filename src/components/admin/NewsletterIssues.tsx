import { useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import { FIELD_NOTES, fieldNoteIssue, type IssueDraft } from '@/lib/field-note-issue';
import { logger } from '@/lib/logger';

interface Issue {
  id: string;
  subject: string;
  body_markdown: string;
  content_hash: string;
  tested_hash: string | null;
  tested_to: string | null;
  status: 'draft' | 'sending' | 'stopped' | 'sent';
  approved_at: string | null;
  last_error: string | null;
  created_at: string;
}

type DeliveryStatus = 'claimed' | 'sent' | 'failed' | 'unknown';

interface DeliveryCount {
  issue_id: string | null;
  nurture_step: string | null;
  status: DeliveryStatus;
  count: number;
}

interface Scheduler {
  /** null when no scheduled run has ever arrived. */
  last_tick_at: string | null;
  stale: boolean;
  /** The most one run will send. */
  batch_size: number;
}

interface Overview {
  enabled: boolean;
  missing: string[];
  counts: DeliveryCount[];
  /** Absent until the newsletter-send that reports it is deployed. */
  scheduler?: Scheduler;
}

/** What one run of an issue did; BatchResult in _shared/newsletter-delivery.ts. */
interface BatchResult {
  sent: number;
  failed: number;
  unknown: number;
  end: 'drained' | 'paused' | 'halted';
  error: string | null;
}

interface Audience {
  double_opt_in: number;
  legacy: number;
}

const ISSUE_COLUMNS =
  'id, subject, body_markdown, content_hash, tested_hash, tested_to, status, approved_at, last_error, created_at';
const ISSUES_KEY = ['newsletter-issues'];
const OVERVIEW_KEY = ['newsletter-send-overview'];

// The generated types predate newsletter_issues, so it is queried untyped and
// rows are cast to Issue.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const issuesTable = () => (supabase as any).from('newsletter_issues');

/** Call newsletter-send, throwing its message so it can be shown as it is. */
async function newsletterSend<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await invokeEdgeFunction<T>('newsletter-send', { body });
  if (error) throw error;
  return data as T;
}

const isTested = (issue: Issue) => issue.tested_hash === issue.content_hash;
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

function deliveryText(counts: DeliveryCount[]): string {
  const of = (status: DeliveryStatus) =>
    counts.filter((c) => c.status === status).reduce((n, c) => n + Number(c.count), 0);
  const parts = [`${of('sent')} sent`];
  if (of('failed')) parts.push(`${of('failed')} refused`);
  if (of('unknown')) parts.push(`${of('unknown')} unknown`);
  if (of('claimed')) parts.push(`${of('claimed')} in progress`);
  return parts.join(', ');
}

const schedulerRuns = (overview?: Overview) =>
  Boolean(overview?.scheduler && !overview.scheduler.stale);

/** Why the scheduler can't be relied on, or null when it has run lately. */
function schedulerProblem({ scheduler }: Overview): string | null {
  if (scheduler && !scheduler.stale) return null;
  const last = scheduler?.last_tick_at;
  return `Unavailable - scheduler has not run (${
    last
      ? `last run ${formatDistanceToNow(new Date(last), { addSuffix: true })}`
      : 'no run recorded'
  }).`;
}

/** The outcome of a run in words. A 200 only means the run finished. */
function batchToast(result: BatchResult | null, scheduled: boolean) {
  // The issue was stopped before the run picked anyone up.
  if (!result) return { title: 'Nothing was sent', description: 'The issue is no longer sending.' };
  const parts = [`${result.sent} sent`];
  if (result.failed) parts.push(`${result.failed} refused`);
  if (result.unknown) parts.push(`${result.unknown} unknown`);
  const tally = parts.join(', ');

  if (result.end === 'halted') {
    return {
      title: 'Sending stopped',
      description: `${tally}. ${result.error ?? 'No reason was given.'}`,
      variant: 'destructive' as const,
    };
  }
  const next =
    result.end === 'drained'
      ? 'Nobody is left to send to.'
      : scheduled
        ? 'The rest goes out in batches every five minutes.'
        : 'The scheduler has not run, so the rest waits until you press "Send next batch now".';
  return {
    title: result.end === 'drained' ? 'Batch finished' : 'Sending started',
    description: [`${tally}.`, result.error && `Last problem: ${result.error}.`, next]
      .filter(Boolean)
      .join(' '),
    ...(result.error && { variant: 'destructive' as const }),
  };
}

interface EditorProps {
  issue: Issue | null;
  /** Text to start a new issue from. */
  start?: IssueDraft;
  onDone: (issue: Issue | null) => void;
}

const IssueEditor = ({ issue, start, onDone }: EditorProps) => {
  const [subject, setSubject] = useState(issue?.subject ?? start?.subject ?? '');
  const [body, setBody] = useState(issue?.body_markdown ?? start?.body_markdown ?? '');
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const save = useMutation({
    mutationFn: async () => {
      const values = { subject: subject.trim(), body_markdown: body.trim() };
      const query = issue
        ? issuesTable().update(values).eq('id', issue.id)
        : issuesTable().insert(values);
      const { data, error } = await query.select(ISSUE_COLUMNS).single();
      if (error) throw error;
      return data as Issue;
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ISSUES_KEY });
      toast({ title: 'Draft saved' });
      onDone(saved);
    },
    onError: (error) => {
      logger.error('Saving newsletter issue failed:', error);
      toast({
        title: 'Draft not saved',
        description: 'Your text is still here. Try again.',
        variant: 'destructive',
      });
    },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="issue-subject">Subject</Label>
        <Input
          id="issue-subject"
          value={subject}
          maxLength={200}
          onChange={(e) => setSubject(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="issue-body">Body</Label>
        <Textarea
          id="issue-body"
          value={body}
          rows={16}
          maxLength={100000}
          onChange={(e) => setBody(e.target.value)}
          aria-describedby="issue-body-hint"
        />
        <p id="issue-body-hint" className="text-xs text-muted-foreground">
          Markdown: # headings, - lists, **bold**, *italic* and [links](https://...). Images, tables
          and HTML show up as plain text. The unsubscribe link and postal address are added for you.
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending || !subject.trim() || !body.trim()}>
          {save.isPending ? 'Saving...' : 'Save draft'}
        </Button>
        <Button type="button" variant="outline" onClick={() => onDone(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );
};

interface SendDialogProps {
  issue: Issue;
  overview: Overview;
  onClose: () => void;
}

const SendDialog = ({ issue, overview, onClose }: SendDialogProps) => {
  const [includeLegacy, setIncludeLegacy] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const audience = useQuery({
    queryKey: ['newsletter-audience', issue.id],
    queryFn: () => newsletterSend<Audience>({ action: 'audience', issue_id: issue.id }),
    // The number being approved has to be the current one.
    staleTime: 0,
    gcTime: 0,
  });
  const count = audience.data
    ? audience.data.double_opt_in + (includeLegacy ? audience.data.legacy : 0)
    : null;

  const scheduled = schedulerRuns(overview);
  const batchSize = overview.scheduler?.batch_size;
  const needsMore = count !== null && batchSize !== undefined && count > batchSize;

  const start = useMutation({
    mutationFn: () =>
      newsletterSend<BatchResult | null>({
        action: 'start',
        issue_id: issue.id,
        content_hash: issue.content_hash,
        confirmed_count: count,
        include_legacy: includeLegacy,
      }),
    onSuccess: (result) => {
      toast(batchToast(result, scheduled));
      onClose();
    },
    onError: () => audience.refetch(),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ISSUES_KEY });
      queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
  });

  return (
    <AlertDialog open onOpenChange={(open) => !open && !start.isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {count === null ? 'Send this issue?' : `Send this issue to ${people(count)}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            &quot;{issue.subject}&quot; will be emailed to confirmed subscribers who have not
            unsubscribed or already received it. It can be stopped part way, but not recalled.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {audience.isError ? (
          <p role="alert" className="text-sm text-destructive">
            The recipient count could not be loaded, so this can&apos;t be sent yet.
          </p>
        ) : !audience.data ? (
          <p className="text-sm text-muted-foreground">Counting recipients...</p>
        ) : (
          <div className="space-y-3 text-sm">
            <p>{people(audience.data.double_opt_in)} clicked the confirmation link.</p>
            {audience.data.legacy > 0 && (
              <div className="flex items-start gap-2">
                <Checkbox
                  id="include-legacy"
                  className="mt-0.5"
                  checked={includeLegacy}
                  onCheckedChange={(checked) => setIncludeLegacy(checked === true)}
                  disabled={start.isPending}
                />
                <Label htmlFor="include-legacy" className="font-normal leading-normal">
                  Also send to {people(audience.data.legacy)} who joined before confirmation links
                  existed. They used the signup form but never clicked a link.
                </Label>
              </div>
            )}
          </div>
        )}

        {scheduled
          ? needsMore && (
              <p className="text-sm text-muted-foreground">
                This takes more than one batch. Up to {batchSize} go out now and the rest every five
                minutes.
              </p>
            )
          : Boolean(count) && (
              <p role="alert" className="text-sm text-destructive">
                {schedulerProblem(overview)} Only the first batch goes out now
                {batchSize !== undefined && ` (up to ${batchSize})`}. Anyone left waits until you
                press &quot;Send next batch now&quot;.
              </p>
            )}

        {start.isError && (
          <p role="alert" className="text-sm text-destructive">
            {start.error.message}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={start.isPending}>Cancel</AlertDialogCancel>
          <Button
            onClick={() => start.mutate()}
            disabled={!count || audience.isFetching || audience.isError || start.isPending}
          >
            {start.isPending ? 'Starting...' : count === null ? 'Send' : `Send to ${people(count)}`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

const NewsletterIssues = () => {
  const [editing, setEditing] = useState<Issue | 'new' | null>(null);
  const [start, setStart] = useState<IssueDraft>();
  const [confirming, setConfirming] = useState<Issue | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const issuesQuery = useQuery({
    queryKey: ISSUES_KEY,
    queryFn: async () => {
      const { data, error } = await issuesTable()
        .select(ISSUE_COLUMNS)
        .order('created_at', { ascending: false })
        .range(0, 49);
      if (error) throw error;
      return (data ?? []) as Issue[];
    },
    refetchInterval: (query) =>
      query.state.data?.some((i) => i.status === 'sending') ? 30_000 : false,
  });
  const issues = issuesQuery.data ?? [];
  const anySending = issues.some((i) => i.status === 'sending');

  const overviewQuery = useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: () => newsletterSend<Overview>({ action: 'overview' }),
    refetchInterval: anySending ? 30_000 : false,
  });
  const overview = overviewQuery.data;
  const canSend = Boolean(overview?.enabled && overview.missing.length === 0);

  const act = useMutation({
    mutationFn: ({ issue, action }: { issue: Issue; action: 'test' | 'stop' | 'continue' }) =>
      newsletterSend<unknown>({ action, issue_id: issue.id }),
    onSuccess: (data, { action }) => {
      if (action === 'test') {
        toast({ title: 'Test sent', description: `Check ${(data as { to: string }).to}.` });
      } else if (action === 'continue') {
        toast(batchToast(data as BatchResult | null, schedulerRuns(overview)));
      }
    },
    onError: (error) => toast({ title: error.message, variant: 'destructive' }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ISSUES_KEY });
      queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
  });
  const busy = (issue: Issue) => act.isPending && act.variables?.issue.id === issue.id;

  const remove = useMutation({
    mutationFn: async (issue: Issue) => {
      const { error } = await issuesTable().delete().eq('id', issue.id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ISSUES_KEY }),
    onError: (error) => {
      logger.error('Deleting newsletter draft failed:', error);
      toast({ title: 'Draft not deleted', variant: 'destructive' });
    },
  });

  const startFrom = useMutation({
    mutationFn: fieldNoteIssue,
    onSuccess: (draft) => {
      setStart(draft);
      setEditing('new');
    },
    onError: (error) => {
      logger.error('Loading a field note failed:', error);
      toast({ title: 'Field note not loaded', variant: 'destructive' });
    },
  });

  const nurture = overview?.counts.filter((c) => c.nurture_step) ?? [];
  const anyUnknown = overview?.counts.some((c) => c.status === 'unknown');

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
          <div>
            <CardTitle>Issues</CardTitle>
            <CardDescription>
              Write a draft, send yourself a test, then send it to the list.
            </CardDescription>
          </div>
          {!editing && (
            <div className="flex flex-wrap items-center gap-2">
              {FIELD_NOTES.length > 0 && (
                <select
                  aria-label="Start from a field note"
                  className="h-10 max-w-full rounded-md border border-input bg-background px-3 text-sm"
                  value=""
                  onChange={(e) => startFrom.mutate(e.target.value)}
                  disabled={startFrom.isPending}
                >
                  <option value="">Start from a field note</option>
                  {FIELD_NOTES.map(({ slug, title }) => (
                    <option key={slug} value={slug}>
                      {title}
                    </option>
                  ))}
                </select>
              )}
              <Button
                onClick={() => {
                  setStart(undefined);
                  setEditing('new');
                }}
              >
                New issue
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {overviewQuery.isError ? (
          <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">
            Sending status unavailable: {overviewQuery.error.message}
          </p>
        ) : (
          overview &&
          !canSend && (
            <p role="status" className="rounded-lg border p-3 text-sm">
              {overview.enabled
                ? 'Sending is on but nothing goes out yet.'
                : 'Sending is off, so no issue, test or nurture email goes out. To turn it on, set NEWSLETTER_SEND_ENABLED to true on the edge functions server.'}
              {overview.missing.length > 0 && ` Still to be set: ${overview.missing.join(', ')}.`}
            </p>
          )
        )}

        {overview && !schedulerRuns(overview) && (
          <p role="status" className="rounded-lg border p-3 text-sm">
            {schedulerProblem(overview)} Large issues stop after one batch and nurture emails wait
            until it does. Check that pg_cron and pg_net are installed and
            app.settings.functions_url and service_role_key are set on the database.
          </p>
        )}

        {editing ? (
          <IssueEditor
            key={editing === 'new' ? 'new' : editing.id}
            issue={editing === 'new' ? null : editing}
            start={start}
            onDone={() => setEditing(null)}
          />
        ) : issuesQuery.isError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-lg border border-destructive/40 p-3 text-sm"
          >
            <span>Issues could not be loaded.</span>
            <Button variant="outline" size="sm" onClick={() => issuesQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : issuesQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading issues...</p>
        ) : issues.length === 0 ? (
          <p className="text-sm text-muted-foreground">No issues yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {issues.map((issue) => {
              const counts = overview?.counts.filter((c) => c.issue_id === issue.id) ?? [];
              return (
                <li key={issue.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{issue.subject}</span>
                    <Badge variant={issue.status === 'sent' ? 'default' : 'outline'}>
                      {issue.status === 'draft' && isTested(issue) ? 'draft, tested' : issue.status}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {issue.status === 'draft'
                      ? isTested(issue)
                        ? `This version was tested to ${issue.tested_to}.`
                        : issue.tested_hash
                          ? 'Edited since the last test, so it needs another.'
                          : 'Not tested yet.'
                      : overview
                        ? deliveryText(counts)
                        : 'Delivery counts unavailable'}
                    {issue.approved_at &&
                      `. Started ${new Date(issue.approved_at).toLocaleString()}`}
                  </p>
                  {issue.last_error && (
                    <p className="text-sm text-destructive">Last problem: {issue.last_error}</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {issue.status === 'draft' && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => setEditing(issue)}>
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!canSend || busy(issue)}
                          onClick={() => act.mutate({ issue, action: 'test' })}
                        >
                          {busy(issue) ? 'Sending test...' : 'Send me a test'}
                        </Button>
                      </>
                    )}
                    {(issue.status === 'draft' || issue.status === 'stopped') && (
                      <Button
                        size="sm"
                        disabled={!canSend || !isTested(issue)}
                        onClick={() => setConfirming(issue)}
                      >
                        {issue.status === 'draft' ? 'Send to list' : 'Resume'}
                      </Button>
                    )}
                    {issue.status === 'sending' && (
                      <>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => act.mutate({ issue, action: 'stop' })}
                        >
                          Stop
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!canSend || busy(issue)}
                          onClick={() => act.mutate({ issue, action: 'continue' })}
                        >
                          Send next batch now
                        </Button>
                      </>
                    )}
                    {issue.status === 'draft' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={remove.isPending}
                        onClick={() => {
                          if (window.confirm(`Delete the draft "${issue.subject}"?`)) {
                            remove.mutate(issue);
                          }
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {overview && (
          <p className="text-sm text-muted-foreground">
            Nurture sequence: {nurture.length ? deliveryText(nurture) : 'none sent yet'}.
          </p>
        )}
        {anyUnknown && (
          <p className="text-sm text-muted-foreground">
            Unknown means no answer came back, so the email may or may not have arrived. Those are
            never retried; the Resend log has the answer.
          </p>
        )}
      </CardContent>
      {confirming && overview && (
        <SendDialog issue={confirming} overview={overview} onClose={() => setConfirming(null)} />
      )}
    </Card>
  );
};

export default NewsletterIssues;
