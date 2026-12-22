import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@/test/test-utils';

vi.mock('@/integrations/supabase/client', async () => {
  const { createSupabaseMock } = await import('@/test/mocks/supabase');
  return { supabase: createSupabaseMock() };
});

import { PUBLISHED_EDITIONS } from '@/lib/benchmark-editions';
import { PUBLISHABLE_FAKE } from '@/test/fixtures/benchmark-edition';
import CrmCaptureBenchmark from '../CrmCaptureBenchmark';

const robots = () => document.querySelector('meta[name="robots"]')?.getAttribute('content');

beforeEach(() => {
  document.head.innerHTML = '';
});

describe('CrmCaptureBenchmark', () => {
  it('never publishes the fixture', () => {
    expect(JSON.stringify(PUBLISHED_EDITIONS)).not.toContain('Fake CRM');
  });

  it('is the noindexed 404 page while there is no edition', () => {
    render(<CrmCaptureBenchmark editions={[]} />);
    expect(screen.getByRole('heading', { level: 1, name: '404' })).toBeInTheDocument();
    expect(robots()).toContain('noindex');
    expect(document.body.textContent).not.toMatch(/benchmark/i);
  });

  it('shows a score or "not tested" for all twelve checks and every tool', () => {
    render(<CrmCaptureBenchmark editions={[PUBLISHABLE_FAKE]} />);
    expect(robots()).not.toContain('noindex');
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(12);
    const cells = (name: string) =>
      within(rows.find((row) => within(row).queryByRole('rowheader', { name }))!)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    expect(cells('Call and meeting logging')).toEqual([
      '12 of 120 wrong, 0 missing',
      '9 of 122 wrong, 1 missing',
      '12 of 120 wrong, 0 missing',
    ]);
    expect(cells('Stage-change provenance')[1]).toBe('not tested');
    expect(cells('Forecast variance')).toEqual(['not tested', 'not tested', 'not tested']);
  });

  it('states the method, dates the terms, links pricing and ends in the CTA', () => {
    render(<CrmCaptureBenchmark editions={[PUBLISHABLE_FAKE]} />);
    expect(screen.getByText(/No vendor paid for this test/)).toBeInTheDocument();
    for (const letter of ['A', 'B', 'C']) {
      expect(screen.getByRole('link', { name: `Fake CRM ${letter} pricing` })).toHaveAttribute(
        'href',
        `https://fake-${letter.toLowerCase()}.example/pricing`
      );
    }
    expect(screen.getAllByText(/read on January 8, 2027/)).toHaveLength(3);
    const cta = screen.getByRole('complementary', { name: 'What next' });
    expect(within(cta).getByRole('link')).toHaveAttribute(
      'href',
      '/book-audit?cta=crm-capture-benchmark'
    );
  });

  it('emits Dataset JSON-LD', async () => {
    render(<CrmCaptureBenchmark editions={[PUBLISHABLE_FAKE]} />);
    await waitFor(() => {
      const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')].map(
        (node) => JSON.parse(node.textContent || '{}')
      );
      expect(schemas).toContainEqual(
        expect.objectContaining({ '@type': 'Dataset', version: '2027-01-15' })
      );
    });
  });
});
