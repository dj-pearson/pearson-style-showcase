import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@/test/test-utils';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));

import FunnelReport, { type FunnelReportData } from '../FunnelReport';

const REPORT: FunnelReportData = {
  events: [
    { event: 'article_viewed', events: 9, sessions: 4, first_recorded_on: '2020-01-01' },
    { event: 'audit_cta_clicked', events: 2, sessions: 2, first_recorded_on: '2020-01-01' },
    // Recorded before the range, nothing in it: a zero that is known.
    { event: 'audit_requested', events: 0, sessions: 0, first_recorded_on: '2020-01-01' },
  ],
  overlap: [{ from_event: 'article_viewed', to_event: 'audit_cta_clicked', sessions: 1 }],
  articles: [{ slug: 'crm-costs', sessions: 4, audit_clicks: 1, audit_requests: 0 }],
  leads: { audit_requests: 3, booked: 1 },
};
const EMPTY: FunnelReportData = {
  events: [],
  overlap: [],
  articles: [],
  leads: { audit_requests: 0, booked: 0 },
};

const row = async (name: string) => (await screen.findByText(name)).closest('tr')!;
const cells = async (name: string) =>
  within(await row(name))
    .getAllByRole('cell')
    .slice(1)
    .map((cell) => cell.textContent);

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: REPORT, error: null });
});

describe('FunnelReport', () => {
  it('shows counts, and conversion from visits that reached both steps', async () => {
    render(<FunnelReport />);
    expect(await cells('Article read for 5 seconds')).toEqual(['4', '9', 'First step']);
    // 2 visits clicked, but only 1 of the 4 readers did.
    expect(await cells('Audit button clicked')).toEqual(['2', '2', '25% (1 of 4)']);
  });

  it('keeps a known zero, no data and not built apart', async () => {
    render(<FunnelReport />);
    expect(await cells('Audit questions sent')).toEqual(['0', '0', '0% (0 of 2)']);
    expect(await cells('Calendar opened')).toEqual([
      'Unmeasured: no events recorded in this range',
      'Unmeasured',
    ]);
    expect(await cells('Scorecard finished')).toEqual([
      'Unmeasured: no events recorded in this range',
      'Unmeasured',
    ]);
    expect(await cells('Payment')).toEqual(['Unmeasured: not built yet', 'Unmeasured']);
    expect(await cells('ROI calculated')).toEqual(['Unmeasured: no events recorded in this range']);
  });

  it('shows no zero in any step when nothing was recorded', async () => {
    const quiet = REPORT.events.map((e) => ({ ...e, events: 0, sessions: 0 }));
    for (const events of [[], quiet]) {
      rpc.mockResolvedValue({ data: { ...EMPTY, events }, error: null });
      const { unmount } = render(<FunnelReport />);
      expect(await cells('Article read for 5 seconds')).toEqual([
        'Unmeasured: no events recorded in this range',
        'First step',
      ]);
      expect(screen.queryByRole('cell', { name: '0' })).toBeNull();
      unmount();
    }
  });

  it('says who is missing without giving a number, and quotes the saved leads', async () => {
    render(<FunnelReport />);
    expect(await screen.findByText(/lead list holds 3 audit requests/)).toBeInTheDocument();
    expect(screen.getByText(/their share is unknown/).textContent).not.toMatch(/\d/);
  });

  it('asks for the chosen dates and refuses a reversed range', async () => {
    render(<FunnelReport />);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-30' } });
    await waitFor(() =>
      expect(rpc).toHaveBeenLastCalledWith('funnel_report', {
        p_from: '2026-11-01',
        p_to: '2026-11-30',
      })
    );
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-05' } });
    expect(await screen.findByText(/start date on or before/)).toHaveRole('alert');
  });

  it('reports a failed load as a failure, not as no visits', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'needs MFA' } });
    render(<FunnelReport />);
    expect(await screen.findByText(/couldn't be loaded/)).toHaveRole('alert');
    expect(screen.queryByText(/Unmeasured/)).toBeNull();
  });
});
