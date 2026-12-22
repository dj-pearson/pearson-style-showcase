import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';

const { invokeEdgeFunction } = vi.hoisted(() => ({ invokeEdgeFunction: vi.fn() }));
vi.mock('@/lib/edge-functions', () => ({ invokeEdgeFunction }));

import AskDan from '../AskDan';

const ask = async (question: string) => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: question } });
  await userEvent.click(screen.getByRole('button'));
};
const auditLink = () => screen.findByRole('link', { name: 'Book an audit' });

beforeEach(() => invokeEdgeFunction.mockReset());

describe('AskDan', () => {
  it('says it is automated, and how long the question is kept', () => {
    render(<AskDan />);
    expect(screen.getByText(/automated answer, not Dan typing/)).toBeInTheDocument();
    expect(screen.getByText(/kept for 180 days/)).toBeInTheDocument();
  });

  it('shows the paragraphs, a link to each source and the audit', async () => {
    invokeEdgeFunction.mockResolvedValue({
      data: {
        sources: [
          {
            slug: 'a',
            title: 'Article A',
            path: '/news/a',
            passages: [
              { heading: 'Red flags', text: 'One.' },
              { heading: '', text: 'Two.' },
            ],
          },
          {
            slug: 'faq',
            title: 'The FAQ',
            path: '/ai-crm-automation#faq',
            passages: [{ heading: 'Why?', text: 'Three.' }],
          },
        ],
      },
      error: null,
    });
    render(<AskDan />);
    await ask('  Do I need to switch CRMs? ');
    expect(await auditLink()).toHaveAttribute('href', '/book-audit?cta=ask-dan');
    expect(invokeEdgeFunction).toHaveBeenCalledWith('ask-dan', {
      body: { question: 'Do I need to switch CRMs?' },
    });
    for (const text of ['Red flags', 'One.', 'Two.', 'Why?', 'Three.'])
      expect(screen.getByText(text)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Article A' })).toHaveAttribute('href', '/news/a');
    expect(screen.getByRole('link', { name: 'The FAQ' })).toBeInTheDocument();
  });

  it('says when it is not covered, with the audit link under that too', async () => {
    invokeEdgeFunction.mockResolvedValue({ data: { sources: [] }, error: null });
    render(<AskDan />);
    await ask('What is the capital of France?');
    expect(await screen.findByText(/^Not covered/)).toBeInTheDocument();
    expect(await auditLink()).toBeInTheDocument();
  });

  it.each([
    ["That's all the questions this can answer today. Try again tomorrow.", /Try again tomorrow/],
    ['Too many requests', /this hour/],
    ['boom', /could not be answered/],
  ])('explains "%s"', async (message, shown) => {
    invokeEdgeFunction.mockResolvedValue({ data: null, error: new Error(message) });
    render(<AskDan />);
    await ask('Do I need to switch CRMs?');
    expect(await screen.findByText(shown)).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('Do I need to switch CRMs?');
  });

  it('sends nothing for an empty question', async () => {
    render(<AskDan />);
    await ask('crm');
    expect(screen.getByText(/Ask a full question/)).toBeInTheDocument();
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });
});
