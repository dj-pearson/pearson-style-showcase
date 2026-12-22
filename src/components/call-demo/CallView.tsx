import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import {
  NOT_IN_CALL,
  type BlankField,
  type CallRecord,
  type RecordField,
  type Span,
} from '@/lib/call-demo';

const H2 = 'text-xl sm:text-2xl font-bold text-foreground';

const WHY_REMOVED: Record<NonNullable<BlankField['removed']>, string> = {
  quote: 'An answer was proposed here and removed: the words it quoted are not in the call.',
  support: 'An answer was proposed here and removed: the words it quoted don\u2019t say this.',
};

const formatDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

const sameSpan = (a: Span | null, b: Span) => a?.start === b.start && a.end === b.end;

interface TranscriptProps {
  text: string;
  span: Span | null;
}

/** The call, with the words behind the chosen field marked. */
const Transcript = ({ text, span }: TranscriptProps) => {
  const box = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLElement>(null);

  // Scrolls the box and never the page, which would move the record away.
  useEffect(() => {
    if (!box.current || !mark.current) return;
    const { offsetTop, offsetHeight } = mark.current;
    const { scrollTop, clientHeight } = box.current;
    if (offsetTop < scrollTop || offsetTop + offsetHeight > scrollTop + clientHeight) {
      box.current.scrollTop = offsetTop - clientHeight / 3;
    }
  }, [span]);

  return (
    <div
      ref={box}
      // Focusable so that it can be scrolled from the keyboard.
      tabIndex={0}
      role="region"
      aria-labelledby="call-heading"
      className="relative max-h-[22rem] overflow-y-auto whitespace-pre-line rounded-xl border border-border p-4 text-base leading-relaxed text-foreground sm:p-5 lg:max-h-[40rem]"
    >
      {span ? (
        <>
          {text.slice(0, span.start)}
          <mark ref={mark} className="rounded-sm bg-primary px-0.5 text-primary-foreground">
            {text.slice(span.start, span.end)}
          </mark>
          {text.slice(span.end)}
        </>
      ) : (
        text
      )}
    </div>
  );
};

interface CallViewProps {
  transcript: string;
  record: CallRecord;
}

/** A call beside the record made from it. Used for samples and pasted calls. */
const CallView = ({ transcript, record }: CallViewProps) => {
  const [active, setActive] = useState<Span | null>(null);

  const source = (span: Span, value: ReactNode) => (
    <button
      type="button"
      aria-pressed={sameSpan(active, span)}
      onFocus={() => setActive(span)}
      onMouseEnter={() => setActive(span)}
      // Safari doesn't focus a button that is clicked.
      onClick={() => setActive(span)}
      className={cn(
        'block min-h-[44px] w-full rounded-lg px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        sameSpan(active, span) ? 'bg-primary/15' : 'hover:bg-muted/60'
      )}
    >
      <span className="block text-base font-semibold text-foreground">{value}</span>
      <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
        {transcript.slice(span.start, span.end) === value ? (
          'Word for word from the call'
        ) : (
          <>From the call: &ldquo;{transcript.slice(span.start, span.end)}&rdquo;</>
        )}
      </span>
    </button>
  );

  const blank = (removed: BlankField['removed'] = null) => (
    <div className="px-3 py-2">
      <p className="text-base italic text-muted-foreground">
        {NOT_IN_CALL[0].toUpperCase() + NOT_IN_CALL.slice(1)}
      </p>
      {removed && (
        <p className="mt-1 text-sm leading-relaxed text-foreground">{WHY_REMOVED[removed]}</p>
      )}
    </div>
  );

  const field = (value: RecordField, format = (text: string) => text) =>
    value.value === null ? blank(value.removed) : source(value.span, format(value.value));

  const rows: Array<[string, ReactNode]> = [
    ['Next step', field(record.next_step)],
    ['Close date', field(record.close_date, formatDate)],
    ['Amount', field(record.amount)],
    ['Deal stage', field(record.stage)],
    [
      'Objections',
      record.objections.length === 0
        ? blank()
        : record.objections.map((item) => (
            <div key={item.span.start}>{source(item.span, item.value)}</div>
          )),
    ],
    [
      'Contacts',
      record.contacts.length === 0
        ? blank()
        : record.contacts.map(({ name, role, span }) => (
            <div key={name}>{source(span, `${name}, ${role ?? `job title ${NOT_IN_CALL}`}`)}</div>
          )),
    ],
  ];

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section className="space-y-4">
        <h2 id="call-heading" className={H2}>
          The call
        </h2>
        <Transcript text={transcript} span={active} />
      </section>
      <section aria-labelledby="record-heading" className="space-y-4">
        <h2 id="record-heading" className={H2}>
          The record
        </h2>
        <p className="text-base text-muted-foreground">
          Choose a field to mark where it came from.
        </p>
        <dl className="divide-y divide-border border-y border-border">
          {rows.map(([label, value]) => (
            <div key={label} className="py-3 sm:grid sm:grid-cols-[7rem_1fr] sm:gap-3">
              <dt className="px-3 py-2 text-base text-muted-foreground sm:px-0">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {record.removed_items > 0 && (
          <p className="text-sm text-muted-foreground">
            {record.removed_items === 1
              ? 'One more objection, contact or job title was proposed and removed.'
              : `${record.removed_items} more objections, contacts or job titles were proposed and removed.`}
          </p>
        )}
      </section>
    </div>
  );
};

export default CallView;
