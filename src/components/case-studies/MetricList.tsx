import type { MetricLabel, MetricView } from '@/lib/case-studies';

const LABEL_TEXT: Record<MetricLabel, string> = {
  measured: 'Measured',
  floor: 'Floor: the real figure may be higher',
  // The figure itself already reads "Unmeasured".
  unmeasured: '',
};

/** Metrics that passed publicMetric(), each with its period, label and source. */
const MetricList = ({ metrics }: { metrics: MetricView[] }) => (
  <dl className="divide-y divide-border border-y border-border">
    {metrics.map((metric) => (
      <div key={metric.name} className="grid gap-x-8 gap-y-2 py-5 sm:grid-cols-[14rem_1fr]">
        <dt className="font-semibold text-foreground">{metric.name}</dt>
        <dd className="space-y-1">
          <p
            className={
              metric.label === 'unmeasured'
                ? 'text-xl text-muted-foreground'
                : 'text-xl font-semibold text-foreground'
            }
          >
            {metric.display}
          </p>
          {(metric.label !== 'unmeasured' || metric.period) && (
            <p className="text-sm text-muted-foreground">
              {[LABEL_TEXT[metric.label], metric.period && `Period: ${metric.period}`]
                .filter(Boolean)
                .join('. ')}
            </p>
          )}
          <p className="max-w-[68ch] text-sm text-muted-foreground">
            {metric.label === 'unmeasured' ? 'Why' : 'Source'}: {metric.provenance}
          </p>
        </dd>
      </div>
    ))}
  </dl>
);

export default MetricList;
