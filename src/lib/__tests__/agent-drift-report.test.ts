import { describe, expect, it } from 'vitest';
import {
  driftMetrics,
  driftReportSchema,
  errorRate,
  SAMPLE_DRIFT_REPORT as sample,
  type DriftReportData,
} from '@/lib/agent-drift-report';

const shown = (report: DriftReportData) =>
  Object.fromEntries(driftMetrics(report).map(({ label, display }) => [label, display]));

describe('driftReportSchema', () => {
  it('accepts the sample, which says it is one', () => {
    expect(driftReportSchema.parse(sample)).toEqual(sample);
    expect(sample.sample).toBe(true);
  });

  it.each([
    ['a missing sample flag', { sample: undefined }],
    ['a negative count', { writesReviewed: -1 }],
    ['more errors than writes', { errors: 121 }],
    ['a period that ends before it starts', { period: { start: '2026-11-30', end: '2026-11-01' } }],
    ['a date that is not one', { period: { start: 'November', end: '2026-11-30' } }],
    ['a flagged record with no reason', { flagged: [{ ...sample.flagged![0], reason: '' }] }],
  ])('refuses %s', (_case, extra) => {
    expect(driftReportSchema.safeParse({ ...sample, ...extra }).success).toBe(false);
  });

  it('accepts a report where nothing was measured', () => {
    const empty = { writesReviewed: null, fieldsChanged: null, errors: null, flagged: null };
    expect(driftReportSchema.safeParse({ ...sample, ...empty }).success).toBe(true);
  });
});

describe('driftMetrics', () => {
  it('shows what was measured', () => {
    expect(shown(sample)).toEqual({
      'Agent writes reviewed': '120',
      'Fields changed': '164',
      'Error rate': '5.0% (6 of 120)',
      'Flagged records': '3',
    });
  });

  it('shows a missing number as unmeasured, never 0', () => {
    const none = { writesReviewed: null, fieldsChanged: null, errors: null, flagged: null };
    expect(new Set(Object.values(shown({ ...sample, ...none })))).toEqual(new Set(['Unmeasured']));
  });

  it('keeps a real zero', () => {
    const clean = shown({ ...sample, errors: 0, flagged: [] });
    expect(clean['Error rate']).toBe('0.0% (0 of 120)');
    expect(clean['Flagged records']).toBe('0');
  });

  it('has no error rate when nothing was reviewed', () => {
    expect(errorRate({ ...sample, writesReviewed: 0, errors: 0 })).toBeNull();
    expect(errorRate({ ...sample, errors: null })).toBeNull();
  });
});
