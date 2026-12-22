import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => {
  const state = {
    rows: [] as Record<string, unknown>[],
    writes: [] as { kind: string; values?: Record<string, unknown>; id?: unknown }[],
    saved: [{ id: 'c1' }] as { id: string }[],
  };
  const from = () => {
    let write: (typeof state.writes)[number] | null = null;
    const start = (kind: string) => (values?: unknown) => {
      write = { kind, values: (Array.isArray(values) ? values[0] : values) as never };
      state.writes.push(write);
      return query;
    };
    const query = {
      select: () => query,
      order: () => query,
      insert: start('insert'),
      update: start('update'),
      delete: start('delete'),
      eq: (_column: string, id: unknown) => {
        if (write) write.id = id;
        return query;
      },
      then: (ok: (result: unknown) => unknown) =>
        Promise.resolve({ data: write ? state.saved : state.rows, error: null }).then(ok),
    };
    return query;
  };
  return { state, from, toast: { success: vi.fn(), error: vi.fn() } };
});
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: h.from } }));
vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/hooks/useConfirm', () => ({ useConfirm: () => async () => true }));

import CaseStudiesManager from '../CaseStudiesManager';

const metric = {
  name: 'Calls logged',
  value: 40,
  unit: 'calls',
  period: 'March 2026',
  label: 'measured',
  provenance: 'CRM export',
};
const draft = {
  id: 'c1',
  title: 'Call capture',
  slug: 'call-capture',
  category: 'CRM',
  description: 'What was built',
  challenge: null,
  solution: null,
  results: ['Old line'],
  technologies: ['HubSpot'],
  link: null,
  vertical: 'construction',
  ladder_rung_before: 0,
  ladder_rung_after: 2,
  client_named: false,
  client_name: null,
  client_descriptor: 'a 30-person HVAC company',
  metrics: [metric],
  display_order: 1,
  status: 'draft',
};

const edit = async (row: Record<string, unknown> = draft) => {
  h.state.rows = [row];
  const user = userEvent.setup();
  render(<CaseStudiesManager />);
  await user.click(await screen.findByRole('button', { name: `Edit ${row.title}` }));
  return user;
};
const save = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Save' }));

// AccessibilityProvider adds an empty alert region of its own.
const problems = () =>
  screen
    .getAllByRole('alert')
    .find((element) => element.textContent?.includes('Not published yet'));

beforeEach(() => {
  h.state.writes = [];
  h.state.saved = [{ id: 'c1' }];
  h.toast.success.mockReset();
  h.toast.error.mockReset();
});

describe('CaseStudiesManager', () => {
  it('publishes a complete case study with its numbers as numbers', async () => {
    const user = await edit();
    await user.selectOptions(screen.getByLabelText('Status'), 'published');
    await save(user);
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(h.state.writes[0]).toMatchObject({
      kind: 'update',
      id: 'c1',
      values: {
        status: 'published',
        ladder_rung_before: 0,
        ladder_rung_after: 2,
        client_name: null,
        metrics: [metric],
      },
    });
    expect(h.state.writes[0].values).not.toHaveProperty('results');
  });

  it('refuses to publish a figure with no source, and still saves it as a draft', async () => {
    const user = await edit();
    await user.clear(screen.getByLabelText('Provenance'));
    await user.selectOptions(screen.getByLabelText('Status'), 'published');
    await save(user);
    expect(problems()).toHaveTextContent('Calls logged would not show');
    expect(h.state.writes).toHaveLength(0);

    await user.selectOptions(screen.getByLabelText('Status'), 'draft');
    await save(user);
    await waitFor(() => expect(h.state.writes).toHaveLength(1));
  });

  it('checks the text for a private name without storing it', async () => {
    const user = await edit({ ...draft, challenge: 'Acme Heating logged nothing.' });
    await user.type(screen.getByLabelText('Client name'), 'Acme Heating');
    await user.selectOptions(screen.getByLabelText('Status'), 'published');
    await save(user);
    expect(problems()).toHaveTextContent('has not agreed to be named');

    await user.selectOptions(screen.getByLabelText('Status'), 'draft');
    await save(user);
    await waitFor(() => expect(h.state.writes).toHaveLength(1));
    expect(h.state.writes[0].values?.client_name).toBeNull();
  });

  it('saves an unmeasured metric as null, not 0', async () => {
    const user = await edit({ ...draft, metrics: [] });
    await user.click(screen.getByRole('button', { name: 'Add metric' }));
    const group = within(screen.getByRole('group', { name: 'Metric 1' }));
    await user.type(group.getByLabelText('Metric name'), 'Hours saved');
    await user.type(group.getByLabelText('Provenance'), 'No baseline was taken');
    await user.selectOptions(group.getByLabelText('Label'), 'unmeasured');
    await save(user);
    await waitFor(() => expect(h.state.writes).toHaveLength(1));
    expect(h.state.writes[0].values?.metrics).toEqual([
      expect.objectContaining({ name: 'Hours saved', value: null, label: 'unmeasured' }),
    ]);
  });

  it('says so when the database saved nothing', async () => {
    h.state.saved = [];
    const user = await edit();
    await save(user);
    await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
    expect(h.toast.error.mock.calls[0][0]).toContain('two-factor');
    expect(h.toast.success).not.toHaveBeenCalled();
  });
});
