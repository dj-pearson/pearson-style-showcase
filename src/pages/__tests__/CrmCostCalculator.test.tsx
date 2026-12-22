import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@/test/test-utils';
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

import { CALCULATOR_PATH } from '@/lib/crm-automation';
import { CRM_AI_PRICES } from '@/lib/roi-calculator';
import CrmCostCalculator from '../CrmCostCalculator';

const fill = async (seats = '20') => {
  const user = userEvent.setup();
  for (const [label, value] of [
    [/How many people/, seats],
    [/Hours per rep/, '4'],
    [/Loaded cost/, '60'],
  ] as const) {
    await user.clear(screen.getByLabelText(label));
    await user.type(screen.getByLabelText(label), value);
  }
  await user.selectOptions(screen.getByLabelText(/Which CRM/), 'salesforce');
  await user.click(screen.getByRole('button', { name: 'Work out the cost' }));
  return user;
};
const main = () => within(screen.getByRole('main'));

beforeEach(() => {
  invokeEdgeFunction.mockReset().mockResolvedValue({ data: { status: 'sent' }, error: null });
  recordFunnelEvent.mockReset();
  window.history.replaceState(null, '', CALCULATOR_PATH);
});

describe('CrmCostCalculator', () => {
  it('shows dated prices with their sources before anything is entered', () => {
    render(<CrmCostCalculator />);
    expect(main().getByText('December 22, 2026')).toHaveAttribute('datetime', CRM_AI_PRICES.asOf);
    for (const { name, price } of CRM_AI_PRICES.tiers) {
      expect(main().getByRole('link', { name: `Source for the ${name} price` })).toHaveAttribute(
        'href',
        price.sourceUrl
      );
    }
    expect(main().getByText(/Pipedrive is missing/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Email address')).toBeNull();
  });

  it('gives the result without sending anything', async () => {
    render(<CrmCostCalculator />);
    await fill();
    expect(screen.getByRole('heading', { name: '$220,800 a year' })).toHaveFocus();
    const own = main().getByRole('heading', { name: /\(your CRM\)/ });
    expect(own).toHaveTextContent('Salesforce Agentforce for Sales');
    // 20 x $150 x 12 is 16.3% of $220,800.
    expect(own.parentElement).toHaveTextContent('From $36,000 in the first year');
    expect(own.parentElement).toHaveTextContent('win back 17% of that time');
    // $2,500 over a quarter of $4,800 a week.
    expect(main().getByText(/At 25%/)).toHaveTextContent('about 3 working weeks');
    expect(main().getByRole('link', { name: 'Book an audit' })).toHaveAttribute(
      'href',
      '/book-audit?cta=calculator-result'
    );
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
    expect(recordFunnelEvent.mock.calls).toEqual([['roi_calculated']]);
  });

  it("recalculates the payback from the visitor's own share", async () => {
    render(<CrmCostCalculator />);
    const user = await fill();
    const share = screen.getByLabelText(/Share of that time/);
    await user.clear(share);
    expect(main().getByText('Enter a whole number from 1 to 100.')).toBeInTheDocument();
    await user.type(share, '5');
    expect(main().getByText(/At 5%/)).toHaveTextContent('about 11 working weeks');
  });

  it('does not sell the audit to a team it is not for', async () => {
    render(<CrmCostCalculator />);
    await fill('2');
    expect(main().getByText(/teams of 5 to 50 seats/)).toBeInTheDocument();
    expect(main().queryByRole('link', { name: 'Book an audit' })).toBeNull();
  });

  it('says what is wrong and goes to the first bad field', async () => {
    render(<CrmCostCalculator />);
    await userEvent.click(screen.getByRole('button', { name: 'Work out the cost' }));
    expect(screen.getByLabelText(/How many people/)).toHaveFocus();
    expect(screen.getByText('Choose a CRM')).toBeInTheDocument();
    expect(recordFunnelEvent).not.toHaveBeenCalled();
  });

  it('brings the result back from the history entry, uncounted', async () => {
    const { unmount } = render(<CrmCostCalculator />);
    await fill();
    unmount();
    recordFunnelEvent.mockReset();
    render(<CrmCostCalculator />);
    expect(screen.getByRole('heading', { name: '$220,800 a year' })).toBeInTheDocument();
    expect(recordFunnelEvent).not.toHaveBeenCalled();
  });

  it('emails the figures on request, and offers the newsletter as "calculator"', async () => {
    render(<CrmCostCalculator />);
    const user = await fill();
    expect(screen.getByText(/keep the address and the figures for 90 days/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Email address'), 'jane@example.com');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Send the report' }));
    expect(await screen.findByText(/on its way to/)).toHaveTextContent('jane@example.com');
    expect(invokeEdgeFunction.mock.calls).toEqual([
      [
        'crm-roi-report',
        {
          body: {
            inputs: { seats: 20, hours: 4, hourlyCost: 60, crm: 'salesforce' },
            email: 'jane@example.com',
          },
        },
      ],
      ['newsletter-signup', { body: { email: 'jane@example.com', source: 'calculator' } }],
    ]);
  });
});
