import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/test-utils';
import type { SupabaseMock } from '@/test/mocks/supabase';

vi.mock('@/integrations/supabase/client', async () => {
  const { createSupabaseMock } = await import('@/test/mocks/supabase');
  return { supabase: createSupabaseMock() };
});
vi.mock('@/integrations/supabase/public-client', () => import('@/test/mocks/public-client'));

import { supabase } from '@/integrations/supabase/client';
import About from '@/pages/About';
import AuthorByline from '../AuthorByline';

const mock = supabase as unknown as SupabaseMock;

const POSITION = 'AI CRM Automation Consultant';

// The profile_settings row as production served it on 2026-12-21.
const staleProfile = {
  availability_status: 'available',
  location: 'Des Moines Metropolitan Area',
  years_experience: 15,
  email: 'marker@example.com',
  bio_headline: 'Bridging the gap between sales and technology',
  bio_subheadline:
    'With 15+ years closing deals and a passion for AI-powered automation, I build products that actually sell.',
};

beforeEach(() => {
  mock.resetTableResults();
});

describe('how Dan is described from profile_settings', () => {
  it('byline shows the CRM automation position over the stale row', async () => {
    mock.setTableResult('profile_settings', { data: staleProfile, error: null });
    render(<AuthorByline />);

    // The email link proves the row has loaded, not just the defaults.
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Email' })).toHaveAttribute(
        'href',
        'mailto:marker@example.com'
      )
    );
    expect(screen.getByText(POSITION)).toBeInTheDocument();
    expect(screen.getByText(/automate the reporting layer/i)).toBeInTheDocument();
    expect(screen.queryByText(/bridging the gap|closing deals/i)).toBeNull();
  });

  it('/about shows the CRM automation position over the stale row', async () => {
    mock.setTableResult('profile_settings', { data: staleProfile, error: null });
    render(<About />);

    expect(await screen.findByText(POSITION)).toBeInTheDocument();
    expect(screen.getByText(/^Capture-layer automation for revenue teams/)).toBeInTheDocument();
    expect(screen.queryByText(/bridging the gap|closing deals/i)).toBeNull();
  });

  it('still shows text the owner has since typed into Profile Settings', async () => {
    mock.setTableResult('profile_settings', {
      data: { ...staleProfile, bio_headline: 'RevOps engineer', bio_subheadline: 'New bio.' },
      error: null,
    });
    render(<AuthorByline />);

    expect(await screen.findByText('RevOps engineer')).toBeInTheDocument();
    expect(screen.getByText('New bio.')).toBeInTheDocument();
  });
});
