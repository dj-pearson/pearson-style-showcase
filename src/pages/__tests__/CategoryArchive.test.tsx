import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Routes, Route } from 'react-router-dom';
import { render, screen, waitFor } from '@/test/test-utils';
import type { SupabaseMock } from '@/test/mocks/supabase';

vi.mock('@/integrations/supabase/client', async () => {
  const { createSupabaseMock } = await import('@/test/mocks/supabase');
  return { supabase: createSupabaseMock() };
});
vi.mock('@/integrations/supabase/public-client', () => import('@/test/mocks/public-client'));

import { supabase } from '@/integrations/supabase/client';
import CategoryArchive from '../CategoryArchive';
import TagArchive from '../TagArchive';

const mock = supabase as unknown as SupabaseMock;

const robots = () => document.querySelector('meta[name="robots"]')?.getAttribute('content');
const canonical = () => document.querySelector('link[rel="canonical"]')?.getAttribute('href');

beforeEach(() => {
  mock.resetTableResults();
  mock.setTableResult('articles', { data: [], error: null });
});

describe('archive pages', () => {
  it('marks an empty category archive noindex', async () => {
    render(
      <Routes>
        <Route path="/news/category/:category" element={<CategoryArchive />} />
      </Routes>,
      { initialEntries: ['/news/category/no-such-category-xyz'] }
    );

    expect(await screen.findByText('No articles found')).toBeInTheDocument();
    await waitFor(() => expect(robots()).toBe('noindex, follow'));
  });

  const row = (slug: string, author: string) => ({
    id: slug,
    slug,
    title: slug,
    author,
    category: 'Technology',
    tags: ['Gadgets'],
    created_at: '2026-01-01T00:00:00Z',
  });

  it.each([
    ['category', '/news/category/Technology'],
    ['tag', '/news/tag/gadgets'],
  ])('indexes a %s archive only when one of its articles is indexed', async (_kind, path) => {
    const view = () =>
      render(
        <Routes>
          <Route path="/news/category/:category" element={<CategoryArchive />} />
          <Route path="/news/tag/:tag" element={<TagArchive />} />
        </Routes>,
        { initialEntries: [path] }
      );

    mock.setTableResult('articles', { data: [row('a', 'AI Content Generator')], error: null });
    const first = view();
    await waitFor(() => expect(robots()).toBe('noindex, follow'));
    expect(screen.queryByText('No articles found')).not.toBeInTheDocument();
    first.unmount();

    mock.setTableResult('articles', {
      data: [row('a', 'AI Content Generator'), row('b', 'Dan Pearson')],
      error: null,
    });
    view();
    await screen.findByText('b');
    await waitFor(() => expect(robots()).toBe('index, follow'));
  });

  it('normalises an escaped, mixed-case tag before building the canonical', async () => {
    render(
      <Routes>
        <Route path="/news/tag/:tag" element={<TagArchive />} />
      </Routes>,
      { initialEntries: ['/news/tag/Nothing%2520Tagged%2520Xyz'] }
    );

    await waitFor(() =>
      expect(canonical()).toBe('https://danpearson.net/news/tag/nothing-tagged-xyz')
    );
  });
});
