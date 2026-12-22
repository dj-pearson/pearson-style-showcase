import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { invokeEdgeFunction } from '@/lib/edge-functions';
import { cn } from '@/lib/utils';
import {
  answeredChecks,
  blockingTerms,
  CITATIONS,
  MAX_TEXT,
  reviewNotes,
  type Dropped,
  type TriageContent,
} from '../../../supabase/functions/_shared/audit-triage.ts';
import {
  parseAnswers,
  RUNGS,
  scoreAnswers,
  type ScorecardAnswers,
} from '../../../supabase/functions/_shared/scorecard.ts';
import { findVoiceBans } from '../../../supabase/functions/_shared/voice-bans.ts';

interface Draft {
  id: string;
  report_request_id: string;
  status: 'draft' | 'approved' | 'sent';
  content: TriageContent;
  dropped: Dropped[];
  version: number;
  provider: string;
  model: string;
  last_error: string | null;
  sent_at: string | null;
}

interface Request {
  id: string;
  result_id: string;
  email: string;
  created_at: string;
  crm_audit_results: { answers: unknown } | null;
}

interface Item extends Request {
  answers: ScorecardAnswers | null;
  draft: Draft | null;
}

const QUERY_KEY = ['audit-triage'];
/** Requests are deleted after 90 days, so this is not a page of a long list. */
const LIMIT = 200;
/** Named, because audit_triage_drafts is a second path between the two tables. */
const ANSWERS = 'crm_audit_results!crm_audit_report_requests_result_id_fkey(answers)';

// The generated types predate 20261221001301_audit_triage_drafts.sql, so these
// tables are queried untyped and rows are cast.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: string) => supabase.from(name as any) as any;

/** Everyone who asked, once per address and result, as the function counts them. */
async function fetchItems(): Promise<{ items: Item[]; more: boolean }> {
  const [requests, drafts] = await Promise.all([
    table('crm_audit_report_requests')
      .select(`id, result_id, email, created_at, ${ANSWERS}`)
      .not('triage_consent', 'is', null)
      .neq('status', 'failed')
      .order('created_at', { ascending: false })
      .limit(LIMIT),
    table('audit_triage_drafts').select('*').order('created_at', { ascending: false }).limit(LIMIT),
  ]);
  if (requests.error) throw requests.error;
  if (drafts.error) throw drafts.error;
  const byRequest = new Map((drafts.data as Draft[]).map((d) => [d.report_request_id, d]));
  const first = new Map<string, Item>();
  // Newest first, so the last one written per key is the earliest request.
  for (const request of requests.data as Request[]) {
    first.set(`${request.result_id} ${request.email}`, {
      ...request,
      answers: parseAnswers(request.crm_audit_results?.answers),
      draft: byRequest.get(request.id) ?? null,
    });
  }
  return { items: [...first.values()], more: requests.data.length === LIMIT };
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await invokeEdgeFunction<T>('generate-audit-triage', { body });
  if (error) throw error;
  return data as T;
}

/** The text with every banned term marked. */
export const Highlighted = ({ text }: { text: string }) => {
  const hits = findVoiceBans(text);
  return (
    <p className="whitespace-pre-wrap break-words text-sm">
      {hits.map((hit, index) => (
        <span key={hit.start}>
          {text.slice(hits[index - 1]?.end ?? 0, hit.start)}
          <mark
            className={cn(
              'rounded px-0.5 text-foreground',
              hit.blocks ? 'bg-destructive/30 font-semibold' : 'bg-yellow-500/30'
            )}
          >
            {text.slice(hit.start, hit.end)}
          </mark>
        </span>
      ))}
      {text.slice(hits.at(-1)?.end ?? 0)}
    </p>
  );
};

const TextField = ({
  id,
  label,
  value,
  onChange,
  onRemove,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onRemove?: () => void;
}) => (
  <div className="space-y-2">
    <div className="flex items-end justify-between gap-2">
      <Label htmlFor={id}>{label}</Label>
      {onRemove && (
        <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
          Remove<span className="sr-only"> {label}</span>
        </Button>
      )}
    </div>
    <Textarea
      id={id}
      value={value}
      rows={4}
      maxLength={MAX_TEXT}
      onChange={(event) => onChange(event.target.value)}
    />
    {findVoiceBans(value).length > 0 && (
      <div className="rounded-md border border-border p-3">
        <p className="mb-1 text-xs text-muted-foreground">Banned terms marked</p>
        <Highlighted text={value} />
      </div>
    )}
  </div>
);

