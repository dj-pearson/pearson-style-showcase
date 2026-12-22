import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  caseStudiesForArticle,
  caseStudyMeta,
  publicCaseStudy,
  publicMetric,
  publishProblems,
  unsourcedFigures,
  VERTICALS,
  type CaseStudyRow,
} from '@/lib/case-studies';

const metric = {
  name: 'Calls logged',
  value: 40,
  unit: 'calls',
  period: 'March 2026',
  label: 'measured',
  provenance: 'CRM export, 1 April 2026',
};

const row = (extra: Partial<CaseStudyRow> = {}): CaseStudyRow => ({
  id: 'c1',
  title: 'Call capture',
  category: 'CRM',
  description: 'What was built',
  slug: 'call-capture',
  vertical: 'construction',
  ladder_rung_before: 0,
  ladder_rung_after: 2,
  client_named: false,
  client_name: null,
  client_descriptor: 'a 30-person HVAC company',
  metrics: [metric],
  ...extra,
});

describe('publicMetric', () => {
  it('shows a sourced figure with its unit', () => {
    expect(publicMetric(metric)?.display).toBe('40 calls');
    expect(publicMetric({ ...metric, value: 12.5, unit: '%' })?.display).toBe('12.5%');
    expect(publicMetric({ ...metric, value: 1200, unit: '$' })?.display).toBe('$1,200');
  });

  it('says a floor is a floor', () => {
    expect(publicMetric({ ...metric, label: 'floor' })?.display).toBe('At least 40 calls');
  });

  it.each([
    ['labelled unmeasured', { label: 'unmeasured', value: null }],
    ['labelled unmeasured with a leftover 0', { label: 'unmeasured', value: 0 }],
    ['labelled measured with no value', { value: null }],
  ])('never turns a missing figure into 0: %s', (_case, extra) => {
    const view = publicMetric({ ...metric, ...extra });
    expect(view).toMatchObject({ display: 'Unmeasured', label: 'unmeasured' });
  });

  it('keeps a real zero', () => {
    expect(publicMetric({ ...metric, value: 0 })?.display).toBe('0 calls');
  });

  it.each([
    ['no provenance', { provenance: '' }],
    ['blank provenance', { provenance: '  ' }],
    ['unmeasured with no provenance', { provenance: undefined, label: 'unmeasured' }],
    ['no unit', { unit: '' }],
    ['no period', { period: '' }],
    ['a value that is not a number', { value: '40' }],
    ['an unknown label', { label: 'estimated' }],
  ])('drops a metric with %s', (_case, extra) => {
    expect(publicMetric({ ...metric, ...extra })).toBeNull();
  });
});

describe('publicCaseStudy', () => {
  it('describes a client who has not agreed to be named', () => {
    const view = publicCaseStudy(
      row({ client_name: 'Acme Heating', link: 'https://acme.example' })
    );
    expect(view.client).toBe('a 30-person HVAC company');
    expect(JSON.stringify(view)).not.toContain('cme');
  });

  it('names a client who has', () => {
    const named = row({
      client_named: true,
      client_name: 'Acme Heating',
      link: 'https://acme.example',
    });
    expect(publicCaseStudy(named)).toMatchObject({
      client: 'Acme Heating',
      link: 'https://acme.example',
    });
  });

  it('does not take a truthy value for permission', () => {
    const odd = row({ client_named: 'yes' as unknown as boolean, client_name: 'Acme' });
    expect(publicCaseStudy(odd).client).toBe('a 30-person HVAC company');
  });

  it('reads a row from before the new columns existed', () => {
    const old = { id: 'c1', title: 'Old', description: 'd', results: ['40% growth'] };
    const view = publicCaseStudy(old as CaseStudyRow);
    expect(view).toMatchObject({ slug: null, client: null, vertical: null, metrics: [] });
    expect(JSON.stringify(view)).not.toContain('40%');
  });

  it('puts only the view into the JSON-LD', () => {
    const view = publicCaseStudy(row({ client_name: 'Acme Heating' }));
    const { article } = caseStudyMeta(view);
    expect(article.mainEntityOfPage['@id']).toBe(
      'https://danpearson.net/case-studies/call-capture'
    );
    expect(JSON.stringify(article)).not.toContain('Acme');
  });
});

describe('verticals', () => {
  it.each(VERTICALS.flatMap((v) => (v.article ? [v.article.slug] : [])))(
    '%s exists in content/crm',
    (slug) => expect(existsSync(`content/crm/${slug}.md`)).toBe(true)
  );

  it('finds the case studies for an article, and only those with a page', () => {
    const views = [
      row(),
      row({ id: 'c2', slug: null }),
      row({ id: 'c3', vertical: 'real-estate' }),
    ];
    const found = caseStudiesForArticle(
      views.map(publicCaseStudy),
      'crm-automation-for-construction-companies'
    );
    expect(found.map(({ id }) => id)).toEqual(['c1']);
  });
});

describe('publishProblems', () => {
  it('passes a complete case study', () => {
    expect(publishProblems(row())).toEqual([]);
  });

  it('lists what is missing', () => {
    const problems = publishProblems(
      row({
        slug: null,
        vertical: null,
        client_descriptor: null,
        metrics: [{ ...metric, provenance: '' }],
      })
    );
    expect(problems).toHaveLength(4);
    expect(problems[3]).toContain('Calls logged would not show');
  });

  it('catches the name of a client who has not agreed', () => {
    const named = row({ challenge: 'At ACME Heating nobody logged calls.' });
    expect(publishProblems(named, 'Acme Heating')[0]).toContain('Acme Heating');
    expect(publishProblems({ ...named, client_named: true, client_name: 'Acme Heating' })).toEqual(
      []
    );
  });

  it('catches figures in the text that no metric backs', () => {
    expect(publishProblems(row({ description: 'Revenue grew 40% and saved $50k+' }))[0]).toContain(
      '40%, $50k+'
    );
  });
});

describe('unsourcedFigures', () => {
  it('ignores plain numbers and figures a metric carries', () => {
    expect(unsourcedFigures('12 seats over 6 weeks', [])).toEqual([]);
    expect(unsourcedFigures('up 40%', [{ ...metric, unit: '%' }])).toEqual([]);
    expect(unsourcedFigures('saved $50k', [{ ...metric, value: 50000, unit: '$' }])).toEqual([]);
  });

  it('does not count a metric that would not show', () => {
    expect(unsourcedFigures('up 40%', [{ ...metric, provenance: '' }])).toEqual(['40%']);
    expect(unsourcedFigures('3x faster', [])).toEqual(['3x']);
  });
});
