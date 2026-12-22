import { driftMetrics, UNMEASURED, type DriftReportData } from '@/lib/agent-drift-report';

const formatDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** One agent's drift report. Made-up data is labelled whenever `report.sample` is true. */
const DriftReport = ({ report }: { report: DriftReportData }) => (
  <figure className="rounded-xl border border-border bg-card p-5 sm:p-6">
    <figcaption className="space-y-2">
      {report.sample && (
        <p className="font-semibold text-foreground">
          Sample report. Every number and record in it is made up.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        {report.agent}, {formatDay(report.period.start)} to {formatDay(report.period.end)}
      </p>
    </figcaption>

    <dl className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2">
      {driftMetrics(report).map(({ label, display, measured }) => (
        <div key={label}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd
            className={
              measured
                ? 'text-xl font-semibold tabular-nums text-foreground'
                : 'text-xl text-muted-foreground'
            }
          >
            {display}
          </dd>
        </div>
      ))}
    </dl>

    <h3 className="mt-8 font-semibold text-foreground">Records that need a person</h3>
    {report.flagged === null ? (
      <p className="mt-2 text-muted-foreground">{UNMEASURED}</p>
    ) : report.flagged.length === 0 ? (
      <p className="mt-2 text-muted-foreground">None this period.</p>
    ) : (
      <ul className="mt-2 divide-y divide-border">
        {report.flagged.map((item) => (
          <li key={`${item.record}-${item.field}`} className="space-y-1 py-4">
            <p className="font-medium text-foreground">{item.record}</p>
            <p className="text-sm text-foreground">
              {item.field}: {item.before || 'empty'} changed to {item.after || 'empty'}
            </p>
            <p className="text-sm text-muted-foreground">{item.reason}</p>
          </li>
        ))}
      </ul>
    )}
  </figure>
);

export default DriftReport;
