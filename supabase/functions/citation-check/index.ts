import { createSupabaseClient } from '../_shared/ai-helper.ts';
import { fetchJsonWithTimeout, fetchWithTimeout } from '../_shared/fetch-with-timeout.ts';
import { requireAdmin } from '../_shared/require-admin.ts';
import { createCitationHandler } from './handler.ts';

export default createCitationHandler(() => ({
  db: createSupabaseClient(),
  authorize: (req, cors) => requireAdmin(req, cors, { allowServiceRole: true }),
  getEnv: (name) => Deno.env.get(name),
  async post(url, headers, body, timeoutMs) {
    const { data } = await fetchJsonWithTimeout(
      url,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      // One retry, and only when the provider turned the call away unprocessed.
      {
        timeoutMs,
        maxRetries: 2,
        retryOnRejected: true,
        maxRetryAfterMs: 5_000,
        label: 'citation-check',
      }
    );
    return data;
  },
  async resolve(url) {
    try {
      const response = await fetchWithTimeout(
        url,
        { redirect: 'manual' },
        { timeoutMs: 5_000, maxRetries: 1, label: 'citation-link' }
      );
      await response.body?.cancel();
      return response.headers.get('location');
    } catch {
      return null;
    }
  },
  now: () => Date.now(),
}));
