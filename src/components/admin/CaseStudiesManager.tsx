import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useConfirm } from '@/hooks/useConfirm';
import { supabase } from '@/integrations/supabase/client';
import {
  METRIC_LABELS,
  publishProblems,
  VERTICALS,
  type CaseStudyMetric,
  type CaseStudyRow,
  type MetricLabel,
} from '@/lib/case-studies';
import { PIPELINE_AUTOMATION_LADDER } from '@/lib/crm-automation';
import { logger } from '@/lib/logger';
import { validateUrl } from '@/lib/security';

const STATUSES = ['draft', 'published', 'archived'] as const;
type Status = (typeof STATUSES)[number];

interface AdminRow extends CaseStudyRow {
  status: Status;
  display_order: number | null;
  results: string[] | null;
}

interface MetricForm extends Omit<CaseStudyMetric, 'value'> {
  value: string;
}

interface Form {
  id: string | null;
  title: string;
  slug: string;
  category: string;
  description: string;
  challenge: string;
  solution: string;
  technologies: string;
  link: string;
  vertical: string;
  rungBefore: string;
  rungAfter: string;
  clientNamed: boolean;
  clientName: string;
  clientDescriptor: string;
  metrics: MetricForm[];
  displayOrder: string;
  status: Status;
}

const EMPTY_METRIC: MetricForm = {
  name: '',
  value: '',
  unit: '',
  period: '',
  label: 'measured',
  provenance: '',
};

const EMPTY: Form = {
  id: null,
  title: '',
  slug: '',
  category: 'CRM automation',
  description: '',
  challenge: '',
  solution: '',
  technologies: '',
  link: '',
  vertical: '',
  rungBefore: '',
  rungAfter: '',
  clientNamed: false,
  clientName: '',
  clientDescriptor: '',
  metrics: [],
  displayOrder: '0',
  status: 'draft',
};

const LABEL_TEXT: Record<MetricLabel, string> = {
  measured: 'Measured',
  floor: 'Floor (at least this much)',
  unmeasured: 'Not measured',
};

const FIELD =
  'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// The generated types predate case_studies, so it is queried untyped and rows
// are cast.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = () => supabase.from('case_studies' as any) as any;

function toForm(row: AdminRow): Form {
  const metrics = Array.isArray(row.metrics) ? (row.metrics as Partial<CaseStudyMetric>[]) : [];
  return {
    id: row.id,
    title: row.title,
    slug: row.slug ?? '',
    category: row.category ?? '',
    description: row.description,
    challenge: row.challenge ?? '',
    solution: row.solution ?? '',
    technologies: (row.technologies ?? []).join(', '),
    link: row.link ?? '',
    vertical: row.vertical ?? '',
    rungBefore: row.ladder_rung_before?.toString() ?? '',
    rungAfter: row.ladder_rung_after?.toString() ?? '',
    clientNamed: row.client_named === true,
    clientName: row.client_name ?? '',
    clientDescriptor: row.client_descriptor ?? '',
    metrics: metrics.map((metric) => ({
      ...EMPTY_METRIC,
      ...metric,
      value: metric.value?.toString() ?? '',
    })),
    displayOrder: String(row.display_order ?? 0),
    status: row.status,
  };
}

const orNull = (text: string) => text.trim() || null;
const toNumber = (text: string) => (text.trim() === '' ? null : Number(text));

/** The columns to write. The client's name is only included once they agreed to it. */
function toRow(form: Form) {
  return {
    title: form.title.trim(),
    slug: orNull(form.slug),
    category: form.category.trim(),
    description: form.description.trim(),
    challenge: orNull(form.challenge),
    solution: orNull(form.solution),
    technologies: form.technologies
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    link: validateUrl(form.link),
    vertical: orNull(form.vertical),
    ladder_rung_before: toNumber(form.rungBefore),
    ladder_rung_after: toNumber(form.rungAfter),
    client_named: form.clientNamed,
    client_name: form.clientNamed ? orNull(form.clientName) : null,
    client_descriptor: orNull(form.clientDescriptor),
    metrics: form.metrics.map((metric): CaseStudyMetric => ({
      name: metric.name.trim(),
      value: metric.label === 'unmeasured' ? null : toNumber(metric.value),
      unit: metric.unit.trim(),
      period: metric.period.trim(),
      label: metric.label,
      provenance: metric.provenance.trim(),
    })),
    display_order: toNumber(form.displayOrder) ?? 0,
    status: form.status,
  };
}

