import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format, formatDistanceToNow } from 'date-fns';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { invokeEdgeFunction } from '@/lib/edge-functions';

/** The assistants in supabase/functions/_shared/ai-citations.ts. */
const ASSISTANTS = {
  chatgpt: 'ChatGPT (OpenAI API)',
  claude: 'Claude API',
  gemini: 'Gemini API',
  perplexity: 'Perplexity API',
  google_ai_overviews: 'Google AI Overviews',
};
type Assistant = keyof typeof ASSISTANTS;
const ASSISTANT_KEYS = Object.keys(ASSISTANTS) as Assistant[];

type Status = 'cited' | 'not_cited' | 'failed' | 'not_configured' | 'not_measurable';

export interface CitationResult {
  id: string;
  run_id: string;
  query_id: string;
  prompt: string;
  assistant: Assistant;
  model: string | null;
  status: Status;
  cited_url: string | null;
  named_unlinked: string[];
  searched: boolean | null;
  error: string | null;
  checked_at: string;
}

interface Run {
  id: string;
  trigger: 'manual' | 'schedule';
  started_at: string;
}

/** What ai_citation_report() returns (20261221001401_ai_citation_checks.sql). */
interface Report {
  runs: Run[];
  results: CitationResult[];
}

interface Progress {
  run_id: string;
  waiting: number;
  answered: number;
  failed: number;
  finished?: boolean;
}

interface Overview {
  assistants: Array<{
    assistant: Assistant;
    state: 'ready' | 'not_configured' | 'not_measurable';
    provider: string | null;
    model: string | null;
    reason: string | null;
  }>;
  questions: number;
  calls: number;
  schedule: { enabled: boolean; last_tick_at: string | null; stale: boolean };
  open_run: Progress | null;
}

/**
 * Citations out of answers, as text. Only cited and not_cited are answers; a
 * set without one has no share, and says why instead of showing 0.
 */
export function citationShare(results: Pick<CitationResult, 'status'>[]): string {
  const count = (status: Status) => results.filter((r) => r.status === status).length;
  const cited = count('cited');
  const answers = cited + count('not_cited');
  const failed = count('failed');
  if (answers > 0) {
    const share = `${cited} of ${answers} (${Math.round((cited / answers) * 100)}%)`;
    return failed > 0 ? `${share}, ${failed} failed` : share;
  }
  if (failed > 0) return 'Failed';
  if (count('not_configured') > 0) return 'Not configured';
  if (count('not_measurable') > 0) return 'Not measurable';
  return 'Not asked';
}

const NAMES: Record<string, string> = {
  ladder: 'the Pipeline Automation Ladder',
  audit: 'the 12-Point CRM Automation Audit',
  site: 'danpearson.net',
};

const REPORT_KEY = ['ai-citation-report'];
const OVERVIEW_KEY = ['ai-citation-overview'];
const day = (iso: string) => format(new Date(iso), 'MMM d, yyyy');

async function citationCheck<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await invokeEdgeFunction<T>('citation-check', { body });
  if (error) throw error;
  return data as T;
}

const Answer = ({ id }: { id: string }) => {
  const [open, setOpen] = useState(false);
  const { data, isError } = useQuery({
    queryKey: ['ai-citation-answer', id],
    enabled: open,
    staleTime: Infinity,
    queryFn: async () => {
      // The generated types predate ai_citation_results.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('ai_citation_results')
        .select('answer, citations')
        .eq('id', id)
        .single();
      if (error) throw error;
      return data as { answer: string; citations: string[] };
    },
  });
  return (
    <div>
      <Button
        variant="link"
        className="h-11 px-0"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide the answer' : 'Read the answer'}
      </Button>
      {open &&
        (isError ? (
          <p className="text-destructive">The answer couldn&apos;t be loaded.</p>
        ) : !data ? (
          <p className="text-muted-foreground">Loading...</p>
        ) : (
          <div className="max-w-[70ch] space-y-3">
            <p className="whitespace-pre-wrap">{data.answer}</p>
            <p className="font-medium">
              {data.citations.length ? 'Pages it cited' : 'It cited no pages.'}
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {data.citations.map((url) => (
                <li key={url} className="break-all">
                  {url}
                </li>
              ))}
            </ul>
          </div>
        ))}
    </div>
  );
};

