/**
 * Contact form: store the message in contact_submissions, then email it.
 *
 * Kept apart from index.ts so the tests can pass in a database and a mailer.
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
  SEND_TIMEOUT_MS,
  storeLead,
  submissionId,
  text,
  withTimeout,
  type LeadDeps,
} from '../_shared/leads.ts';
import { createEdgeFunctionLogger } from '../_shared/production-logger.ts';
import { validateEmail, escapeHtml, messageToHtml } from './validation.ts';

const baseLogger = createEdgeFunctionLogger('send-contact-email');

// Custom rate limit config for contact form (stricter than default)
const CONTACT_RATE_LIMIT: RateLimitConfig = {
  windowMs: 60 * 60 * 1000, // 1 hour
  maxRequests: 3, // 3 emails per hour per IP
  burstAllowance: 1, // Allow 1 extra in burst
  keyPrefix: 'contact',
};

export const createContactHandler =
  (getDeps: () => LeadDeps, timeoutMs: number = SEND_TIMEOUT_MS) =>
  async (req: Request): Promise<Response> => {
    const corsHeaders = getCorsHeaders(req.headers.get('origin'));

    const corsResponse = handleCors(req);
    if (corsResponse) return corsResponse;

    const json = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });

    const log = baseLogger.forRequest(req);

    try {
      const ip = getClientIdentifier(req);
      const rateLimitResult = checkRateLimit(ip, CONTACT_RATE_LIMIT, 'contact-form');
      if (!rateLimitResult.allowed) {
        // The logger masks the address to its first octet.
        log.warn('Contact form rate limit exceeded', { ip });
        return createRateLimitResponse(rateLimitResult, corsHeaders);
      }

      const body: Record<string, unknown> | null = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'Invalid request' }, 400);

      const name = text(body.name, 100);
      const email = text(body.email, 255);
      const subject = text(body.subject, 200);
      const message = text(body.message, 5000);

      if (name.length < 2) return json({ error: 'Name must be at least 2 characters' }, 400);
      if (!validateEmail(email)) return json({ error: 'Invalid email address' }, 400);
      if (subject.length < 3) return json({ error: 'Subject must be at least 3 characters' }, 400);
      if (message.length < 10) {
        return json({ error: 'Message must be at least 10 characters' }, 400);
      }

      // Stored before any mail goes out. storeLead throws if it can't, and the
      // catch below turns that into a 500 so the visitor knows to try again.
      const deps = getDeps();
      const { notifyId, alreadyNotified } = await storeLead(deps.db, 'contact_submissions', {
        submission_id: submissionId(body.submission_id),
        name,
        email,
        subject,
        message,
        user_agent: text(req.headers.get('user-agent'), 500) || null,
        ...attributionColumns(body),
      });

      let notified = alreadyNotified;
      if (notifyId) {
        notified = await notifyOwner(
          deps,
          'contact_submissions',
          notifyId,
          {
            replyTo: email,
            subject: oneLine(`Contact Form: ${subject}`),
            html: `
        <h2>New Contact Form Submission</h2>
        <p><strong>From:</strong> ${escapeHtml(name)} (${escapeHtml(email)})</p>
        <p><strong>Subject:</strong> ${escapeHtml(subject)}</p>
        <hr />
        <h3>Message:</h3>
        <p>${messageToHtml(message)}</p>
      `,
          },
          log,
          timeoutMs
        );

        if (notified) {
          // The recipient address is whatever the caller typed, so nothing
          // they submitted (name, subject, message) goes in this body; echoing
          // it would let anyone relay their own text to any inbox from our
          // verified sender.
          await withTimeout(
            deps.sendEmail({
              to: email,
              subject: 'Thank you for contacting us!',
              html: `
        <h1>Thank you for reaching out!</h1>
        <p>We have received your message and will get back to you as soon as possible.</p>
        <hr />
        <p>Best regards,<br>Dan Pearson</p>
      `,
            }),
            timeoutMs
          )
            // The owner already has the message; a failed courtesy copy
            // shouldn't make the visitor resubmit.
            .catch((error: unknown) =>
              log.warn('Confirmation email to submitter failed', {
                error: error instanceof Error ? error.message : String(error),
              })
            );
        }
      }

      return json({ success: true, notified, message: 'Message received.' }, 200);
    } catch (error) {
      log.error('send-contact-email failed', error);
      return json({ error: 'Failed to send message. Please try again later.' }, 500);
    }
  };
