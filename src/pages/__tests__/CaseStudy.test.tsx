import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { render, screen, waitFor, within } from '@/test/test-utils';

/** Applies the eq() filters, so a query that forgot `status` would find the draft. */
const h = vi.hoisted(() => {
  const state = { rows: [] as Record<string, unknown>[], error: null as null | Error };
  const from = () => {
    let rows = state.rows;
    const query = {
      select: () => query,
      order: () => query,
      eq: (column: string, value: unknown) => {
        rows = rows.filter((row) => row[column] === value);
        return query;
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: state.error }),
      then: (ok: (result: unknown) => unknown) =>
        Promise.resolve({ data: rows, error: state.error }).then(ok),
    };
    return query;
  };
  return { state, from };
});
vi.mock('@/integrations/supabase/public-client', () => ({
  publicDb: { from: h.from },
  hasStoredSession: () => false,
  getAccessToken: async () => null,
}));

import CaseStudies from '@/components/CaseStudies';
import VerticalCaseStudies from '@/components/case-studies/VerticalCaseStudies';
import { resetPrerenderDataCache } from '@/lib/prerenderData';
import CaseStudy from '../CaseStudy';

const metric = {
  name: 'Calls logged',
  value: 40,
  unit: 'calls',
  period: 'March 2026',
  label: 'measured',
  provenance: 'CRM export, 1 April 2026',
};
const row = {
  id: 'c1',
  slug: 'call-capture',
  status: 'published',
  title: 'Call capture for a small team',
  category: 'CRM',
  description: 'What was built',
  challenge: 'Nobody logged calls.',
  solution: 'A capture service.',
  results: ['40% revenue growth'],
  technologies: ['HubSpot'],
  link: null,
  vertical: 'construction',
  ladder_rung_before: 0,
  ladder_rung_after: 2,
  client_named: false,
  client_name: 'Acme Heating',
  client_descriptor: 'a 30-person HVAC company',
  metrics: [
    metric,
    { ...metric, name: 'Hours saved', value: 0, label: 'unmeasured', provenance: 'No baseline' },
    { ...metric, name: 'Win rate', value: 77, unit: '%', provenance: '' },
  ],
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-02T00:00:00Z',
};

const open = (slug: string) =>
  render(
    <Routes>
      <Route path="/case-studies/:slug" element={<CaseStudy />} />
    </Routes>,
    { initialEntries: [`/case-studies/${slug}`] }
  );
const robots = () => document.querySelector('meta[name="robots"]')?.getAttribute('content');

beforeEach(() => {
  h.state.rows = [row];
  h.state.error = null;
  document.head.innerHTML = '';
  document.getElementById('prerender-data')?.remove();
  resetPrerenderDataCache();
});

describe('CaseStudy', () => {
  it('renders a metric with its figure, period, label and source', async () => {
    open('call-capture');
    const group = (await screen.findByText('Calls logged')).closest('div')!;
    expect(within(group).getByText('40 calls')).toBeInTheDocument();
    expect(within(group).getByText('Measured. Period: March 2026')).toBeInTheDocument();
    expect(within(group).getByText('Source: CRM export, 1 April 2026')).toBeInTheDocument();
  });

  it('shows an unmeasured metric as unmeasured, never 0', async () => {
    open('call-capture');
    const group = (await screen.findByText('Hours saved')).closest('div')!;
    expect(within(group).getByText('Unmeasured')).toBeInTheDocument();
    expect(group.textContent).not.toMatch(/\b0\b/);
  });

  it('leaves out a metric with no provenance and the old result lines', async () => {
    open('call-capture');
    await screen.findByText('Calls logged');
    expect(screen.queryByText('Win rate')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/77%|40% revenue/);
  });

  it('keeps the client anonymous in the page, the head and the JSON-LD', async () => {
    open('call-capture');
    expect(await screen.findByText('a 30-person HVAC company')).toBeInTheDocument();
    expect(document.documentElement.outerHTML).not.toContain('Acme');
  });

  it('names the client once they agreed', async () => {
    h.state.rows = [{ ...row, client_named: true }];
    open('call-capture');
    expect(await screen.findByText('Acme Heating')).toBeInTheDocument();
  });

  it('links to the vertical article and emits Article JSON-LD', async () => {
    open('call-capture');
    expect(
      await screen.findByRole('link', { name: 'CRM Automation for Construction Companies' })
    ).toHaveAttribute('href', '/news/crm-automation-for-construction-companies');
    const schema = JSON.parse(
      document.getElementById('structured-data-article')?.textContent ?? '{}'
    );
    expect(schema['@type']).toBe('Article');
    expect(schema.mainEntityOfPage['@id']).toBe('https://danpearson.net/case-studies/call-capture');
    expect(robots()).not.toContain('noindex');
  });

  it.each([
    ['a draft', { ...row, status: 'draft' }, 'call-capture'],
    ['an unknown slug', row, 'something-else'],
    ['a malformed slug', row, 'Bad_Slug'],
  ])('is a noindexed 404 for %s', async (_case, stored, slug) => {
    h.state.rows = [stored];
    open(slug);
    expect(await screen.findByRole('heading', { level: 1, name: '404' })).toBeInTheDocument();
    expect(robots()).toContain('noindex');
    expect(document.body.textContent).not.toContain(row.title);
  });

  it('does not call a failed read a missing page', async () => {
    h.state.error = new Error('down');
    open('call-capture');
    expect(
      await screen.findByRole('heading', { level: 1, name: "The case study didn't load" })
    ).toBeInTheDocument();
  });
});

describe('the homepage section', () => {
  it('applies the same rules and links the page', async () => {
    render(<CaseStudies />);
    expect(await screen.findByText('40 calls')).toBeInTheDocument();
    expect(screen.getByText('Unmeasured')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Win rate|40% revenue|Acme/);
    expect(screen.getByRole('link', { name: `Read the case study: ${row.title}` })).toHaveAttribute(
      'href',
      '/case-studies/call-capture'
    );
  });

  it('has no page link for a row without a slug', async () => {
    h.state.rows = [{ ...row, slug: null }];
    render(<CaseStudies />);
    await screen.findByText('40 calls');
    expect(screen.queryByRole('link', { name: /Read the case study/ })).not.toBeInTheDocument();
  });
});

describe('the link from a vertical article', () => {
  it('shows the case study on its own vertical', async () => {
    render(<VerticalCaseStudies slug="crm-automation-for-construction-companies" />);
    expect(await screen.findByRole('link', { name: row.title })).toHaveAttribute(
      'href',
      '/case-studies/call-capture'
    );
  });

  it.each([
    ['another article', 'agentic-crm-what-actually-works', row],
    [
      'a vertical with only a draft',
      'crm-automation-for-construction-companies',
      { ...row, status: 'draft' },
    ],
  ])('leaves nothing on %s', async (_case, slug, stored) => {
    h.state.rows = [stored];
    const { queryClient } = render(
      <div data-testid="slot">
        <VerticalCaseStudies slug={slug} />
      </div>
    );
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.getByTestId('slot')).toBeEmptyDOMElement();
  });
});
