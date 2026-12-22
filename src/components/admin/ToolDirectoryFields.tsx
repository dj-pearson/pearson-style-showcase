import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CRM_RELEVANCE, RELEVANCE_TEXT, type DirectoryColumns } from '@/lib/ai-tools';
import { CRM_OPTIONS } from '@/lib/crm-automation';
import { SCORECARD_QUESTIONS } from '@/lib/scorecard';

const SELECT =
  'h-10 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** How a tool is sorted for /ai-tools. Empty means nobody has decided. */
export const RelevanceSelect = ({
  value,
  onChange,
  ...props
}: {
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  id?: string;
  'aria-label'?: string;
}) => (
  <select
    {...props}
    value={value ?? ''}
    onChange={(event) => onChange(event.target.value || null)}
    className={SELECT}
  >
    <option value="">Not sorted</option>
    {CRM_RELEVANCE.map((relevance) => (
      <option key={relevance} value={relevance}>
        {RELEVANCE_TEXT[relevance].label}
      </option>
    ))}
  </select>
);

const Ticks = ({
  legend,
  options,
  picked,
  onChange,
}: {
  legend: string;
  options: readonly { value: string; label: string }[];
  picked: string[];
  onChange: (picked: string[]) => void;
}) => (
  <fieldset className="space-y-1">
    <legend className="text-sm font-medium">{legend}</legend>
    <div className="grid gap-x-4 sm:grid-cols-2">
      {options.map(({ value, label }) => (
        <label key={value} className="flex min-h-[36px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={picked.includes(value)}
            onChange={(event) =>
              onChange(
                event.target.checked ? [...picked, value] : picked.filter((id) => id !== value)
              )
            }
            className="h-4 w-4 accent-primary"
          />
          {label}
        </label>
      ))}
    </div>
  </fieldset>
);

/** The CRM directory part of the AI tool form. */
const ToolDirectoryFields = ({
  value,
  onChange,
}: {
  value: DirectoryColumns;
  onChange: (patch: DirectoryColumns) => void;
}) => (
  <div className="space-y-4 border-t border-border pt-4">
    <h3 className="font-semibold">CRM directory</h3>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-2">
        <Label htmlFor="crm-relevance">CRM relevance</Label>
        <RelevanceSelect
          id="crm-relevance"
          value={value.crm_relevance}
          onChange={(crm_relevance) => onChange({ crm_relevance })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="tool-slug">Page address</Label>
        <Input
          id="tool-slug"
          value={value.slug ?? ''}
          onChange={(event) => onChange({ slug: event.target.value })}
          placeholder="Made from the name if left empty"
        />
      </div>
    </div>
    <dl className="text-xs text-muted-foreground">
      {CRM_RELEVANCE.map((relevance) => (
        <div key={relevance}>
          <dt className="inline font-medium">{RELEVANCE_TEXT[relevance].label}: </dt>
          <dd className="inline">{RELEVANCE_TEXT[relevance].rule}</dd>
        </div>
      ))}
    </dl>
    <Ticks
      legend="Connects to"
      options={CRM_OPTIONS}
      picked={value.integrates_with ?? []}
      onChange={(integrates_with) => onChange({ integrates_with })}
    />
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor="source-url">Vendor page the facts came from</Label>
        <Input
          id="source-url"
          type="url"
          value={value.source_url ?? ''}
          onChange={(event) => onChange({ source_url: event.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="source-date">Read on</Label>
        <Input
          id="source-date"
          type="date"
          value={value.source_checked_on ?? ''}
          onChange={(event) => onChange({ source_checked_on: event.target.value })}
        />
      </div>
    </div>
    <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
      <div>
        <Label htmlFor="reviewed-at">Reviewed on</Label>
        <Input
          id="reviewed-at"
          type="date"
          value={value.reviewed_at ?? ''}
          onChange={(event) => onChange({ reviewed_at: event.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="review-note">How you reviewed it (shown on its page)</Label>
        <Textarea
          id="review-note"
          rows={2}
          value={value.review_note ?? ''}
          onChange={(event) => onChange({ review_note: event.target.value })}
        />
      </div>
    </div>
    <p className="text-xs text-muted-foreground">
      Without a review date the site says "Not reviewed" and shows no checks.
    </p>
    <Ticks
      legend="Audit checks it addresses"
      options={SCORECARD_QUESTIONS.map(({ id, name }) => ({ value: id, label: name }))}
      picked={value.capture_checks ?? []}
      onChange={(capture_checks) => onChange({ capture_checks })}
    />
  </div>
);

export default ToolDirectoryFields;
