import { z } from 'zod';

/**
 * The monthly agent drift report: what an AI agent changed in a CRM, and how
 * often a person reviewing it found the change wrong. /agent-supervision
 * renders the sample below; a report for a client uses the same schema.
 *
 * null means nobody has the number. It renders "Unmeasured", and is never
 * turned into 0. A real 0 stays 0.
 */

const count = z.number().int().nonnegative().nullable();

const flaggedRecordSchema = z.object({
  /** The record as the CRM names it. */
  record: z.string().min(1),
  field: z.string().min(1),
  before: z.string(),
  after: z.string(),
  /** Why a person has to look at it. */
  reason: z.string().min(1),
});

export const driftReportSchema = z
  .object({
    /** True for made-up data. The report then says so on its face. */
    sample: z.boolean(),
    agent: z.string().min(1),
    period: z.object({ start: z.string().date(), end: z.string().date() }),
    /** Changes a person checked. */
    writesReviewed: count,
    /** CRM fields those changes touched. */
    fieldsChanged: count,
    /** Reviewed changes that were wrong. */
    errors: count,
    /** Records left for somebody to decide; null when nobody looked. */
    flagged: z.array(flaggedRecordSchema).nullable(),
  })
  .refine(({ errors, writesReviewed }) => (errors ?? 0) <= (writesReviewed ?? Infinity), {
    message: 'More errors than writes reviewed',
    path: ['errors'],
  })
  .refine(({ period }) => period.start <= period.end, {
    message: 'The period ends before it starts',
    path: ['period'],
  });

export type DriftReportData = z.infer<typeof driftReportSchema>;

/** Wrong changes as a share of the reviewed ones; null when nothing was reviewed. */
export function errorRate({ errors, writesReviewed }: DriftReportData): number | null {
  if (errors === null || !writesReviewed) return null;
  return errors / writesReviewed;
}

export const UNMEASURED = 'Unmeasured';

export interface DriftMetric {
  label: string;
  display: string;
  measured: boolean;
}

export function driftMetrics(report: DriftReportData): DriftMetric[] {
  const metric = (label: string, display: string | null): DriftMetric => ({
    label,
    display: display ?? UNMEASURED,
    measured: display !== null,
  });
  const number = (value: number | null) => value?.toLocaleString('en-US') ?? null;
  const rate = errorRate(report);
  return [
    metric('Agent writes reviewed', number(report.writesReviewed)),
    metric('Fields changed', number(report.fieldsChanged)),
    metric(
      'Error rate',
      rate === null
        ? null
        : `${(rate * 100).toFixed(1)}% (${number(report.errors)} of ${number(report.writesReviewed)})`
    ),
    metric('Flagged records', number(report.flagged?.length ?? null)),
  ];
}

/** Invented from end to end. No client, agent or record here exists. */
export const SAMPLE_DRIFT_REPORT: DriftReportData = {
  sample: true,
  agent: 'Example follow-up agent',
  period: { start: '2026-11-01', end: '2026-11-30' },
  writesReviewed: 120,
  fieldsChanged: 164,
  errors: 6,
  flagged: [
    {
      record: 'Example deal A',
      field: 'Stage',
      before: 'Proposal sent',
      after: 'Closed lost',
      reason: 'The buyer asked to pause until spring. The agent read that as a no.',
    },
    {
      record: 'Example contact B',
      field: 'Job title',
      before: 'Office manager',
      after: 'Owner',
      reason: 'Taken from an email signature that belongs to somebody else on the thread.',
    },
    {
      record: 'Example deal C',
      field: 'Close date',
      before: '15 December 2026',
      after: '15 December 2025',
      reason: 'The new date is in the past.',
    },
  ],
};
