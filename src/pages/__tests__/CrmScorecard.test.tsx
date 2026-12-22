import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Link, Route, Routes } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';

vi.mock('@/integrations/supabase/public-client', () => import('@/test/mocks/public-client'));
const { invokeEdgeFunction, recordFunnelEvent } = vi.hoisted(() => ({
  invokeEdgeFunction: vi.fn(),
  recordFunnelEvent: vi.fn(),
}));
vi.mock('@/lib/edge-functions', () => ({ invokeEdgeFunction }));
vi.mock('@/lib/funnel-events', async (original) => ({
  ...(await original<typeof import('@/lib/funnel-events')>()),
  recordFunnelEvent,
}));

import { AUDIT_CHECKS } from '@/lib/crm-automation';
import { SCORECARD_PATH } from '@/lib/crm-paths';
import { SCORECARD_QUESTIONS } from '@/lib/scorecard';
import CrmScorecard from '../CrmScorecard';
import CrmScorecardResult from '../CrmScorecardResult';
import { TRIAGE_CONSENT } from '../../../supabase/functions/_shared/triage-consent.ts';

const ID = '4fa85f64-5717-4562-b3fc-2c963f66afa6';
const ANSWERS = Object.fromEntries(SCORECARD_QUESTIONS.map(({ id }) => [id, 1]));

const bodies = (name: string, action?: string) =>
  invokeEdgeFunction.mock.calls
    .filter(([fn, { body }]) => fn === name && (!action || body.action === action))
    .map(([, { body }]) => body);

const answerAll = () => {
  for (const { id } of SCORECARD_QUESTIONS) {
    fireEvent.click(document.querySelector(`input[name="${id}"][value="1"]`)!);
  }
};
const submit = () => userEvent.click(screen.getByRole('button', { name: 'Show my rung' }));
// The navigation has a link of the same name.
const auditLink = () =>
  within(screen.getByRole('main')).getByRole('link', { name: 'Book an audit' });

beforeEach(() => {
  invokeEdgeFunction.mockReset();
  recordFunnelEvent.mockReset();
  // `status` is what a report answers, `id` what a save does.
  invokeEdgeFunction.mockResolvedValue({ data: { id: ID, status: 'sent' }, error: null });
  window.history.replaceState(null, '', SCORECARD_PATH);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});

