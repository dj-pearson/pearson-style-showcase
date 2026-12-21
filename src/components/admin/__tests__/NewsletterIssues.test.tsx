import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({
  issues: [] as Record<string, unknown>[],
  writes: [] as unknown[][],
  invoke: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => {
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'order', 'range', 'eq', 'single']) b[m] = () => b;
      for (const m of ['insert', 'update', 'delete']) {
        b[m] = (...args: unknown[]) => {
          h.writes.push([m, ...args]);
          return b;
        };
      }
      b.then = (ok: (r: unknown) => unknown) =>
        Promise.resolve({ data: h.issues, error: null }).then(ok);
      return b;
    },
  },
}));
vi.mock('@/lib/edge-functions', () => ({ invokeEdgeFunction: h.invoke }));

import NewsletterIssues from '../NewsletterIssues';

const issue = (extra: Record<string, unknown> = {}) => ({
  id: 'i1',
  subject: 'First issue',
  body_markdown: 'Hello',
  content_hash: 'v1',
  tested_hash: 'v1',
  tested_to: 'admin@example.com',
  status: 'draft',
  approved_at: null,
  last_error: null,
  created_at: '2026-12-21T10:00:00Z',
  ...extra,
});

type Body = { action: string } & Record<string, unknown>;
let replies: Record<string, (body: Body) => unknown>;
const sentBodies = (action: string) =>
  h.invoke.mock.calls.map((c) => c[1].body as Body).filter((b) => b.action === action);

beforeEach(() => {
  h.issues = [issue()];
  h.writes = [];
  replies = {
    overview: () => ({ enabled: true, missing: [], counts: [] }),
    audience: () => ({ double_opt_in: 12, legacy: 5 }),
  };
  h.invoke.mockReset();
  h.invoke.mockImplementation(async (_fn: string, { body }: { body: Body }) => {
    try {
      return { data: replies[body.action]?.(body) ?? {}, error: null };
    } catch (error) {
      return { data: null, error };
    }
  });
});

describe('NewsletterIssues', () => {
  it('blocks test and send while sending is off, and names what is missing', async () => {
    replies.overview = () => ({
      enabled: false,
      missing: ['NEWSLETTER_POSTAL_ADDRESS'],
      counts: [],
    });
    render(<NewsletterIssues />);
    expect(await screen.findByText(/Sending is off/)).toHaveTextContent(
      /NEWSLETTER_SEND_ENABLED.*NEWSLETTER_POSTAL_ADDRESS/
    );
    expect(await screen.findByRole('button', { name: 'Send me a test' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send to list' })).toBeDisabled();
  });

  it('will not offer a send for an untested draft or one edited since its test', async () => {
    h.issues = [
      issue({ id: 'a', tested_hash: null, tested_to: null }),
      issue({ id: 'b', content_hash: 'v2' }),
    ];
    render(<NewsletterIssues />);
    expect(await screen.findByText('Not tested yet.')).toBeInTheDocument();
    expect(screen.getByText('Edited since the last test, so it needs another.')).toBeVisible();
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Send me a test' })[0]).toBeEnabled()
    );
    for (const button of screen.getAllByRole('button', { name: 'Send to list' })) {
      expect(button).toBeDisabled();
    }
  });

  it('confirms with the recipient count, leaving older signups out unless ticked', async () => {
    const user = userEvent.setup();
    render(<NewsletterIssues />);
    const open = await screen.findByRole('button', { name: 'Send to list' });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);

    expect(await screen.findByRole('button', { name: 'Send to 12 people' })).toBeInTheDocument();
    expect(sentBodies('start')).toHaveLength(0);

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Send to 17 people' }));
    await waitFor(() => expect(sentBodies('start')).toHaveLength(1));
    expect(sentBodies('start')[0]).toEqual({
      action: 'start',
      issue_id: 'i1',
      content_hash: 'v1',
      confirmed_count: 17,
      include_legacy: true,
    });
  });

  it('shows why a start was refused and asks again with the new count', async () => {
    const user = userEvent.setup();
    let size = 12;
    replies.audience = () => ({ double_opt_in: size, legacy: 0 });
    replies.start = () => {
      size = 13;
      throw new Error('The list changed.');
    };
    render(<NewsletterIssues />);
    const open = await screen.findByRole('button', { name: 'Send to list' });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    await user.click(await screen.findByRole('button', { name: 'Send to 12 people' }));

    expect(await screen.findByText('The list changed.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Send to 13 people' })).toBeInTheDocument();
    expect(sentBodies('start')).toHaveLength(1);
  });

  it('reports unknown deliveries apart from sent ones, and can stop a send', async () => {
    const user = userEvent.setup();
    h.issues = [issue({ status: 'sending', approved_at: '2026-12-21T11:00:00Z' })];
    replies.overview = () => ({
      enabled: false,
      missing: [],
      counts: [
        { issue_id: 'i1', nurture_step: null, status: 'sent', count: 40 },
        { issue_id: 'i1', nurture_step: null, status: 'unknown', count: 2 },
      ],
    });
    render(<NewsletterIssues />);
    expect(await screen.findByText(/40 sent, 2 unknown/)).toBeInTheDocument();
    expect(screen.getByText(/may or may not have arrived/)).toBeInTheDocument();
    // Stopping works even with sending off.
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(sentBodies('stop')).toHaveLength(1));
  });

  it('saves a new draft without touching status or test columns', async () => {
    const user = userEvent.setup();
    render(<NewsletterIssues />);
    await user.click(screen.getByRole('button', { name: 'New issue' }));
    await user.type(screen.getByLabelText('Subject'), 'Second');
    await user.type(screen.getByLabelText('Body'), 'Text');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(h.writes).toEqual([['insert', { subject: 'Second', body_markdown: 'Text' }]])
    );
  });
});
