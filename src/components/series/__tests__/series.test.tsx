import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SERIES_ENTRIES } from '@/content/series-index.generated';
import { articleCta } from '@/lib/article-cta';
import { searchStaticArticles } from '@/lib/static-articles';
import Teardown from '@/pages/Teardown';
import Teardowns from '@/pages/Teardowns';
import SeriesSections from '../SeriesList';

const { recordFunnelEvent } = vi.hoisted(() => ({ recordFunnelEvent: vi.fn() }));
vi.mock('@/lib/funnel-events', async (original) => ({
  ...(await original<typeof import('@/lib/funnel-events')>()),
  recordFunnelEvent,
}));

/**
 * The generated modules as they would be with the fixture teardowns in
 * content/: one published, one not. Read back from the text the generator
 * writes, so this covers the path from markdown to page.
 */
async function generated(which: 'renderSeriesIndexModule' | 'renderSeriesModule') {
  // @ts-expect-error - plain .mjs script, no types
  const generator = await import('../../../../scripts/generate-article-fallback.mjs');
  // @ts-expect-error - plain .mjs script, no types
  const { readSeries } = await import('../../../../scripts/lib/content.mjs');
  const dirs = { teardowns: 'scripts/__tests__/fixtures/series/teardowns' };
  const text: string = generator[which](readSeries({ dirs }));
  // Each module ends in one JSON literal.
  const json = /= ([[{][\s\S]*);\s*$/.exec(text.slice(text.lastIndexOf('export const')))?.[1];
  return JSON.parse(json ?? '');
}
vi.mock('@/content/series-index.generated', async () => ({
  SERIES_ENTRIES: await generated('renderSeriesIndexModule'),
}));
vi.mock('@/content/series-bodies.generated', async () => ({
  SERIES_BODIES: await generated('renderSeriesModule'),
}));

const show = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/teardowns" element={<Teardowns />} />
          <Route path="/teardowns/:slug" element={<Teardown />} />
          <Route path="/topics" element={<SeriesSections />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

beforeEach(() => recordFunnelEvent.mockReset());

describe('a series with one published entry', () => {
  it('lists it and links to it, without the draft', () => {
    expect(SERIES_ENTRIES.map(({ slug }) => slug)).toEqual(['zebra-published']);
    for (const path of ['/teardowns', '/topics']) {
      const { unmount } = show(path);
      expect(screen.getByRole('link', { name: 'Zebra published' })).toHaveAttribute(
        'href',
        '/teardowns/zebra-published'
      );
      expect(screen.queryByText(/zebra draft/i)).toBeNull();
      unmount();
    }
  });

  it('shows the entry with its facts, body, screenshot and next step', async () => {
    show('/teardowns/zebra-published');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Zebra published');
    expect(screen.getByText('Unmeasured. No figure.')).toBeInTheDocument();
    expect(screen.getByText(/Not client work/)).toBeInTheDocument();
    expect(await screen.findByText('Body of zebra-published.')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'What next' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All teardowns' })).toHaveAttribute(
      'href',
      '/teardowns'
    );
  });

  it('offers the export as a download and counts it', async () => {
    show('/teardowns/zebra-published');
    const link = screen.getByRole('link', { name: /Download the workflow/ });
    expect(link).toHaveAttribute('href', '/teardowns/exports/zebra-published.json');
    expect(link).toHaveAttribute('download', 'zebra-published.json');
    link.addEventListener('click', (event) => event.preventDefault());
    await userEvent.click(link);
    expect(recordFunnelEvent).toHaveBeenCalledWith('export_downloaded', {
      slug: 'zebra-published',
    });
  });

  it.each(['zebra-draft', 'nothing-here'])('answers /teardowns/%s with not found', (slug) => {
    show(`/teardowns/${slug}`);
    expect(screen.queryByText(/zebra draft/i)).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/404|not found/i);
  });

  it('is found by search at its own address, and the draft is not', () => {
    const hits = searchStaticArticles('zebra');
    expect(hits.map(({ href }) => href)).toEqual(['/teardowns/zebra-published']);
  });

  it('gets the call to action its frontmatter names', () => {
    expect(articleCta('zebra-published')).toMatchObject({ kind: 'link' });
  });
});
