import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen } from '@/test/test-utils';
import type { SupabaseMock } from '@/test/mocks/supabase';

vi.mock('@/integrations/supabase/client', async () => {
  const { createSupabaseMock } = await import('@/test/mocks/supabase');
  return { supabase: createSupabaseMock() };
});

import { supabase } from '@/integrations/supabase/client';
import { LiveActivityFeed } from '../LiveActivityFeed';

const mock = supabase as unknown as SupabaseMock;
const now = () => new Date().toISOString();

beforeEach(() => mock.resetTableResults());

describe('LiveActivityFeed', () => {
  it('shows contact messages and audit requests it reads', async () => {
    mock.setTableResult('contact_submissions', {
      data: [{ id: 'c1', name: 'Jane', subject: 'Consulting', submitted_at: now() }],
      error: null,
    });
    mock.setTableResult('audit_requests', {
      data: [{ id: 'a1', name: 'Sam', seat_count: 12, submitted_at: now() }],
      error: null,
    });
    render(<LiveActivityFeed />);
    expect(await screen.findByText('Contact Form Submitted')).toBeInTheDocument();
    expect(screen.getByText('Consulting')).toBeInTheDocument();
    expect(screen.getByText('Sam, 12 seats')).toBeInTheDocument();
  });

  it('adds a contact_submissions row the moment it is inserted', async () => {
    render(<LiveActivityFeed />);
    expect(await screen.findByText(/no recent activity/i)).toBeInTheDocument();

    const on = (mock.channel() as { on: ReturnType<typeof vi.fn> }).on;
    const handler = on.mock.calls
      .filter((call) => (call[1] as { table: string }).table === 'contact_submissions')
      .pop()![2] as (payload: unknown) => void;
    act(() => handler({ new: { id: 'c2', name: 'Lee', subject: 'Hello', submitted_at: now() } }));

    expect(screen.getByText('Contact Form Submitted')).toBeInTheDocument();
    expect(screen.getByText('Hello')).toBeInTheDocument();
  });
});
