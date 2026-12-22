import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@/test/test-utils';

vi.mock('@/integrations/supabase/client', async () => {
  const { createSupabaseMock } = await import('@/test/mocks/supabase');
  return { supabase: createSupabaseMock() };
});

import DriftReport from '@/components/DriftReport';
import { SAMPLE_DRIFT_REPORT } from '@/lib/agent-drift-report';
import {
  AGENT_SUPERVISION_OFFERED,
  AGENT_SUPERVISION_SCOPE,
  SERVICE_TIERS,
  serviceTiers,
} from '@/lib/crm-automation';
import AgentSupervision from '../AgentSupervision';
import AICrmAutomation from '../AICrmAutomation';

const robots = () => document.querySelector('meta[name="robots"]')?.getAttribute('content');
const offers = async () => {
  let items: { itemOffered: { name: string; description: string }; priceSpecification?: unknown }[];
  await waitFor(() => {
    const service = [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map((node) => JSON.parse(node.textContent || '{}'))
      .find((schema) => schema['@type'] === 'Service');
    items = service.hasOfferCatalog.itemListElement;
  });
  return items!;
};

beforeEach(() => {
  document.head.innerHTML = '';
});

describe('while the offer is off (the default)', () => {
  it('is off', () => {
    expect(AGENT_SUPERVISION_OFFERED).toBe(false);
    expect(JSON.stringify(SERVICE_TIERS)).not.toContain('supervision');
  });

  it('answers the route with the 404 page', () => {
    render(<AgentSupervision />);
    expect(screen.getByRole('heading', { level: 1, name: '404' })).toBeInTheDocument();
    expect(robots()).toContain('noindex');
    expect(document.body.textContent).not.toContain('Sample report');
  });

  it('leaves the services page and its JSON-LD without a trace of it', async () => {
    render(<AICrmAutomation />);
    expect(JSON.stringify(await offers())).not.toContain('supervision');
    expect(document.querySelector('a[href="/agent-supervision"]')).toBeNull();
  });
});

describe('once it is offered', () => {
  it('explains the scope, links the failure mode and ends in the audit form', () => {
    render(<AgentSupervision offered />);
    expect(robots()).not.toContain('noindex');
    expect(
      screen.getByRole('link', { name: /The agent with no supervision surface/ })
    ).toHaveAttribute('href', '/ai-crm-automation#the-agent-with-no-supervision-surface');
    const main = within(screen.getByRole('main'));
    const links = main.getAllByRole('link');
    expect(links[links.length - 1]).toHaveAttribute(
      'href',
      '/book-audit?cta=agent-supervision&intent=supervision'
    );
    expect(main.getByText(/made up/)).toBeInTheDocument();
  });

  it('changes the retainer only, and leaves its price alone', () => {
    const [audit, build, retainer] = serviceTiers(true);
    expect([audit, build]).toEqual(SERVICE_TIERS.slice(0, 2));
    expect(retainer.description).toContain(AGENT_SUPERVISION_SCOPE);
    expect({ ...retainer, description: '' }).toEqual({ ...SERVICE_TIERS[2], description: '' });
    expect(retainer.priceLabel).toBe('Scoped to the work');
  });

  it('puts the scope on the services page and in its JSON-LD without a price', async () => {
    render(<AICrmAutomation supervisionOffered />);
    const retainer = (await offers()).find(
      ({ itemOffered }) => itemOffered.name === 'Automation Retainer'
    );
    expect(retainer?.itemOffered.description).toContain(AGENT_SUPERVISION_SCOPE);
    expect(retainer?.priceSpecification).toBeUndefined();
    expect(screen.getByRole('link', { name: /What agent supervision covers/ })).toHaveAttribute(
      'href',
      '/agent-supervision'
    );
    // The link from /agent-supervision lands here.
    expect(document.getElementById('the-agent-with-no-supervision-surface')).toHaveTextContent(
      'The agent with no supervision surface'
    );
  });
});

describe('DriftReport', () => {
  it('labels made-up data, and only made-up data', () => {
    const { unmount } = render(<DriftReport report={SAMPLE_DRIFT_REPORT} />);
    expect(screen.getByText(/Every number and record in it is made up/)).toBeInTheDocument();
    unmount();
    render(<DriftReport report={{ ...SAMPLE_DRIFT_REPORT, sample: false }} />);
    expect(screen.queryByText(/made up/)).not.toBeInTheDocument();
  });

  it('tells nothing flagged apart from nobody looked', () => {
    const { unmount } = render(<DriftReport report={{ ...SAMPLE_DRIFT_REPORT, flagged: [] }} />);
    expect(screen.getByText('None this period.')).toBeInTheDocument();
    unmount();
    render(<DriftReport report={{ ...SAMPLE_DRIFT_REPORT, flagged: null }} />);
    expect(screen.getAllByText('Unmeasured')).toHaveLength(2);
  });
});
