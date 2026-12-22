import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test/test-utils';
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

import { SAMPLE_CALLS } from '@/content/call-demo-samples';
import { checkExtraction, normalizeTranscript, TRANSCRIPT_MAX } from '@/lib/call-demo';
import CallToCrmDemo from '../CallToCrmDemo';

const recordOf = (id: string) => {
  const { transcript, proposed, callDate } = SAMPLE_CALLS.find((sample) => sample.id === id)!;
  return checkExtraction(proposed, normalizeTranscript(transcript), callDate);
};
const pick = (title: string) => userEvent.click(screen.getByRole('radio', { name: title }));
const row = (label: string) => screen.getByText(label, { selector: 'dt' }).parentElement!;
const marked = () => document.querySelector('mark')?.textContent;
const paste = (text: string) =>
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
const submit = () => userEvent.click(screen.getByRole('button', { name: 'Make the record' }));

beforeEach(() => {
  invokeEdgeFunction.mockReset();
  recordFunnelEvent.mockReset();
});

describe('the sample calls', () => {
  it('fills every field of the first one', () => {
    const record = recordOf('complete');
    expect(record.close_date.value).toBe('2027-01-29');
    expect(record.amount.value).toBe('$18,400');
    expect(record.stage.value).toBe('Contract sent');
    expect(record.next_step.value).toMatch(/agreement/);
    expect(record.objections).toHaveLength(1);
    expect(record.contacts.map(({ role }) => role)).toEqual(['operations director', 'finance']);
    expect(record.removed_items).toBe(0);
  });

  it('leaves the date and price of the second blank, with nothing proposed', () => {
    const record = recordOf('no-close-date');
    expect(record.close_date).toMatchObject({ value: null, removed: null });
    expect(record.amount).toMatchObject({ value: null, removed: null });
    expect(record.stage.value).toBe('Qualified to buy');
    expect(record.contacts).toHaveLength(2);
    expect(record.removed_items).toBe(0);
  });

  it('removes both wrong answers planted in the third', () => {
    const record = recordOf('caught-guesses');
    expect(record.close_date).toMatchObject({ value: null, removed: 'support' });
    expect(record.amount).toMatchObject({ value: null, removed: 'quote' });
    expect(record.next_step.value).toMatch(/last month's reports/);
    expect(record.objections).toHaveLength(1);
    expect(record.removed_items).toBe(0);
  });
});

describe('CallToCrmDemo', () => {
  it('says the samples are made up and shows them without a server', async () => {
    render(<CallToCrmDemo />);
    expect(screen.getByText(/sample calls are made up/)).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    for (const { title } of SAMPLE_CALLS) await pick(title);
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it('marks the words behind a field when it gets focus', () => {
    render(<CallToCrmDemo />);
    expect(marked()).toBeUndefined();
    const field = (label: string) => within(row(label)).getAllByRole('button')[0];
    fireEvent.focus(field('Close date'));
    expect(field('Close date')).toHaveAttribute('aria-pressed', 'true');
    expect(field('Close date')).toHaveTextContent('January 29, 2027');
    expect(marked()).toBe('If the lawyer is happy, we sign on January 29th.');
    fireEvent.focus(field('Amount'));
    expect(marked()).toBe('That comes to $18,400 for the first year, onboarding included.');
    expect(field('Close date')).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows a blank field and why an answer was removed', async () => {
    render(<CallToCrmDemo />);
    await pick('Nobody gave a date');
    expect(row('Close date')).toHaveTextContent(/^Close dateNot in the call$/);
    await pick('Two guesses, caught');
    expect(row('Amount')).toHaveTextContent('the words it quoted are not in the call');
    expect(row('Close date')).toHaveTextContent('don\u2019t say this');
    expect(row('Deal stage')).toHaveTextContent('Not in the call');
  });

  it('sends a pasted call, and marks the text the function read', async () => {
    const raw = `Ana:  We sign on\u00a0March 3rd.\r\n${'Bo: Fine by me, thanks a lot. '.repeat(10)}`;
    const transcript = normalizeTranscript(raw);
    invokeEdgeFunction.mockResolvedValue({
      data: {
        record: checkExtraction({ close_date: 'We sign on March 3rd' }, transcript, '2026-12-22'),
      },
      error: null,
    });
    render(<CallToCrmDemo />);
    paste(raw);
    await submit();
    expect(invokeEdgeFunction).toHaveBeenCalledWith('demo-extract', { body: { transcript } });
    expect(await screen.findByRole('group', { name: 'Your call' })).toHaveFocus();
    fireEvent.focus(within(row('Close date')).getByRole('button'));
    expect(marked()).toBe('We sign on March 3rd.');
    expect(recordFunnelEvent.mock.calls).toEqual([['call_demo_run', { call: 'pasted' }]]);
  });

  it('refuses text of the wrong length itself', async () => {
    render(<CallToCrmDemo />);
    await submit();
    expect(screen.getByText(/at least 200 characters/)).toBeInTheDocument();
    paste('x'.repeat(TRANSCRIPT_MAX + 1));
    await submit();
    expect(screen.getByText(/12,001 characters\. Cut it to 12,000/)).toBeInTheDocument();
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it('passes on "try again tomorrow" and keeps the text', async () => {
    invokeEdgeFunction.mockResolvedValue({
      data: null,
      error: new Error('The demo has read all the calls it can today. Try again tomorrow.'),
    });
    render(<CallToCrmDemo />);
    paste('word '.repeat(60));
    await submit();
    expect(await screen.findByText(/Try again tomorrow/)).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('word '.repeat(60));
    expect(recordFunnelEvent).not.toHaveBeenCalled();
  });

  it('drops the answer for a pasted call once a sample is opened', async () => {
    let release: (value: unknown) => void = () => {};
    invokeEdgeFunction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    render(<CallToCrmDemo />);
    paste('word '.repeat(60));
    await submit();
    await pick('Nobody gave a date');
    release({ data: { record: recordOf('complete') }, error: null });
    await screen.findByRole('group', { name: 'Sample call: Nobody gave a date' });
    expect(screen.queryByRole('group', { name: 'Your call' })).toBeNull();
  });

  it('carries source "demo" to the audit form', () => {
    render(<CallToCrmDemo />);
    expect(
      within(screen.getByRole('main')).getByRole('link', { name: 'Book an audit' })
    ).toHaveAttribute('href', '/book-audit?cta=demo');
  });
});
