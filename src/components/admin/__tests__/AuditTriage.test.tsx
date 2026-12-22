import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@/test/test-utils';
import { SCORECARD_CHECKS } from '@/lib/scorecard';

const { rows, invokeEdgeFunction } = vi.hoisted(() => ({
  rows: {} as Record<string, { data: unknown; error: unknown }>,
  invokeEdgeFunction: vi.fn(),
}));
vi.mock('@/lib/edge-functions', () => ({ invokeEdgeFunction }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (name: string) => {
      const query: Record<string, unknown> = {};
      for (const method of ['select', 'not', 'neq', 'order', 'limit']) query[method] = () => query;
      query.then = (...args: Parameters<Promise<unknown>['then']>) =>
        Promise.resolve(rows[name]).then(...args);
      return query;
    },
  },
}));

import AuditTriage from '../AuditTriage';

const answers = Object.fromEntries(SCORECARD_CHECKS.map(({ id }) => [id, 1]));
const request = (id: string, email: string) => ({
  id,
  result_id: `result-${id}`,
  email,
  created_at: '2026-12-20T10:00:00Z',
  crm_audit_results: { answers },
});
const draft = (over = {}) => ({
  id: 'd1',
  report_request_id: 'r1',
  status: 'draft',
  content: {
    note: '',
    findings: [{ cite: 'call-logging', text: 'Most calls never reach the CRM.' }],
    firstFix: { cite: 'call-logging', text: 'Log calls automatically.' },
  },
  dropped: [{ text: 'Buy a new CRM.', cite: 'made-up', reason: 'cites nothing real' }],
  version: 3,
  provider: 'claude',
  model: 'a-model',
  last_error: null,
  sent_at: null,
  ...over,
});
const load = (requests: unknown[], drafts: unknown[]) => {
  rows.crm_audit_report_requests = { data: requests, error: null };
  rows.audit_triage_drafts = { data: drafts, error: null };
};

beforeEach(() => {
  invokeEdgeFunction.mockReset().mockResolvedValue({ data: { status: 'sent' }, error: null });
  load([request('r1', 'jane@example.com')], [draft()]);
});

describe('AuditTriage', () => {
  it('shows a pending draft beside the answers, with what was removed', async () => {
    render(<AuditTriage />);
    expect(await screen.findByText('jane@example.com')).toBeInTheDocument();
    expect(screen.getByText('To review')).toBeInTheDocument();
    expect(screen.getByText('Capture: Call and meeting logging')).toBeInTheDocument();
    expect(screen.getByLabelText('Call and meeting logging')).toHaveValue(
      'Most calls never reach the CRM.'
    );
    expect(screen.getByText('Buy a new CRM.')).toBeInTheDocument();
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it('marks a banned term and keeps the draft from being sent until it is gone', async () => {
    render(<AuditTriage />);
    const note = await screen.findByLabelText(/^Your note/);
    await userEvent.type(note, 'Unlocking your pipeline');
    expect(screen.getByText('Unlocking').tagName).toBe('MARK');
    const approve = screen.getByRole('button', { name: 'Approve and send' });
    expect(approve).toBeDisabled();

    await userEvent.clear(note);
    await userEvent.type(note, 'Hello Jane');
    expect(document.querySelector('mark')).toBeNull();
    await userEvent.click(approve);
    await waitFor(() => expect(invokeEdgeFunction).toHaveBeenCalledTimes(1));
    expect(invokeEdgeFunction).toHaveBeenCalledWith('generate-audit-triage', {
      body: {
        action: 'approve',
        draft_id: 'd1',
        version: 3,
        content: { ...draft().content, note: 'Hello Jane' },
      },
    });
  });

  it('asks for a draft only when told to', async () => {
    load([request('r1', 'jane@example.com')], []);
    render(<AuditTriage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Draft it' }));
    expect(invokeEdgeFunction).toHaveBeenCalledWith('generate-audit-triage', {
      body: { action: 'generate', result_id: 'result-r1' },
    });
  });

  it('offers no second send when delivery is unknown', async () => {
    load(
      [request('r1', 'jane@example.com')],
      [draft({ status: 'approved', last_error: 'It may have arrived.' })]
    );
    render(<AuditTriage />);
    expect(await screen.findByText('Approved, delivery unknown')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByText(/It may have arrived.*Look it up in Resend/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /send|draft it/i })).toBeNull();
  });

  it('tells a failed read from nobody having asked', async () => {
    rows.crm_audit_report_requests = { data: null, error: new Error('down') };
    render(<AuditTriage />);
    expect(await screen.findByText(/doesn't mean there are none/)).toBeInTheDocument();
    expect(screen.queryByText(/Nobody has asked/)).toBeNull();
  });
});
