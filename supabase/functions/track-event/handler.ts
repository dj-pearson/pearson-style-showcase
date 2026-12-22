/**
 * Stores one funnel event (LEAP-009).
 *
 * The client sends these only after analytics consent, does not wait for the
 * answer and ignores a failure. What is stored is the event name, a random
 * session id and the few properties funnel-events.ts allows. The address is
 * used for the rate limit, in memory, and is neither stored nor logged.
 */
import { getAllowedOrigins, getCorsHeaders, handleCors } from '../_shared/cors.ts';
import { parseFunnelEvent, type FunnelEventRow } from '../_shared/funnel-events.ts';
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIdentifier,
  type RateLimitConfig,
} from '../_shared/rate-limiter.ts';

/** The largest valid event is under half of this. */
export const MAX_BODY_BYTES = 1024;

const EVENT_RATE_LIMIT: RateLimitConfig = {
  windowMs: 10 * 60 * 1000,
  maxRequests: 120,
  burstAllowance: 0,
  keyPrefix: 'track-event',
};

export interface TrackEventDeps {
  insert(row: FunnelEventRow): Promise<{ error: unknown }>;
}

/** The body as text, or null once it passes the limit. Never buffers more. */
async function readLimited(req: Request): Promise<string | null> {
  if (Number(req.headers.get('content-length')) > MAX_BODY_BYTES) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

export const createTrackEventHandler =
  (getDeps: () => TrackEventDeps) =>
  async (req: Request): Promise<Response> => {
    const origin = req.headers.get('origin');
    const corsHeaders = getCorsHeaders(origin);

    const corsResponse = handleCors(req);
    if (corsResponse) return corsResponse;

    const refuse = (error: string, status: number, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify({ error }), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders, ...extra },
      });

    if (req.method !== 'POST') {
      return refuse('Method not allowed', 405, { Allow: 'POST, OPTIONS' });
    }

    // Browsers always send Origin here. This keeps local and preview builds
    // out of the counts; a script can send any Origin it likes.
    if (!origin || !getAllowedOrigins().includes(origin)) return refuse('Unknown origin', 403);

    const limit = checkRateLimit(getClientIdentifier(req), EVENT_RATE_LIMIT);
    if (!limit.allowed) return createRateLimitResponse(limit, corsHeaders);

    try {
      const text = await readLimited(req);
      if (text === null) return refuse('Request too large', 413);

      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return refuse('Invalid request', 400);
      }

      const parsed = parseFunnelEvent(body);
      if (!parsed.ok) return refuse(parsed.error, 400);

      const { error } = await getDeps().insert(parsed.row);
      if (error) throw error;

      return new Response(null, { status: 204, headers: corsHeaders });
    } catch (error) {
      console.error('track-event failed:', error);
      return refuse('The event could not be stored', 500);
    }
  };