const ResultLine = ({ result }: { result: CitationResult }) => {
  const answered = result.status === 'cited' || result.status === 'not_cited';
  return (
    <li className="py-3 text-sm">
      <p className="font-medium">
        {ASSISTANTS[result.assistant]}
        {result.model && (
          <span className="font-normal text-muted-foreground"> ({result.model})</span>
        )}
      </p>
      {result.status === 'cited' && (
        <p className="break-all">
          Cited <span>{result.cited_url}</span>
        </p>
      )}
      {result.status === 'not_cited' && (
        <p>
          Not cited.
          {result.searched === false && ' It answered without searching the web.'}
          {result.named_unlinked.length > 0 &&
            ` It named ${result.named_unlinked.map((n) => NAMES[n] ?? n).join(' and ')} without a link.`}
        </p>
      )}
      {!answered && (
        <p>
          {citationShare([result])}: {result.error}
        </p>
      )}
      {answered && <Answer id={result.id} />}
    </li>
  );
};

const Results = ({ report }: { report: Report }) => {
  const [chosen, setChosen] = useState<string | null>(null);
  const run = report.runs.find(({ id }) => id === chosen) ?? report.runs[0];
  const inRun = (id: string) => report.results.filter((r) => r.run_id === id);
  // Newest wording first, so a question keeps one label across runs.
  const questions = new Map<string, string>();
  for (const { id } of report.runs) {
    for (const r of inRun(id)) if (!questions.has(r.query_id)) questions.set(r.query_id, r.prompt);
  }

  return (
    <div className="space-y-8">
      <section aria-label="By assistant">
        <h3 className="mb-2 font-semibold">Answers that cited this site, by assistant</h3>
        <Table className="[&_td]:break-normal [&_th]:break-normal">
          <TableHeader>
            <TableRow>
              <TableHead>Run</TableHead>
              {ASSISTANT_KEYS.map((key) => (
                <TableHead key={key}>{ASSISTANTS[key]}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.runs.map(({ id, started_at }) => (
              <TableRow key={id}>
                <TableCell className="whitespace-nowrap font-medium">{day(started_at)}</TableCell>
                {ASSISTANT_KEYS.map((key) => (
                  <TableCell key={key} className="whitespace-nowrap tabular-nums">
                    {citationShare(inRun(id).filter((r) => r.assistant === key))}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section aria-label="By question">
        <h3 className="mb-2 font-semibold">Assistants that cited this site, by question</h3>
        <Table className="[&_td]:break-normal [&_th]:break-normal">
          <TableHeader>
            <TableRow>
              <TableHead>Question</TableHead>
              {report.runs.map(({ id, started_at }) => (
                <TableHead key={id} className="whitespace-nowrap">
                  {day(started_at)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...questions].map(([queryId, prompt]) => (
              <TableRow key={queryId}>
                <TableCell className="min-w-56 font-medium">{prompt}</TableCell>
                {report.runs.map(({ id }) => (
                  <TableCell key={id} className="whitespace-nowrap tabular-nums">
                    {citationShare(inRun(id).filter((r) => r.query_id === queryId))}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section aria-label="One run in detail">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h3 className="font-semibold">What each assistant said</h3>
          <div>
            <Label htmlFor="citation-run">Run</Label>
            <Select value={run.id} onValueChange={setChosen}>
              <SelectTrigger id="citation-run" className="h-11 w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {report.runs.map(({ id, started_at, trigger }) => (
                  <SelectItem key={id} value={id}>
                    {day(started_at)} ({trigger === 'manual' ? 'by hand' : 'monthly'})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="divide-y border-y">
          {[...questions.keys()].map((queryId) => {
            const results = inRun(run.id).filter((r) => r.query_id === queryId);
            if (results.length === 0) return null;
            return (
              <details key={`${run.id}-${queryId}`}>
                <summary className="min-h-11 cursor-pointer py-3">
                  <span className="font-medium">{results[0].prompt}</span>{' '}
                  <span className="text-sm text-muted-foreground">{citationShare(results)}</span>
                </summary>
                <ul className="divide-y pb-3 pl-4">
                  {ASSISTANT_KEYS.flatMap((key) =>
                    results
                      .filter((r) => r.assistant === key)
                      .map((r) => <ResultLine key={r.id} result={r} />)
                  )}
                </ul>
              </details>
            );
          })}
        </div>
      </section>
    </div>
  );
};

function scheduleText({ enabled, last_tick_at, stale }: Overview['schedule']): string {
  if (!enabled) {
    return 'The monthly run is off. It starts when CITATION_CHECK_ENABLED is set to true on the functions server.';
  }
  if (!stale) return 'The monthly run is on. It is skipped in a month that already had a run.';
  return `The monthly run is on, but the scheduler has not called it ${
    last_tick_at ? `for ${formatDistanceToNow(new Date(last_tick_at))}` : 'yet'
  }, so it won't happen.`;
}

/** Whether AI assistants cite this site, by month, and the button to ask now. */
const AICitations = () => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const overview = useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: () => citationCheck<Overview>({ action: 'overview' }),
  });
  const report = useQuery({
    queryKey: REPORT_KEY,
    queryFn: async () => {
      // The generated types predate 20261221001401_ai_citation_checks.sql.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('ai_citation_report', { p_runs: 12 });
      if (error) throw error;
      return data as Report;
    },
  });

  /** Run steps until the run finishes, the page closes or one fails. */
  const drive = async (first: () => Promise<Progress>) => {
    try {
      let now = await first();
      while (mounted.current && !now.finished) {
        setProgress(now);
        now = await citationCheck<Progress>({ action: 'continue', run_id: now.run_id });
      }
      if (mounted.current && now.finished) {
        toast({
          title: 'Check finished',
          description: `${now.answered} answers, ${now.failed} failed.`,
        });
      }
    } catch (error) {
      toast({
        title: 'The check stopped',
        description: error instanceof Error ? error.message : 'No reason was given.',
        variant: 'destructive',
      });
    } finally {
      setProgress(null);
      queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
      queryClient.invalidateQueries({ queryKey: REPORT_KEY });
    }
  };

  const stop = async (runId: string) => {
    try {
      await citationCheck({ action: 'stop', run_id: runId });
    } catch (error) {
      toast({
        title: "The check couldn't be stopped",
        description: error instanceof Error ? error.message : 'No reason was given.',
        variant: 'destructive',
      });
    }
    queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    queryClient.invalidateQueries({ queryKey: REPORT_KEY });
  };

  const info = overview.data;
  const open = progress ?? info?.open_run ?? null;
  const ready = info?.assistants.filter(({ state }) => state === 'ready') ?? [];

  return (
    <Card>
      <CardHeader className="gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1.5">
          <CardTitle>AI citations</CardTitle>
          <CardDescription className="max-w-[70ch]">
            Whether AI assistants cite danpearson.net when asked the questions in
            content/geo/queries.json. They are asked through their APIs with web search on, and
            those answers can differ from what the consumer apps show, so this is the API&apos;s
            answer.
          </CardDescription>
        </div>
        {info && !open && (
          <Button className="h-11" disabled={info.calls === 0} onClick={() => setConfirming(true)}>
            Run a check now
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-8">
        {overview.isError ? (
          <p role="alert" className="text-destructive">
            The assistants&apos; setup couldn&apos;t be loaded, so a check can&apos;t be started
            from here. Refresh to try again.
          </p>
        ) : !info ? (
          <p className="text-muted-foreground">Loading the setup...</p>
        ) : (
          <div className="space-y-4 text-sm">
            <p className="max-w-[70ch]">{scheduleText(info.schedule)}</p>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
              {info.assistants.map((a) => (
                <div key={a.assistant} className="contents">
                  <dt className="font-medium">{ASSISTANTS[a.assistant]}</dt>
                  <dd className="text-muted-foreground">
                    {a.state === 'ready'
                      ? `Asked with ${a.model}`
                      : `${a.state === 'not_configured' ? 'Not configured' : 'Not measurable'}: ${a.reason}`}
                  </dd>
                </div>
              ))}
            </dl>
            {open && (
              <div className="flex flex-wrap items-center gap-3">
                <p role="status">
                  {progress ? 'Asking now' : 'A check is unfinished'}: {open.answered} answered,{' '}
                  {open.failed} failed, {open.waiting} to go.
                  {progress && ' Keep this page open.'}
                </p>
                {!progress && (
                  <Button
                    variant="outline"
                    className="h-11"
                    onClick={() =>
                      drive(() => citationCheck({ action: 'continue', run_id: open.run_id }))
                    }
                  >
                    Continue
                  </Button>
                )}
                <Button variant="outline" className="h-11" onClick={() => stop(open.run_id)}>
                  Stop
                </Button>
              </div>
            )}
          </div>
        )}

        {report.isError ? (
          <p role="alert" className="text-destructive">
            The results couldn&apos;t be loaded, so this doesn&apos;t mean there are none. Refresh
            to try again.
          </p>
        ) : !report.data ? (
          <p className="text-muted-foreground">Loading results...</p>
        ) : report.data.runs.length === 0 ? (
          <p className="text-muted-foreground">Unmeasured: no check has finished yet.</p>
        ) : (
          <Results report={report.data} />
        )}
      </CardContent>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Make about {info?.calls} paid calls?</AlertDialogTitle>
            <AlertDialogDescription>
              {info?.questions} questions to{' '}
              {ready.map(({ assistant }) => ASSISTANTS[assistant]).join(', ')}. This is an estimate:
              each call also runs web searches, which most providers bill separately, and Claude can
              need more than one call for a long search. This month&apos;s scheduled run is skipped
              after a manual one.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                drive(() => citationCheck({ action: 'start', confirmed_calls: info?.calls }))
              }
            >
              Ask them
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
};

export default AICitations;
