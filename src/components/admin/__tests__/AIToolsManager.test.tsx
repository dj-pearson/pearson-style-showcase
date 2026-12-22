import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => {
  const state = {
    rows: [] as Record<string, unknown>[],
    updates: [] as Record<string, unknown>[],
  };
  const from = () => {
    let rows = state.rows;
    const query = {
      select: () => query,
      order: () => query,
      update: (values: Record<string, unknown>) => {
        state.updates.push(values);
        return query;
      },
      eq: (column: string, value: unknown) => {
        rows = rows.filter((row) => row[column] === value);
        return query;
      },
      neq: (column: string, value: unknown) => {
        rows = rows.filter((row) => row[column] !== value);
        return query;
      },
      then: (ok: (result: unknown) => unknown) =>
        Promise.resolve({ data: rows, error: null }).then(ok),
    };
    return query;
  };
  return { state, from, toast: vi.fn() };
});
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: h.from } }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock('@/hooks/useConfirm', () => ({ useConfirm: () => async () => true }));

import { AIToolsManager } from '../AIToolsManager';

const old = {
  id: 't1',
  title: 'Clay',
  description: 'Enrichment',
  category: 'Automation',
  status: 'Active',
  pricing: null,
  complexity: null,
};
const migrated = {
  ...old,
  slug: null,
  crm_relevance: null,
  integrates_with: [],
  capture_checks: [],
  reviewed_at: null,
  review_note: null,
  source_url: null,
  source_checked_on: null,
};

beforeEach(() => {
  h.state.updates = [];
  h.toast.mockClear();
});

describe('AIToolsManager', () => {
  it('sorts a tool from the list and gives it a page address', async () => {
    h.state.rows = [migrated];
    render(<AIToolsManager />);
    await userEvent.selectOptions(await screen.findByLabelText('CRM relevance of Clay'), 'core');
    await waitFor(() =>
      expect(h.state.updates[0]).toMatchObject({ crm_relevance: 'core', slug: 'clay' })
    );
  });

  it('refuses checks without a review, and saves them with one', async () => {
    h.state.rows = [migrated];
    render(<AIToolsManager />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Clay' }));
    await userEvent.selectOptions(screen.getByLabelText('CRM relevance'), 'core');
    await userEvent.click(screen.getByLabelText('Enrichment coverage'));
    await userEvent.click(screen.getByRole('button', { name: 'Update Tool' }));
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'CRM directory' }));
    expect(h.state.updates).toEqual([]);

    await userEvent.type(screen.getByLabelText('Reviewed on'), '2026-12-20');
    await userEvent.type(screen.getByLabelText(/How you reviewed it/), 'Read the docs');
    await userEvent.click(screen.getByRole('button', { name: 'Update Tool' }));
    await waitFor(() =>
      expect(h.state.updates[0]).toMatchObject({
        capture_checks: ['enrichment'],
        reviewed_at: '2026-12-20',
        // An unknown price stays unknown.
        pricing: null,
      })
    );
  });

  it('writes none of the new columns before the migration', async () => {
    h.state.rows = [old];
    render(<AIToolsManager />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Clay' }));
    expect(screen.queryByLabelText('CRM relevance')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Update Tool' }));
    await waitFor(() => expect(h.state.updates).toHaveLength(1));
    expect(h.state.updates[0]).not.toHaveProperty('crm_relevance');
    expect(h.state.updates[0]).not.toHaveProperty('capture_checks');
  });
});
