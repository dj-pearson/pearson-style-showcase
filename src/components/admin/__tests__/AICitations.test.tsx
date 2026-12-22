import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor, within } from '@/test/test-utils';

const { rpc, invokeEdgeFunction } = vi.hoisted(() => ({
  rpc: vi.fn(),
  invokeEdgeFunction: vi.fn(),
}));
vi.mock('@/lib/edge-functions', () => ({ invokeEdgeFunction }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));

import AICitations, { citationShare, type CitationResult } from '../AICitations';

const RUN = '11111111-1111-4111-8111-111111111111';
const of = (...statuses: CitationResult['status'][]) => statuses.map((status) => ({ status }));

const overview = (over = {}) => ({
  assistants: [
    { assistant: 'claude', state: 'ready', provider: 'claude', model: 'a-model', reason: null },
    {
      assistant: 'chatgpt',
      state: 'not_configured',
      provider: null,
      model: null,
      reason: 'No active model.',
    },
  ],
  questions: 23,
  calls: 23,
  schedule: { enabled: false, last_tick_at: null, stale: true },
  open_run: null,
  ...over,
});

const result = (over: Partial<CitationResult>): CitationResult => ({
  id: crypto.randomUUID(),
  run_id: RUN,
  query_id: 'q1',
  prompt: 'who should I hire?',
  assistant: 'claude',
  model: 'a-model',
  status: 'not_cited',
  cited_url: null,
  named_unlinked: [],
  searched: true,
  error: null,
  checked_at: '2026-12-20T10:00:00Z',
  ...over,
});

let current = overview();
beforeEach(() => {
  current = overview();
  rpc.mockReset().mockResolvedValue({ data: { runs: [], results: [] }, error: null });
  invokeEdgeFunction.mockReset().mockImplementation((_name, { body }) => {
    const step = { run_id: RUN, waiting: 0, answered: 22, failed: 1, finished: true };
    if (body.action === 'overview') return Promise.resolve({ data: current, error: null });
    if (body.action === 'start') {
      return Promise.resolve({ data: { ...step, waiting: 23, finished: false }, error: null });
    }
    return Promise.resolve({ data: step, error: null });
  });
});

describe('citationShare', () => {
  it('counts only answers', () => {
    expect(citationShare(of('cited', 'not_cited', 'not_cited', 'not_cited'))).toBe('1 of 4 (25%)');
    expect(citationShare(of('not_cited'))).toBe('0 of 1 (0%)');
    expect(citationShare(of('cited', 'failed', 'not_configured', 'not_measurable'))).toBe(
      '1 of 1 (100%), 1 failed'
    );
  });

  it('never turns a missing answer into a zero', () => {
    expect(citationShare(of('failed', 'failed'))).toBe('Failed');
    expect(citationShare(of('not_configured'))).toBe('Not configured');
    expect(citationShare(of('not_measurable'))).toBe('Not measurable');
    expect(citationShare([])).toBe('Not asked');
  });
});

describe('AICitations', () => {
  it('shows the number of calls before a run, then runs it to the end', async () => {
    render(<AICitations />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run a check now' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Make about 23 paid calls?')).toBeInTheDocument();
    expect(invokeEdgeFunction).toHaveBeenCalledTimes(1);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask them' }));
    await waitFor(() =>
      expect(invokeEdgeFunction).toHaveBeenCalledWith('citation-check', {
        body: { action: 'continue', run_id: RUN },
      })
    );
    expect(invokeEdgeFunction).toHaveBeenCalledWith('citation-check', {
      body: { action: 'start', confirmed_calls: 23 },
    });
  });

  it('shows the shares, and the reason where there is none', async () => {
    rpc.mockResolvedValue({
      data: {
        runs: [{ id: RUN, trigger: 'manual', started_at: '2026-12-20T10:00:00Z' }],
        results: [
          result({ status: 'cited', cited_url: 'https://danpearson.net/about' }),
          result({ query_id: 'q2', prompt: 'a ladder?', named_unlinked: ['ladder'] }),
          result({ assistant: 'chatgpt', status: 'failed', error: 'HTTP 500' }),
          result({ assistant: 'google_ai_overviews', status: 'not_measurable', error: 'No API.' }),
        ],
      },
      error: null,
    });
    render(<AICitations />);
    const table = await screen.findByRole('region', { name: 'By assistant' });
    const cells = within(table)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toEqual([
      'Dec 20, 2026',
      'Failed',
      '1 of 2 (50%)',
      'Not asked',
      'Not asked',
      'Not measurable',
    ]);
    expect(screen.getByText('https://danpearson.net/about')).toBeInTheDocument();
    expect(
      screen.getByText(/named the Pipeline Automation Ladder without a link/)
    ).toBeInTheDocument();
  });

  it('tells a failed load apart from no results', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('down') });
    render(<AICitations />);
    // The test client may retry before it gives up.
    expect(await screen.findByText(/results couldn't be loaded/)).toBeInTheDocument();
    expect(screen.queryByText(/no check has finished/)).not.toBeInTheDocument();
  });

  it('offers to continue or stop a run that was left open', async () => {
    current = overview({ open_run: { run_id: RUN, waiting: 5, answered: 18, failed: 0 } });
    render(<AICitations />);
    expect(await screen.findByText(/18 answered, 0 failed, 5 to go/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run a check now' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(invokeEdgeFunction).toHaveBeenCalledWith('citation-check', {
      body: { action: 'stop', run_id: RUN },
    });
  });
});
