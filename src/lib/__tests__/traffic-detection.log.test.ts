import { afterEach, expect, it, vi } from 'vitest';

const { insert } = vi.hoisted(() => ({ insert: vi.fn(async () => ({ error: null })) }));
vi.mock('@/integrations/supabase/public-client', async (original) => ({
  ...(await original<object>()),
  publicDb: { from: () => ({ insert, select: () => ({ maybeSingle: async () => ({}) }) }) },
}));

import { runTrafficDetection } from '../traffic-detection';

const ID = '4fa85f64-5717-4562-b3fc-2c963f66afa6';

afterEach(() => {
  Object.defineProperty(document, 'referrer', { value: '', configurable: true });
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

it('logs a visit to a scorecard result without saying which one', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}'))
  );
  window.history.replaceState(null, '', `/tools/crm-automation-scorecard/r/${ID}`);
  Object.defineProperty(document, 'referrer', {
    value: `${window.location.origin}/book-audit?scorecard=${ID}`,
    configurable: true,
  });
  await runTrafficDetection();
  await vi.waitFor(() => expect(insert).toHaveBeenCalledOnce());
  expect(insert).toHaveBeenCalledWith(
    expect.objectContaining({
      path: '/tools/crm-automation-scorecard/r/id',
      referrer: `${window.location.origin}/book-audit?scorecard=id`,
    })
  );
});
