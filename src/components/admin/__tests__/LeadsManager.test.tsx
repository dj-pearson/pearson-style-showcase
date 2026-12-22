import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';

/** A small in-memory stand-in that applies the filters the component sends. */
const h = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const state = {
    tables: {} as Record<string, Row[]>,
    refuseUpdates: false,
    failReads: false,
  };
  const from = (name: string) => {
    const filters: Array<[string, unknown]> = [];
    let patch: Row | null = null;
    let limit = Infinity;
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.order = () => b;
    b.limit = (n: number) => {
      limit = n;
      return b;
    };
    b.eq = (column: string, value: unknown) => {
      filters.push([column, value]);
      return b;
    };
    b.update = (values: Row) => {
      patch = values;
      return b;
    };
    b.then = (ok: (r: unknown) => unknown, bad: (e: unknown) => unknown) => {
      const hit = (state.tables[name] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
      let result: unknown = { data: hit.slice(0, limit), count: hit.length, error: null };
      if (patch) {
        if (state.refuseUpdates) result = { data: [], error: null };
        else {
          hit.forEach((r) => {
            state.tables.lead_stage_events.push({
              id: `e${state.tables.lead_stage_events.length}`,
              lead_table: name,
              lead_id: r.id,
              from_stage: r.stage,
              to_stage: patch!.stage,
              changed_at: '2026-12-20T10:00:00Z',
            });
            Object.assign(r, patch);
          });
        }
      } else if (state.failReads) {
        result = { data: null, count: null, error: { message: 'permission denied' } };
      }
      return Promise.resolve(result).then(ok, bad);
    };
    return b;
  };
  return { state, from };
});
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: h.from } }));

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));

import LeadsManager from '../LeadsManager';

const lead = (id: string, name: string, submitted_at: string, extra = {}) => ({
  id,
  name,
  email: `${id}@example.com`,
  submitted_at,
  stage: 'new',
  notification_status: 'sent',
  cta_id: null,
  ...extra,
});

beforeEach(() => {
  toast.mockReset();
  h.state.refuseUpdates = false;
  h.state.failReads = false;
  h.state.tables = {
    contact_submissions: [
      lead('c1', 'Casey', '2026-12-20T09:00:00Z', {
        subject: 'Consulting',
        message: 'Our pipeline is fiction.',
        notification_status: 'failed',
        cta_id: 'connect-form',
        utm_source: 'linkedin',
        utm_medium: 'share',
      }),
    ],
    audit_requests: [
      lead('a1', 'Alex', '2026-12-20T10:00:00Z', {
        seat_count: 12,
        crm: 'hubspot',
        ladder_rung: 1,
        biggest_complaint: 'Close dates are guesses.',
        cta_id: 'what-crm-automation-costs',
        referrer_url: 'https://www.google.com/',
      }),
      lead('a2', 'Ola', '2026-12-19T10:00:00Z', { seat_count: 200, crm: 'zoho', stage: 'lost' }),
    ],
    lead_stage_events: [],
  };
});

const rowOf = (name: string) => screen.getByText(name).closest('li')!;

describe('LeadsManager', () => {
  it('lists both tables together, newest first, with source and CTA', async () => {
    render(<LeadsManager />);
    await screen.findByText('Alex');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent?.slice(0, 5))).toEqual([
      'AlexA',
      'Casey',
      'OlaAu',
    ]);
    expect(rowOf('Alex')).toHaveTextContent('12 seats on HubSpot');
    expect(rowOf('Alex')).toHaveTextContent('Source: www.google.com');
    expect(rowOf('Alex')).toHaveTextContent('CTA: what-crm-automation-costs');
    expect(rowOf('Casey')).toHaveTextContent('Source: linkedin / share');
    expect(rowOf('Casey')).toHaveTextContent('Email to you failed');
    expect(rowOf('Alex')).not.toHaveTextContent('Email to you');
    expect(rowOf('Ola')).toHaveTextContent('Outside seat band');
  });

  it('changes a stage and shows when it happened', async () => {
    const user = userEvent.setup();
    render(<LeadsManager />);
    await user.selectOptions(await screen.findByLabelText('Stage for Alex'), 'booked');
    await waitFor(() => expect(h.state.tables.audit_requests[0].stage).toBe('booked'));
    await waitFor(() => expect(screen.getByLabelText('Stage for Alex')).toHaveValue('booked'));

    await user.click(screen.getByRole('button', { name: 'Details for Alex' }));
    expect(screen.getByText('Close dates are guesses.')).toBeInTheDocument();
    expect(await screen.findByText(/new to booked/)).toHaveTextContent('Dec 20, 2026');
  });

  it('reports a refused change instead of showing it as saved', async () => {
    h.state.refuseUpdates = true;
    const user = userEvent.setup();
    render(<LeadsManager />);
    await user.selectOptions(await screen.findByLabelText('Stage for Alex'), 'won');
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Stage not changed' }))
    );
    await waitFor(() => expect(screen.getByLabelText('Stage for Alex')).toHaveValue('new'));
  });

  it('filters by stage', async () => {
    const user = userEvent.setup();
    render(<LeadsManager />);
    await screen.findByText('Alex');
    await user.selectOptions(screen.getByLabelText('Filter by stage'), 'lost');
    await waitFor(() => expect(screen.queryByText('Alex')).toBeNull());
    expect(screen.getByText('Ola')).toBeInTheDocument();
  });

  it('does not present a failed read as an empty list', async () => {
    h.state.failReads = true;
    render(<LeadsManager />);
    expect(await screen.findByText(/couldn't be loaded/)).toBeInTheDocument();
    expect(screen.queryByText('No leads yet.')).toBeNull();
  });
});