describe('CrmScorecard', () => {
  it('asks every audit check and starts with nothing chosen', () => {
    render(<CrmScorecard />);
    const groups = screen.getAllByRole('group');
    expect(groups).toHaveLength(AUDIT_CHECKS.length);
    AUDIT_CHECKS.forEach(({ name, question }, index) => {
      expect(groups[index]).toHaveAccessibleName(`${name}${question}`);
    });
    expect(document.querySelector('input:checked')).toBeNull();
  });

  it('names what is missing and focuses it', async () => {
    render(<CrmScorecard />);
    fireEvent.click(document.querySelector('input[name="call-logging"][value="0"]')!);
    await submit();
    expect(screen.getByText('11 of 12 still need an answer.')).toBeInTheDocument();
    expect(document.activeElement).toHaveAttribute('name', 'email-sync');
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it('records one start and the finished rung', async () => {
    render(<CrmScorecard />);
    expect(recordFunnelEvent).not.toHaveBeenCalled();
    answerAll();
    expect(recordFunnelEvent.mock.calls).toEqual([['scorecard_started']]);
    await submit();
    expect(recordFunnelEvent.mock.calls).toEqual([
      ['scorecard_started'],
      ['scorecard_completed', { rung: '0' }],
    ]);
  });

  it('shows the result before the save answers, then the link', async () => {
    let release: (value: unknown) => void = () => {};
    invokeEdgeFunction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    render(<CrmScorecard />);
    answerAll();
    await submit();

    const heading = screen.getByRole('heading', { level: 1, name: "You're on rung 0: Manual" });
    expect(heading).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Weakest group: Capture' })).toBeInTheDocument();
    const fixes = screen.getByRole('region', { name: 'Fix these first' });
    expect(within(fixes).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByLabelText('Link to this result')).toBeNull();
    // The server scores the answers itself, so no rung is sent.
    expect(bodies('crm-scorecard')).toEqual([{ action: 'save', answers: ANSWERS }]);

    release({ data: { id: ID }, error: null });
    expect(await screen.findByLabelText('Link to this result')).toHaveValue(
      `${window.location.origin}${SCORECARD_PATH}/r/${ID}`
    );
    expect(auditLink()).toHaveAttribute('href', `/book-audit?cta=scorecard-result&scorecard=${ID}`);
  });

  it('keeps the whole result when saving fails, and says what is missing', async () => {
    invokeEdgeFunction.mockResolvedValue({ data: null, error: new Error('down') });
    render(<CrmScorecard />);
    answerAll();
    await submit();
    expect(await screen.findByText(/your result wasn't saved/i)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Fix these first' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Email address')).toBeNull();
    expect(auditLink()).toHaveAttribute('href', '/book-audit?cta=scorecard-result');

    invokeEdgeFunction.mockResolvedValue({ data: { id: ID }, error: null });
    await userEvent.click(screen.getByRole('button', { name: 'Try saving again' }));
    expect(await screen.findByLabelText('Link to this result')).toBeInTheDocument();
  });

  it('keeps the answers when going back to change them', async () => {
    render(<CrmScorecard />);
    answerAll();
    await submit();
    await userEvent.click(screen.getByRole('button', { name: 'Change my answers' }));
    expect(document.querySelectorAll('input:checked')).toHaveLength(12);
  });
});

describe('coming back to a result', () => {
  const Site = () => (
    <Routes>
      <Route path={SCORECARD_PATH} element={<CrmScorecard />} />
      <Route path="*" element={<Link to={SCORECARD_PATH}>A fresh start</Link>} />
    </Routes>
  );
  const leave = async () => {
    await userEvent.click(auditLink());
    expect(await screen.findByText('A fresh start')).toBeInTheDocument();
  };
  const back = () => act(() => window.history.back());
  const completions = () =>
    recordFunnelEvent.mock.calls.filter(([name]) => name === 'scorecard_completed');

  it('shows it again with its link, saving and counting nothing twice', async () => {
    render(<Site />);
    answerAll();
    await submit();
    await screen.findByLabelText('Link to this result');
    await leave();
    back();
    expect(await screen.findByLabelText('Link to this result')).toHaveValue(
      `${window.location.origin}${SCORECARD_PATH}/r/${ID}`
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('rung 0');
    expect(bodies('crm-scorecard', 'save')).toHaveLength(1);
    expect(completions()).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Change my answers' }));
    expect(document.querySelectorAll('input:checked')).toHaveLength(12);
    fireEvent.click(document.querySelector('input[name="duplicates"][value="0"]')!);
    const starts = recordFunnelEvent.mock.calls.filter(([name]) => name === 'scorecard_started');
    expect(starts).toHaveLength(1);
  });

  it('joins a save that was still running, which never touches the page it left for', async () => {
    let release: (value: unknown) => void = () => {};
    invokeEdgeFunction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    render(<Site />);
    answerAll();
    await submit();
    await leave();
    await act(async () => release({ data: { id: ID }, error: null }));
    expect(window.location.pathname).toBe('/book-audit');
    back();
    expect(await screen.findByLabelText('Link to this result')).toBeInTheDocument();
    expect(bodies('crm-scorecard', 'save')).toHaveLength(1);
    expect(completions()).toHaveLength(1);
  });

  it('survives a reload', async () => {
    const page = render(<Site />);
    answerAll();
    await submit();
    await screen.findByLabelText('Link to this result');
    page.unmount();
    render(<Site />);
    expect(screen.getByLabelText('Link to this result')).toBeInTheDocument();
    expect(bodies('crm-scorecard', 'save')).toHaveLength(1);
  });

  it('starts empty from a link, and ignores a state it did not write', async () => {
    window.history.replaceState({ usr: { scorecard: { answers: { duplicates: 9 } } } }, '');
    render(<Site />);
    expect(document.querySelector('input:checked')).toBeNull();
    answerAll();
    await submit();
    await screen.findByLabelText('Link to this result');
    await leave();
    await userEvent.click(screen.getByText('A fresh start'));
    expect(await screen.findByRole('button', { name: 'Show my rung' })).toBeInTheDocument();
    expect(document.querySelector('input:checked')).toBeNull();
  });
});

describe('the emailed report', () => {
  const openForm = async (props = {}) => {
    render(<CrmScorecard {...props} />);
    answerAll();
    await submit();
    await userEvent.type(await screen.findByLabelText('Email address'), 'jane@example.com');
  };
  const send = () => userEvent.click(screen.getByRole('button', { name: 'Send the report' }));
  const newsletterBox = () => screen.getByRole('checkbox', { name: /newsletter/ });
  const triageBox = () => screen.getByRole('checkbox', { name: TRIAGE_CONSENT });

  it('does not touch the newsletter unless the box is ticked', async () => {
    await openForm();
    expect(newsletterBox()).not.toBeChecked();
    await send();
    expect(await screen.findByText(/on its way to/)).toHaveTextContent('jane@example.com');
    expect(bodies('crm-scorecard', 'report')).toEqual([
      { action: 'report', result_id: ID, email: 'jane@example.com' },
    ]);
    expect(bodies('newsletter-signup')).toEqual([]);
  });

  it('starts the double opt-in as "scorecard" when it is', async () => {
    await openForm();
    await userEvent.click(newsletterBox());
    await send();
    expect(await screen.findByText(/a second email has a link to confirm/)).toBeInTheDocument();
    expect(bodies('newsletter-signup')).toEqual([
      { email: 'jane@example.com', source: 'scorecard' },
    ]);
  });

  it('offers a written read, never ticked for the visitor', async () => {
    await openForm();
    expect(triageBox()).not.toBeChecked();
    await send();
    expect(bodies('crm-scorecard', 'report')).toEqual([
      { action: 'report', result_id: ID, email: 'jane@example.com' },
    ]);
  });

  it('offers no written read while they are switched off', async () => {
    await openForm({ offerTriage: false });
    expect(newsletterBox()).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: TRIAGE_CONSENT })).toBeNull();
  });

  it('asks for the written read when that box is ticked, and says it was saved', async () => {
    await openForm({ offerTriage: true });
    expect(triageBox()).not.toBeChecked();
    invokeEdgeFunction.mockResolvedValue({
      data: { status: 'sent', triage_requested: true },
      error: null,
    });
    await userEvent.click(triageBox());
    await send();
    expect(await screen.findByText(/written read comes as a separate email/)).toBeInTheDocument();
    expect(bodies('crm-scorecard', 'report')).toEqual([
      { action: 'report', result_id: ID, email: 'jane@example.com', triage: true },
    ]);
    expect(bodies('newsletter-signup')).toEqual([]);
  });

  it('promises no written read when the server did not record the request', async () => {
    await openForm({ offerTriage: true });
    expect(triageBox()).not.toBeChecked();
    await userEvent.click(triageBox());
    await send();
    expect(await screen.findByText(/don't count on one/)).toBeInTheDocument();
    expect(screen.queryByText(/comes as a separate email/)).toBeNull();
  });

  it.each([
    ['the mail provider never answered', { data: { status: 'unknown' }, error: null }],
    ['the connection dropped', { data: null, error: new TypeError('Failed to fetch') }],
  ])('claims neither success nor failure when %s', async (_case, answer) => {
    await openForm();
    invokeEdgeFunction.mockResolvedValue(answer);
    await send();
    expect(await screen.findByText(/can't tell whether the report went to/)).toBeInTheDocument();
    expect(screen.queryByText(/on its way|wasn't sent/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ask for it again' }));
    expect(screen.getByLabelText('Email address')).toHaveValue('jane@example.com');
  });

  it('says so when the report fails, and signs nobody up', async () => {
    await openForm();
    invokeEdgeFunction.mockResolvedValue({ data: null, error: new Error('429') });
    await userEvent.click(newsletterBox());
    await send();
    expect(await screen.findByText(/the report wasn't sent/i)).toHaveAttribute('role', 'alert');
    expect(bodies('newsletter-signup')).toEqual([]);
  });
});

describe('CrmScorecardResult', () => {
  const open = () =>
    render(
      <Routes>
        <Route path={`${SCORECARD_PATH}/r/:id`} element={<CrmScorecardResult />} />
      </Routes>,
      { initialEntries: [`${SCORECARD_PATH}/r/${ID}`] }
    );

  it('shows a saved result, noindexed, and carries its id to the audit', async () => {
    invokeEdgeFunction.mockResolvedValue({
      data: { answers: ANSWERS, created_at: '2026-12-21T12:00:00Z' },
      error: null,
    });
    open();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Rung 0: Manual' })
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Weakest group: Capture' })).toBeInTheDocument();
    expect(bodies('crm-scorecard')).toEqual([{ action: 'read', id: ID }]);
    expect(auditLink()).toHaveAttribute('href', `/book-audit?cta=scorecard-result&scorecard=${ID}`);
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toMatch(
      /noindex/
    );
  });

  it.each([
    ['No such result', 'No result at this link'],
    ['Something went wrong. Please try again.', "The result didn't load"],
  ])('tells "%s" apart from the other failure', async (message, heading) => {
    invokeEdgeFunction.mockResolvedValue({ data: null, error: new Error(message) });
    open();
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(heading)
    );
  });
});