const Answers = ({ answers }: { answers: ScorecardAnswers }) => {
  const { rung, reason } = scoreAnswers(answers);
  return (
    <div className="space-y-3 text-sm">
      <h4 className="text-base font-semibold">
        Rung {rung}: {RUNGS[rung].name}
      </h4>
      <p className="text-muted-foreground">{reason}</p>
      <dl className="space-y-3">
        {answeredChecks(answers).map((check) => (
          <div key={check.id}>
            <dt className="text-muted-foreground">
              {check.group}: {check.name}
            </dt>
            <dd>
              {check.answer}
              {check.isTop && ' (top answer)'}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
};

const Editor = ({
  item,
  draft,
  answers,
}: {
  item: Item;
  draft: Draft;
  answers: ScorecardAnswers;
}) => {
  const [content, setContent] = useState(draft.content);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const reload = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const act = useMutation({
    mutationFn: (action: 'save' | 'approve' | 'discard') =>
      call<{ status?: string; error?: string | null }>({
        action,
        draft_id: draft.id,
        ...(action !== 'discard' && { version: draft.version, content }),
      }),
    onSuccess: async (result, action) => {
      await reload();
      if (action === 'approve') {
        toast(
          result.status === 'sent'
            ? { title: `Sent to ${item.email}` }
            : {
                title: 'Not confirmed as sent',
                description: result.error ?? undefined,
                variant: 'destructive',
              }
        );
      } else toast({ title: action === 'save' ? 'Draft saved' : 'Draft discarded' });
    },
    onError: (error) =>
      toast({ title: 'That did not work', description: error.message, variant: 'destructive' }),
  });

  const blocked = blockingTerms(content);
  const notes = reviewNotes(content, answers);
  const empty = content.findings.length === 0 && !content.note.trim();
  const setFinding = (index: number, text: string) =>
    setContent({
      ...content,
      findings: content.findings.map((f, i) => (i === index ? { ...f, text } : f)),
    });

  return (
    <div className="space-y-4">
      {draft.last_error && (
        <p role="alert" className="text-sm text-destructive">
          {draft.last_error}
        </p>
      )}
      <TextField
        id={`${draft.id}-note`}
        label="Your note, printed first (optional)"
        value={content.note}
        onChange={(note) => setContent({ ...content, note })}
      />
      {content.findings.map(({ cite, text }, index) => (
        <TextField
          key={cite}
          id={`${draft.id}-${cite}`}
          label={CITATIONS.get(cite) ?? cite}
          value={text}
          onChange={(value) => setFinding(index, value)}
          onRemove={() =>
            setContent({ ...content, findings: content.findings.filter((_, i) => i !== index) })
          }
        />
      ))}
      {content.findings.length === 0 && (
        <p className="text-sm text-muted-foreground">No finding is left.</p>
      )}
      {content.firstFix && (
        <TextField
          id={`${draft.id}-fix`}
          label={`First fix (${CITATIONS.get(content.firstFix.cite)})`}
          value={content.firstFix.text}
          onChange={(text) => setContent({ ...content, firstFix: { ...content.firstFix!, text } })}
        />
      )}
      {draft.dropped.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-2">
            {draft.dropped.length} removed from the model&apos;s answer
          </summary>
          <ul className="space-y-2">
            {draft.dropped.map(({ text, cite, reason }, index) => (
              <li key={index}>
                {text || '(no text)'}{' '}
                <span className="text-muted-foreground">
                  ({reason}
                  {cite && `: ${cite}`})
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {notes.map((note) => (
        <p key={note} className="text-sm">
          {note}
        </p>
      ))}
      {blocked.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          Take out before sending: {blocked.join(', ')}.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Drafted by {draft.provider} {draft.model}. Approving emails it to {item.email} straight
        away, and it can&apos;t be recalled.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => act.mutate('approve')}
          disabled={act.isPending || blocked.length > 0 || empty}
        >
          Approve and send
        </Button>
        <Button variant="outline" onClick={() => act.mutate('save')} disabled={act.isPending}>
          Save draft
        </Button>
        <Button variant="ghost" onClick={() => act.mutate('discard')} disabled={act.isPending}>
          Discard
        </Button>
      </div>
    </div>
  );
};

const STATE = {
  waiting: 'Waiting for a draft',
  draft: 'To review',
  approved: 'Approved, delivery unknown',
  sent: 'Sent',
} as const;

const stateOf = (item: Item): keyof typeof STATE => item.draft?.status ?? 'waiting';
const ORDER = ['draft', 'waiting', 'approved', 'sent'];

const ItemRow = ({ item }: { item: Item }) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const state = stateOf(item);
  const [open, setOpen] = useState(state === 'draft');

  const request = useMutation({
    mutationFn: (action: 'generate' | 'decline') =>
      call(
        action === 'generate'
          ? { action, result_id: item.result_id }
          : { action, request_id: item.id }
      ),
    onSuccess: async (_, action) => {
      if (action === 'generate') setOpen(true);
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (error) =>
      toast({ title: 'That did not work', description: error.message, variant: 'destructive' }),
  });

  return (
    <li className="space-y-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium">{item.email}</p>
          <p className="text-sm text-muted-foreground">
            Asked {format(new Date(item.created_at), 'MMM d, yyyy, h:mm a')}
          </p>
        </div>
        <Badge variant={state === 'draft' ? 'default' : 'secondary'}>{STATE[state]}</Badge>
        {state === 'waiting' && item.answers && (
          <Button size="sm" onClick={() => request.mutate('generate')} disabled={request.isPending}>
            {request.isPending ? 'Working...' : 'Draft it'}
          </Button>
        )}
        {(state === 'waiting' || state === 'draft') && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => request.mutate('decline')}
            disabled={request.isPending}
          >
            Don&apos;t send one
          </Button>
        )}
        <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Open'}
        </Button>
      </div>
      {open &&
        (item.answers ? (
          <div className="grid gap-8 lg:grid-cols-2">
            <Answers answers={item.answers} />
            {item.draft?.status === 'draft' ? (
              // A new version means a saved edit: start again from what is stored.
              <Editor
                key={`${item.draft.id} ${item.draft.version}`}
                item={item}
                draft={item.draft}
                answers={item.answers}
              />
            ) : item.draft ? (
              <div className="space-y-3 text-sm">
                {item.draft.status === 'approved' && (
                  <p role="alert" className="text-destructive">
                    {item.draft.last_error ?? 'Nothing was recorded after it was approved.'} It
                    won&apos;t be sent again. Look it up in Resend.
                  </p>
                )}
                {[
                  item.draft.content.note,
                  ...item.draft.content.findings.map(
                    ({ cite, text }) => `${CITATIONS.get(cite) ?? cite}: ${text}`
                  ),
                  item.draft.content.firstFix && `First fix: ${item.draft.content.firstFix.text}`,
                ]
                  .filter(Boolean)
                  .map((text, index) => (
                    <p key={index} className="whitespace-pre-wrap">
                      {text}
                    </p>
                  ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No draft yet.</p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Unavailable - these answers no longer fit the current scorecard.
          </p>
        ))}
    </li>
  );
};

/**
 * Written reads of scorecard results, for people who ticked the box for one.
 * Nothing is emailed until "Approve and send"; see generate-audit-triage.
 */
const AuditTriage = () => {
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: fetchItems,
  });
  const items = [...(data?.items ?? [])].sort(
    (a, b) => ORDER.indexOf(stateOf(a)) - ORDER.indexOf(stateOf(b))
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle>Written reads</CardTitle>
            <CardDescription>
              Scorecard visitors who asked for one. Each is deleted 90 days after they asked.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh written reads"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} aria-hidden="true" />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isError ? (
          <p role="alert" className="text-destructive">
            The requests couldn&apos;t be loaded, so this doesn&apos;t mean there are none.
          </p>
        ) : isLoading ? (
          <p className="text-muted-foreground">Loading requests...</p>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground">Nobody has asked for one in the last 90 days.</p>
        ) : (
          <>
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <ItemRow key={item.id} item={item} />
              ))}
            </ul>
            {data?.more && (
              <p className="text-sm text-muted-foreground">
                Only the newest {LIMIT} requests are shown. There may be older ones.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
};

export default AuditTriage;
