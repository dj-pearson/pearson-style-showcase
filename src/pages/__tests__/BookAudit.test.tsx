import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Routes, Route } from 'react-router-dom';
import { render, screen, waitFor } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';
import type { SupabaseMock } from '@/test/mocks/supabase';

vi.mock('@/integrations/supabase/client', async () => {
  const { createSupabaseMock } = await import('@/test/mocks/supabase');
  return { supabase: createSupabaseMock() };
});
vi.mock('@/integrations/supabase/public-client', () => import('@/test/mocks/public-client'));

const { invokeEdgeFunction } = vi.hoisted(() => ({ invokeEdgeFunction: vi.fn() }));
vi.mock('@/lib/edge-functions', () => ({ invokeEdgeFunction }));

import { supabase } from '@/integrations/supabase/client';
import { AUDIT_SEAT_BAND, PIPELINE_AUTOMATION_LADDER } from '@/lib/crm-automation';
import BookAudit from '../BookAudit';
import AICrmAutomation from '../AICrmAutomation';
import Connect from '../Connect';

const mock = supabase as unknown as SupabaseMock;
const SCHEDULER = 'https://calendly.com/example/audit';

const setScheduler = (calendly_url: string | null) =>
  mock.setTableResult('profile_settings', { data: { calendly_url }, error: null });

const renderPage = (entry = '/book-audit') =>
  render(
    <Routes>
      <Route path="/book-audit" element={<BookAudit />} />
    </Routes>,
    { initialEntries: [entry] }
  );

type User = ReturnType<typeof userEvent.setup>;

async function fill(user: User, seats = '12') {
  await user.type(screen.getByLabelText(/how many people/i), seats);
  await user.selectOptions(screen.getByLabelText(/which crm/i), 'pipedrive');
  await user.click(screen.getByRole('radio', { name: /rules/i }));
  await user.type(screen.getByLabelText(/pipeline get wrong/i), 'Close dates are guesses.');
  await user.type(screen.getByLabelText('Name'), 'Jane Doe');
  await user.type(screen.getByLabelText('Work email'), 'jane@example.com');
}

const send = (user: User) => user.click(screen.getByRole('button', { name: /send my answers/i }));
const sentBody = (call = 0) => invokeEdgeFunction.mock.calls[call][1].body;
const pickATime = () => screen.queryByRole('link', { name: /pick a time/i });

beforeEach(() => {
  mock.resetTableResults();
  setScheduler(SCHEDULER);
  invokeEdgeFunction.mockReset();
  invokeEdgeFunction.mockResolvedValue({ data: { success: true, notified: true }, error: null });
});

