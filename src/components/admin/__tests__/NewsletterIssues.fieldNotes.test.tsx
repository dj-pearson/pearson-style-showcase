import { expect, it, vi } from 'vitest';
import { render, screen } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ insert: vi.fn(), entries: [] as unknown[] }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => {
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'order', 'range', 'single']) b[m] = () => b;
      b.insert = (row: unknown) => {
        h.insert(row);
        return b;
      };
      b.then = (ok: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return b;
    },
  },
}));
vi.mock('@/lib/edge-functions', () => ({
  invokeEdgeFunction: async () => ({
    data: { enabled: true, missing: [], counts: [] },
    error: null,
  }),
}));
vi.mock('@/content/series-index.generated', () => ({
  SERIES_ENTRIES: [
    { series: 'field-notes', slug: 'otter', title: 'Otter note' },
    { series: 'teardowns', slug: 'zebra', title: 'Zebra teardown' },
  ],
}));
vi.mock('@/content/series-bodies.generated', () => ({
  SERIES_BODIES: {
    'field-notes/otter':
      '## Heading\n\n![A picture](/field-notes/images/a.webp#10x10)\n\nSee [the audit](/ai-crm-automation), [above](#heading) and [HubSpot](https://example.com/x).',
  },
}));

import NewsletterIssues from '../NewsletterIssues';

it('starts an issue from a field note, in markdown the email can show', async () => {
  const user = userEvent.setup();
  render(<NewsletterIssues />);
  const picker = screen.getByRole('combobox', { name: 'Start from a field note' });
  expect(screen.queryByRole('option', { name: 'Zebra teardown' })).toBeNull();
  await user.selectOptions(picker, 'otter');

  expect(await screen.findByLabelText('Subject')).toHaveValue('Otter note');
  await user.click(screen.getByRole('button', { name: 'Save draft' }));
  expect(h.insert).toHaveBeenCalledWith({
    subject: 'Otter note',
    body_markdown:
      '## Heading\n\nSee [the audit](https://danpearson.net/ai-crm-automation), [above](https://danpearson.net/field-notes/otter#heading) and [HubSpot](https://example.com/x).\n\n[Read this note on the site](https://danpearson.net/field-notes/otter)',
  });

  // A plain new issue afterwards is empty again.
  await user.click(await screen.findByRole('button', { name: 'New issue' }));
  expect(screen.getByLabelText('Subject')).toHaveValue('');
});
