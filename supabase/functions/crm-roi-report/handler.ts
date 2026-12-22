/**
 * Emails the calculator's figures to the person who asked (LEAP-005).
 *
 *   POST {inputs, email} -> {status: 'sent'}, or 'unknown' (202) when the mail
 *                           provider never said.
 *
 * The figures are worked out here from the inputs, and the inputs, address and
 * consent text are stored in calculator_report_requests. The page itself needs
 * none of this: it calculates in the browser. Signing up for the newsletter is
 * a separate call to newsletter-signup.
 */
import { getCorsHeaders, handleCors } from '../_shared/cors.ts';
import {
  checkRateLimit,
  clientNetwork,
  getClientIdentifier,
  createRateLimitResponse,
  type RateLimitConfig,
} from '../_shared/rate-limiter.ts';
import { SEND_TIMEOUT_MS, type LeadDeps } from '../_shared/leads.ts';
import { postalAddress } from '../_shared/newsletter-config.ts';
import { createEdgeFunctionLogger } from '../_shared/production-logger.ts';
import { REPORT_RESPONSES, sendRequestedReport } from '../_shared/report-requests.ts';
import { parseInputs, REPORT_CONSENT } from '../_shared/roi-calculator.ts';
import { validateEmail } from '../newsletter-signup/validation.ts';
import { roiReportEmail } from './report-email.ts';

const baseLogger = createEdgeFunctionLogger('crm-roi-report');

/** Per client network, in memory. The daily limits are in sendRequestedReport. */
const RATE_LIMIT: RateLimitConfig = {
  windowMs: 60 * 60 * 1000,
  maxRequests: 5,
  burstAllowance: 0,
  keyPrefix: 'roi-report',
};

export const createRoiReportHandler =
  (getDeps: () => LeadDeps, sendTimeoutMs = SEND_TIMEOUT_MS) =>
  async (req: Request): Promise<Response> => {
    const corsHeaders = getCorsHeaders(req.headers.get('origin'));

    const corsResponse = handleCors(req);
    if (corsResponse) return corsResponse;

    const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders, ...extra },
      });

    if (req.method !== 'POST') {
      return json({ error: 'Method not allowed' }, 405, { Allow: 'POST, OPTIONS' });
    }

    const log = baseLogger.forRequest(req);

    try {
      const rateLimit = checkRateLimit(clientNetwork(getClientIdentifier(req)), RATE_LIMIT);
      if (!rateLimit.allowed) {
        log.warn('Calculator report rate limit exceeded');
        return createRateLimitResponse(rateLimit, corsHeaders);
      }

      const body: Record<string, unknown> | null = await req.json().catch(() => null);
      const inputs = parseInputs(body?.inputs);
      if (!body || !inputs) return json({ error: 'Invalid request' }, 400);

      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const valid = validateEmail(email);
      if (!valid.valid) return json({ error: valid.error }, 400);

      const outcome = await sendRequestedReport(
        getDeps(),
        'calculator_report_requests',
        {
          email,
          source: 'calculator',
          seats: inputs.seats,
          hours_per_week: inputs.hours,
          hourly_cost: inputs.hourlyCost,
          crm: inputs.crm,
          consent_text: REPORT_CONSENT,
        },
        roiReportEmail(inputs, postalAddress()),
        log,
        sendTimeoutMs
      );
      return json(...REPORT_RESPONSES[outcome]);
    } catch (error) {
      log.error('crm-roi-report failed', error);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  };
