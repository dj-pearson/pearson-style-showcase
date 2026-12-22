import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor, within } from '@/test/test-utils';

/** Applies the eq() filters, so a query that forgot `status` would find the draft. */
const h = vi.hoisted(() => {
  const state = { rows: [] as Record<string, unknown>[], error: null as unknown };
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

import { resetPrerenderDataCache } from '@/lib/prerenderData';
import AITool from '../AITool';
import AITools from '../AITools';

const before = (id: string, extra: object = {}) => ({
  id,
  title: `Tool ${id}`,
  description: `Blurb of ${id}: 65% better`,
  category: 'Image',
  status: 'Active',
  link: `https://${id}.example`,
  pricing: null,
  complexity: null,
  features: [],
  ...extra,
});
const sorted = (id: string, crm_relevance: string | null, extra: object = {}) =>
  before(id, {
    description: `What ${id} does`,
    slug: id,
    crm_relevance,
    integrates_with: ['hubspot'],
    capture_checks: [],
    reviewed_at: null,
    review_note: null,
    ...extra,
  });

const open = (path = '/ai-tools') => {
  window.history.replaceState({}, '', path);
  return render(
    <Routes>
      <Route path="/ai-tools" element={<AITools />} />
      <Route path="/ai-tools/:slug" element={<AITool />} />
    </Routes>,
    { initialEntries: [path] }
  );
};
const robots = () => document.querySelector('meta[name="robots"]')?.getAttribute('content');
const itemList = () =>
  JSON.parse(document.getElementById('structured-data-itemlist')?.textContent ?? '{}');
const listed = () =>
  itemList().itemListElement?.map(({ name }: { name: string }) => name) as string[];

beforeEach(() => {
  h.state.rows = [];
  h.state.error = null;
  document.head.innerHTML = '';
  resetPrerenderDataCache();
});

describe('/ai-tools before anything is sorted', () => {
  it.each([
    ['without the directory columns', [before('a'), before('b')]],
    ['with every tool unsorted', [sorted('a', null), sorted('b', null)]],
  ])('is a general list that says nothing is reviewed, %s', async (_case, rows) => {
    h.state.rows = rows;
    open();
    expect(await screen.findByRole('heading', { level: 1, name: 'AI tools' })).toBeInTheDocument();
    expect(screen.getByText(/None of them has been reviewed/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tool a/ })).toHaveAttribute(
      'href',
      'https://a.example'
    );
    // The old blurbs carry figures nobody sourced.
    expect(document.body.textContent).not.toMatch(/Blurb|65%/);
    expect(document.title).toBe('AI Tools List | Dan Pearson');
    expect(listed()).toEqual(['Tool a', 'Tool b']);
    expect(robots()).not.toContain('noindex');
  });
});

describe('/ai-tools as a directory', () => {
  beforeEach(() => {
    h.state.rows = [
      sorted('core', 'core', {
        reviewed_at: '2026-12-01',
        review_note: 'Read the docs',
        capture_checks: ['call-logging'],
      }),
      sorted('adjacent', 'adjacent', { integrates_with: ['pipedrive'] }),
      sorted('painter', 'none'),
      sorted('old', null),
      sorted('draft', 'core', { status: 'Draft' }),
    ];
  });

  it('shows core and adjacent tools, with a verdict or "Not reviewed"', async () => {
    open();
    expect(await screen.findByRole('link', { name: 'Tool core' })).toHaveAttribute(
      'href',
      '/ai-tools/core'
    );
    expect(screen.getByText('Addresses 1 of the 12 checks')).toBeInTheDocument();
    expect(screen.getByText('Not reviewed')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('status')).toHaveTextContent(
      '1 of 2 in the directory reviewed'
    );
    expect(document.body.textContent).not.toMatch(/Tool painter|Tool draft/);
    expect(screen.getByText(/Older list of general AI tools \(1\)/)).toBeInTheDocument();
    expect(listed()).toEqual(['Tool adjacent', 'Tool core']);
  });

  it('filters the list and its JSON-LD by CRM, replacing the copy from the build', async () => {
    const graph = document.createElement('script');
    graph.type = 'application/ld+json';
    graph.dataset.prerendered = '';
    graph.dataset.path = '/ai-tools';
    graph.textContent = JSON.stringify({
      '@graph': [{ '@type': 'Person' }, { '@type': 'ItemList' }],
    });
    document.head.append(graph);

    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Pipedrive' }));
    expect(screen.getByRole('button', { name: 'Pipedrive' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.queryByRole('link', { name: 'Tool core' })).not.toBeInTheDocument();
    await waitFor(() => expect(listed()).toEqual(['Tool adjacent']));
    expect(itemList().numberOfItems).toBe(1);
    expect(JSON.parse(graph.textContent!)['@graph']).toEqual([{ '@type': 'Person' }]);
  });

  it('opens filtered from the address, and ignores a CRM it does not know', async () => {
    const { unmount } = open('/ai-tools?crm=hubspot');
    await screen.findByRole('link', { name: 'Tool core' });
    expect(screen.queryByRole('link', { name: 'Tool adjacent' })).not.toBeInTheDocument();
    unmount();
    open('/ai-tools?crm=nope');
    expect(await screen.findByRole('link', { name: 'Tool adjacent' })).toBeInTheDocument();
  });
});

it('labels a referral link', async () => {
  h.state.rows = [before('r', { link: 'https://r.example/refer/someone' })];
  open();
  expect(await screen.findByRole('link', { name: /Tool r/ })).toHaveAttribute(
    'rel',
    expect.stringContaining('sponsored')
  );
  expect(screen.getByText('(referral link)')).toBeInTheDocument();
});

it('does not call a failed read an empty list', async () => {
  h.state.error = new Error('down');
  open();
  expect(
    await screen.findByRole('heading', { name: "The tool list didn't load" })
  ).toBeInTheDocument();
  expect(document.title).toBe('Tools | Dan Pearson');
});

describe('a tool page', () => {
  it('says "Not reviewed" and gives no verdict, with links to the scorecard and the audit', async () => {
    h.state.rows = [sorted('core', 'core', { capture_checks: ['duplicates'] })];
    open('/ai-tools/core');
    expect(await screen.findByRole('heading', { name: 'Not reviewed' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Duplicate rate|of the 12 checks/);
    expect(screen.getByText('HubSpot')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Score your CRM' })).toHaveAttribute(
      'href',
      '/tools/crm-automation-scorecard'
    );
    expect(
      within(screen.getByRole('main')).getByRole('link', { name: 'Book an audit' })
    ).toHaveAttribute('href', '/book-audit?cta=ai-tools-core');
    expect(robots()).toContain('noindex');
  });

  it('shows the checks a reviewed tool addresses, how it was reviewed and its source', async () => {
    h.state.rows = [
      sorted('core', 'core', {
        reviewed_at: '2026-12-01',
        review_note: 'Read the docs',
        capture_checks: ['call-logging'],
        source_url: 'https://core.example/integrations',
        source_checked_on: '2026-12-22',
      }),
    ];
    open('/ai-tools/core');
    expect(await screen.findByText('Capture: Call and meeting logging')).toBeInTheDocument();
    expect(screen.queryByText(/Email sync fidelity/)).not.toBeInTheDocument();
    expect(screen.getByText(/Reviewed December 1, 2026. How: Read the docs/)).toBeInTheDocument();
    expect(screen.getByText(/read December 22, 2026/)).toBeInTheDocument();
    expect(robots()).not.toContain('noindex');
  });

  it('keeps a tool marked none reachable and out of the index', async () => {
    h.state.rows = [sorted('painter', 'none')];
    open('/ai-tools/painter');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tool painter' })
    ).toBeInTheDocument();
    expect(robots()).toContain('noindex');
  });

  it.each([
    ['a draft', [sorted('core', 'core', { status: 'Draft' })], null],
    ['an unsorted tool', [sorted('core', null)], null],
    ['a table without slugs', [], { code: '42703' }],
  ])('is a 404 for %s', async (_case, rows, error) => {
    h.state.rows = rows;
    h.state.error = error;
    open('/ai-tools/core');
    expect(await screen.findByRole('heading', { level: 1, name: '404' })).toBeInTheDocument();
  });
});