describe('BookAudit', () => {
  it('offers every ladder rung', () => {
    renderPage();
    const rungs = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(rungs.map((r) => Number(r.value))).toEqual(
      PIPELINE_AUTOMATION_LADDER.map((r) => r.rung)
    );
  });

  it('stores the answers, then links to the scheduler for a team in the band', async () => {
    let release: (value: unknown) => void = () => {};
    invokeEdgeFunction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const user = userEvent.setup();
    renderPage('/book-audit?cta=what-crm-automation-costs&scorecard=res_1');
    await fill(user);
    await send(user);

    await waitFor(() => expect(invokeEdgeFunction).toHaveBeenCalledTimes(1));
    expect(pickATime()).toBeNull();
    release({ data: { success: true, notified: true }, error: null });

    const link = await screen.findByRole('link', { name: /pick a time/i });
    expect(link).toHaveAttribute('href', SCHEDULER);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(screen.getByText(/i'll email times to/i)).toBeInTheDocument();
    expect(document.querySelector('script[src*="calendly"], iframe')).toBeNull();

    expect(invokeEdgeFunction.mock.calls[0][0]).toBe('submit-audit-request');
    expect(sentBody()).toMatchObject({
      seat_count: 12,
      crm: 'pipedrive',
      ladder_rung: 1,
      biggest_complaint: 'Close dates are guesses.',
      cta_id: 'what-crm-automation-costs',
      scorecard_result_id: 'res_1',
      attribution: { landing_page: expect.any(String) },
    });
  });

  it('sends the intent the link carried, and none otherwise', async () => {
    const user = userEvent.setup();
    const { unmount } = renderPage('/book-audit?cta=agent-supervision&intent=supervision');
    await fill(user);
    await send(user);
    await waitFor(() => expect(invokeEdgeFunction).toHaveBeenCalledTimes(1));
    expect(sentBody()).toMatchObject({ intent: 'supervision', cta_id: 'agent-supervision' });
    unmount();

    renderPage();
    await fill(user);
    await send(user);
    await waitFor(() => expect(invokeEdgeFunction).toHaveBeenCalledTimes(2));
    expect(sentBody(1).intent).toBeNull();
  });

  it.each([null, '', 'http://calendly.com/x', 'javascript:alert(1)', 'not a url'])(
    'says Dan will email times when the scheduler is %j',
    async (url) => {
      setScheduler(url);
      const user = userEvent.setup();
      renderPage();
      await fill(user);
      await send(user);
      expect(await screen.findByText(/dan will email times to/i)).toBeInTheDocument();
      expect(pickATime()).toBeNull();
    }
  );

  it.each([AUDIT_SEAT_BAND.min - 1, AUDIT_SEAT_BAND.max + 1])(
    'gives %i seats the reason and the newsletter, never the scheduler',
    async (seats) => {
      const user = userEvent.setup();
      renderPage();
      await fill(user, String(seats));
      const reason = `The audit is built for teams of ${AUDIT_SEAT_BAND.min} to ${AUDIT_SEAT_BAND.max} seats`;
      expect(screen.getByText(new RegExp(reason))).toBeInTheDocument();

      await send(user);
      expect(await screen.findByText('The pipeline notes')).toBeInTheDocument();
      expect(screen.getByText(new RegExp(reason))).toBeInTheDocument();
      expect(pickATime()).toBeNull();
      expect(sentBody().seat_count).toBe(seats);
    }
  );

  it.each([AUDIT_SEAT_BAND.min, AUDIT_SEAT_BAND.max])('counts %i seats as in band', async (n) => {
    const user = userEvent.setup();
    renderPage();
    await fill(user, String(n));
    expect(screen.queryByText(/the audit is built for teams/i)).toBeNull();
    await send(user);
    expect(await screen.findByRole('link', { name: /pick a time/i })).toBeInTheDocument();
  });

  it('keeps the answers and gives the address when saving fails, and retries as the same lead', async () => {
    invokeEdgeFunction.mockResolvedValue({ data: null, error: new Error('500 internal') });
    const user = userEvent.setup();
    renderPage();
    await fill(user);
    await send(user);

    const alert = await screen.findByText(/weren't saved/i);
    expect(alert).toHaveTextContent('dan@danpearson.net');
    expect(screen.queryByText(/500 internal/)).toBeNull();
    expect(pickATime()).toBeNull();
    expect(screen.getByLabelText('Name')).toHaveValue('Jane Doe');

    await send(user);
    await waitFor(() => expect(invokeEdgeFunction).toHaveBeenCalledTimes(2));
    expect(sentBody(1).submission_id).toBe(sentBody(0).submission_id);

    await user.type(screen.getByLabelText(/pipeline get wrong/i), ' Amounts too.');
    await send(user);
    await waitFor(() => expect(invokeEdgeFunction).toHaveBeenCalledTimes(3));
    expect(sentBody(2).submission_id).not.toBe(sentBody(0).submission_id);
  });

  it('says so when the answers are saved but the email about them failed', async () => {
    invokeEdgeFunction.mockResolvedValue({ data: { success: true, notified: false }, error: null });
    const user = userEvent.setup();
    renderPage();
    await fill(user);
    await send(user);
    expect(await screen.findByText(/email that tells me about your answers failed/i)).toBeVisible();
  });

  it('asks for every answer before sending anything', async () => {
    const user = userEvent.setup();
    renderPage();
    await send(user);
    expect(await screen.findByText('Choose your CRM')).toBeInTheDocument();
    expect(screen.getByText('Choose the description that fits best')).toBeInTheDocument();
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });
});

describe('the booking path', () => {
  const hrefs = (name: RegExp) =>
    screen
      .getAllByRole('link', { name })
      .filter((link) => link.closest('main'))
      .map((link) => link.getAttribute('href'));

  it('goes from both money page CTAs to /book-audit', () => {
    render(<AICrmAutomation />);
    expect(hrefs(/book a crm automation audit/i)).toEqual([
      '/book-audit?cta=crm-page-hero',
      '/book-audit?cta=crm-page-footer',
    ]);
  });

  it('goes from the Connect card to /book-audit', () => {
    render(<Connect />);
    expect(hrefs(/book an audit/i)).toEqual(['/book-audit?cta=connect-card']);
  });

  it('has no mailto link in the form, the error or the confirmation', async () => {
    const mailto = () => document.querySelectorAll('main a[href^="mailto:"]').length;
    invokeEdgeFunction.mockResolvedValueOnce({ data: null, error: new Error('down') });
    invokeEdgeFunction.mockResolvedValue({ data: { notified: false }, error: null });
    const user = userEvent.setup();
    renderPage();
    expect(mailto()).toBe(0);
    await fill(user);
    await send(user);
    await screen.findByText(/weren't saved/i);
    expect(mailto()).toBe(0);
    await send(user);
    await screen.findByRole('link', { name: /pick a time/i });
    expect(mailto()).toBe(0);
  });
});
