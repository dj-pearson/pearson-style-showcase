import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ComponentType } from 'react';
import { render, screen, waitFor } from '@/test/test-utils';
import type { SupabaseMock } from '@/test/mocks/supabase';

vi.mock('@/integrations/supabase/client', async () => {
  const { createSupabaseMock } = await import('@/test/mocks/supabase');
  return { supabase: createSupabaseMock() };
});
vi.mock('@/integrations/supabase/public-client', () => import('@/test/mocks/public-client'));

import { supabase } from '@/integrations/supabase/client';
import CaseStudies from '../CaseStudies';
import CurrentVentures from '../CurrentVentures';

const mock = supabase as unknown as SupabaseMock;

const venture = {
  id: 'v1',
  name: 'Brikly',
  tagline: null,
  description: 'Construction software',
  logo_url: null,
  screenshot_url: null,
  tech_stack: [],
  status: 'live',
  live_url: 'https://example.com',
  github_url: null,
  metrics: null,
  featured: true,
  launch_date: null,
};

const caseStudy = {
  id: 'c1',
  title: 'Call capture for a 12-seat team',
  category: 'CRM',
  description: 'What was built',
  challenge: null,
  solution: null,
  results: [],
  technologies: [],
  icon_name: 'Code',
  gradient: '',
  link: null,
  display_order: 1,
};

const sections: [string, string, ComponentType, { id: string }, string][] = [
  ['Current Ventures', 'ventures', CurrentVentures, venture, 'Brikly'],
  ['Case Studies', 'case_studies', CaseStudies, caseStudy, 'Call capture for a 12-seat team'],
];

beforeEach(() => {
  mock.resetTableResults();
  vi.mocked(supabase.from).mockClear();
});

describe.each(sections)('%s section', (heading, table, Section, row, rowTitle) => {
  it('renders nothing, heading included, when the table has no rows', async () => {
    mock.setTableResult(table, { data: [], error: null });
    render(
      <div data-testid="slot">
        <Section />
      </div>
    );

    await waitFor(() => expect(supabase.from).toHaveBeenCalledWith(table));
    // Let the resolved query reach the component before asserting on absence.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByTestId('slot')).toBeEmptyDOMElement();
  });

  it('renders its heading and the row when there is one', async () => {
    mock.setTableResult(table, { data: [row], error: null });
    render(<Section />);

    expect(await screen.findByRole('heading', { level: 2, name: heading })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: rowTitle })).toBeInTheDocument();
  });
});