const CaseStudiesManager = () => {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form | null>(null);
  const [problems, setProblems] = useState<string[]>([]);

  const {
    data: rows = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['case-studies-admin'],
    queryFn: async () => {
      const { data, error: readError } = await table()
        .select('*')
        .order('display_order', { ascending: true });
      if (readError) throw readError;
      return data as AdminRow[];
    },
  });

  const done = (message: string) => {
    queryClient.invalidateQueries({ queryKey: ['case-studies-admin'] });
    queryClient.invalidateQueries({ queryKey: ['case-studies'] });
    toast.success(message);
    setForm(null);
  };
  const failed = (action: string) => (cause: Error) => {
    logger.error(`Failed to ${action} case study:`, cause);
    toast.error(`Could not ${action} the case study: ${cause.message}`);
  };

  const save = useMutation({
    mutationFn: async ({ id, row }: { id: string | null; row: ReturnType<typeof toRow> }) => {
      const query = id ? table().update(row).eq('id', id) : table().insert([row]);
      // Row-level security turns a refused update into zero rows, not an error.
      const { data, error: writeError } = await query.select('id');
      if (writeError) throw writeError;
      if (!data?.length) throw new Error('nothing was saved. Sign in with two-factor and retry.');
    },
    onSuccess: () => done('Case study saved'),
    onError: failed('save'),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error: deleteError } = await table().delete().eq('id', id);
      if (deleteError) throw deleteError;
    },
    onSuccess: () => done('Case study deleted'),
    onError: failed('delete'),
  });

  const open = (next: Form) => {
    setProblems([]);
    setForm(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    const row = toRow(form);
    const found =
      row.status === 'published' ? publishProblems({ id: '', ...row }, form.clientName) : [];
    setProblems(found);
    if (found.length === 0) save.mutate({ id: form.id, row });
  };

  const handleDelete = async (row: AdminRow) => {
    const ok = await confirm({
      title: `Delete "${row.title}"?`,
      description: 'Its page comes off the site. This cannot be undone.',
      confirmLabel: 'Delete case study',
      destructive: true,
    });
    if (ok) remove.mutate(row.id);
  };

  if (form) {
    const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
    const setMetric = (index: number, patch: Partial<MetricForm>) =>
      set({ metrics: form.metrics.map((m, i) => (i === index ? { ...m, ...patch } : m)) });
    const text = (
      key: 'title' | 'slug' | 'category' | 'technologies' | 'link' | 'displayOrder'
    ) => ({
      value: form[key],
      onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }),
    });
    const oldResults = rows.find((row) => row.id === form.id)?.results ?? [];

    return (
      <Card>
        <CardHeader>
          <CardTitle>{form.id ? 'Edit case study' : 'New case study'}</CardTitle>
          <CardDescription>
            A draft can be incomplete. Publishing needs a source for every figure.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="max-w-3xl space-y-8">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Title">
                <Input {...text('title')} required />
              </Field>
              <Field label="URL slug" hint="The page is /case-studies/ followed by this.">
                <Input {...text('slug')} pattern="[a-z0-9]+(-[a-z0-9]+)*" />
              </Field>
              <Field label="Category">
                <Input {...text('category')} required />
              </Field>
              <Field label="Vertical" hint="Links the case study to that vertical's article.">
                <select
                  className={FIELD}
                  value={form.vertical}
                  onChange={(e) => set({ vertical: e.target.value })}
                >
                  <option value="">Not set</option>
                  {VERTICALS.map((vertical) => (
                    <option key={vertical.id} value={vertical.id}>
                      {vertical.label}
                    </option>
                  ))}
                </select>
              </Field>
              <RungField
                label="Ladder rung before"
                value={form.rungBefore}
                onChange={(rungBefore) => set({ rungBefore })}
              />
              <RungField
                label="Ladder rung after"
                value={form.rungAfter}
                onChange={(rungAfter) => set({ rungAfter })}
              />
            </div>

            <fieldset className="space-y-4">
              <legend className="mb-3 text-base font-semibold">Client</legend>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={form.clientNamed}
                  onChange={(e) => set({ clientNamed: e.target.checked })}
                />
                The client agreed to be named
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Client name"
                  hint={
                    form.clientNamed
                      ? 'Shown on the page.'
                      : 'Not saved. Used to check that the text below does not name them.'
                  }
                >
                  <Input
                    value={form.clientName}
                    onChange={(e) => set({ clientName: e.target.value })}
                  />
                </Field>
                <Field label="Description without the name" hint="Like 'a 30-person HVAC company'.">
                  <Input
                    value={form.clientDescriptor}
                    onChange={(e) => set({ clientDescriptor: e.target.value })}
                  />
                </Field>
              </div>
            </fieldset>

            <div className="space-y-4">
              <Field label="Summary">
                <Textarea
                  rows={3}
                  required
                  value={form.description}
                  onChange={(e) => set({ description: e.target.value })}
                />
              </Field>
              <Field label="The problem">
                <Textarea
                  rows={5}
                  value={form.challenge}
                  onChange={(e) => set({ challenge: e.target.value })}
                />
              </Field>
              <Field label="What you built">
                <Textarea
                  rows={5}
                  value={form.solution}
                  onChange={(e) => set({ solution: e.target.value })}
                />
              </Field>
            </div>

            <fieldset className="space-y-5">
              <legend className="mb-1 text-base font-semibold">Metrics</legend>
              <p className="text-sm text-muted-foreground">
                Provenance is where the figure comes from: the report, the baseline and how it was
                counted. A metric without it is never shown.
              </p>
              {form.metrics.map((metric, index) => (
                <div
                  key={index}
                  role="group"
                  aria-label={`Metric ${index + 1}`}
                  className="space-y-4 border-t border-border pt-5"
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Metric name">
                      <Input
                        value={metric.name}
                        onChange={(e) => setMetric(index, { name: e.target.value })}
                      />
                    </Field>
                    <Field label="Label">
                      <select
                        className={FIELD}
                        value={metric.label}
                        onChange={(e) => setMetric(index, { label: e.target.value as MetricLabel })}
                      >
                        {METRIC_LABELS.map((label) => (
                          <option key={label} value={label}>
                            {LABEL_TEXT[label]}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Value" hint="Leave blank if it was not measured. 0 means zero.">
                      <Input
                        type="number"
                        step="any"
                        value={metric.value}
                        disabled={metric.label === 'unmeasured'}
                        onChange={(e) => setMetric(index, { value: e.target.value })}
                      />
                    </Field>
                    <Field label="Unit" hint="%, $, hours, calls...">
                      <Input
                        value={metric.unit}
                        onChange={(e) => setMetric(index, { unit: e.target.value })}
                      />
                    </Field>
                  </div>
                  <Field
                    label="Period"
                    hint="Like 'the 90 days after launch, against the 90 before'."
                  >
                    <Input
                      value={metric.period}
                      onChange={(e) => setMetric(index, { period: e.target.value })}
                    />
                  </Field>
                  <Field label="Provenance">
                    <Textarea
                      rows={2}
                      value={metric.provenance}
                      onChange={(e) => setMetric(index, { provenance: e.target.value })}
                    />
                  </Field>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => set({ metrics: form.metrics.filter((_, i) => i !== index) })}
                  >
                    <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                    Remove metric {index + 1}
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                onClick={() => set({ metrics: [...form.metrics, EMPTY_METRIC] })}
              >
                <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                Add metric
              </Button>
              {oldResults.length > 0 && (
                <div className="text-sm text-muted-foreground">
                  <p>Old result lines. They have no source, so the site does not show them:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {oldResults.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Technologies" hint="Separated by commas.">
                <Input {...text('technologies')} />
              </Field>
              <Field label="Link" hint="Only shown when the client is named.">
                <Input type="url" {...text('link')} />
              </Field>
              <Field label="Display order">
                <Input type="number" {...text('displayOrder')} />
              </Field>
              <Field label="Status">
                <select
                  className={FIELD}
                  value={form.status}
                  onChange={(e) => set({ status: e.target.value as Status })}
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {problems.length > 0 && (
              <div role="alert" className="rounded-xl border border-destructive p-4 text-sm">
                <p className="font-semibold">Not published yet:</p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-3">
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? 'Saving...' : 'Save'}
              </Button>
              <Button type="button" variant="outline" onClick={() => setForm(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Case studies</CardTitle>
            <CardDescription className="mt-1 max-w-[68ch]">
              Published ones show on the homepage at once. Search engines and AI crawlers see the
              page after the next site build.
            </CardDescription>
          </div>
          <Button onClick={() => open(EMPTY)}>
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            New case study
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading case studies" />
        ) : error ? (
          <p role="alert">The case studies didn't load: {error.message}</p>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground">
            No case studies are visible. If you expected some, sign in with two-factor.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <p className="font-medium">{row.title}</p>
                  <Badge variant={row.status === 'published' ? 'default' : 'outline'}>
                    {row.status}
                  </Badge>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Edit ${row.title}`}
                    onClick={() => open(toForm(row))}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Delete ${row.title}`}
                    onClick={() => handleDelete(row)}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
};

/** The label wraps its control, so no ids are needed for the repeated metric fields. */
const Field = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) => (
  <div className="space-y-1.5">
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      {children}
    </label>
    {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
);

interface RungFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

const RungField = ({ label, value, onChange }: RungFieldProps) => (
  <Field label={label}>
    <select className={FIELD} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Not set</option>
      {PIPELINE_AUTOMATION_LADDER.map(({ rung, name }) => (
        <option key={rung} value={rung}>
          {rung}: {name}
        </option>
      ))}
    </select>
  </Field>
);

export default CaseStudiesManager;
