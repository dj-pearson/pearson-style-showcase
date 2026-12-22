/**
 * /book-audit intake: store the answers in audit_requests, then email them.
 *
 * No confirmation goes to the submitter. The page itself confirms, and mail to
 * an unverified address from a public form is an open relay for nuisance mail.
 */
import { getCorsHeaders, handleCors } from '../_shared/cors.ts';
import {
  checkRateLimit,
  getClientIdentifier,
  createRateLimitResponse,
  type RateLimitConfig,
} from '../_shared/rate-limiter.ts';
import {
  attributionColumns,
  notifyOwner,
  oneLine,
  storeLead,
  submissionId,
  text,
  type LeadDeps,
} from '../_shared/leads.ts';
import { createEdgeFunctionLogger } from '../_shared/production-logger.ts';
import { escapeHtml, messageToHtml } from '../send-contact-email/validation.ts';
import { validateAuditRequest } from './validation.ts';

const baseLogger = createEdgeFunctionLogger('submit-audit-request');

const AUDIT_RATE_LIMIT: RateLimitConfig = {
  windowMs: 60 * 60 * 1000,
  maxRequests: 5,
  burstAllowance: 0,
  keyPrefix: 'audit-request',
};

export const createAuditRequestHandler =
  (getDeps: () => LeadDeps) =>
  async (req: Request): Promise<Response> => {
    const corsHeaders = getCorsHeaders(req.headers.get('origin'));

    const corsResponse = handleCors(req);
    if (corsResponse) return corsResponse;

    const json = (body: unknown, status: number, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders, ...extra },
      });

    if (req.method !== 'POST') {
      return json({ error: 'Method not allowed' }, 405, { Allow: 'POST, OPTIONS' });
    }

    const log = baseLogger.forRequest(req);

    try {
      const ip = getClientIdentifier(req);
      const rateLimitResult = checkRateLimit(ip, AUDIT_RATE_LIMIT);
      if (!rateLimitResult.allowed) {
        log.warn('Audit request rate limit exceeded', { ip });
        return createRateLimitResponse(rateLimitResult, corsHeaders);
      }

      const body: Record<string, unknown> | null = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'Invalid request' }, 400);

      const validated = validateAuditRequest(body);
      if (!validated.ok) return json({ error: validated.error }, 400);
      const { input } = validated;
      const source = attributionColumns(body);

      const deps = getDeps();
      const { notifyId, alreadyNotified } = await storeLead(deps.db, 'audit_requests', {
        submission_id: submissionId(body.submission_id),
        ...input,
        ...source,
        user_agent: text(req.headers.get('user-agent'), 500) || null,
      });

      let notified = alreadyNotified;
      if (notifyId) {
        const facts: Array<[string, string]> = [
          ['From', `${input.name} (${input.email})`],
          ...(input.intent ? [['Asked about', input.intent] as [string, string]] : []),
          ['Seats', String(input.seat_count)],
          ['CRM', input.crm],
          ['Ladder rung', String(input.ladder_rung)],
          ['CTA', source.cta_id ?? 'not recorded'],
          ['Came from', source.referring_page ?? 'not recorded'],
        ];
        notified = await notifyOwner(
          deps,
          'audit_requests',
          notifyId,
          {
            replyTo: input.email,
            subject: oneLine(
              `Audit request: ${input.name}, ${input.seat_count} seats, ${input.crm}`
            ),
            html: `
        <h2>New CRM automation audit request</h2>
        ${facts.map(([label, value]) => `<p><strong>${label}:</strong> ${escapeHtml(value)}</p>`).join('\n        ')}
        <hr />
        <h3>Biggest pipeline complaint</h3>
        <p>${messageToHtml(input.biggest_complaint)}</p>
      `,
          },
          log
        );
      }

      return json({ success: true, notified }, 200);
    } catch (error) {
      log.error('submit-audit-request failed', error);
      return json({ error: 'Your request could not be saved. Please try again.' }, 500);
    }
  };
