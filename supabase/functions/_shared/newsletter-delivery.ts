/**
 * Sending newsletter mail at most once per person (LEAP-007).
 *
 * The order for each recipient is claim, send, record. The claim is a row in
 * newsletter_deliveries behind a unique constraint, written after re-checking
 * that the person may still be mailed. What happens next:
 *
 *   accepted               -> sent
 *   refused for this mail  -> failed, nothing went out
 *   refused for everyone   -> the claim is released (nothing went out) and the
 *   (bad key, rate limit)     run stops
 *   no clear answer        -> unknown. It may have arrived, so never retried.
 *   crash before recording -> the row stays claimed and is relabelled unknown
 *
 * No imports with side effects: the database and the clock are passed in, so
 * the Deno tests can break each step on purpose.
 */
import type { SendConfig } from './newsletter-config.ts';
import {
  NEWSLETTER_FROM,
  NEWSLETTER_REPLY_TO,
  contentEmail,
  listUnsubscribeHeaders,
  oneClickUnsubscribeUrl,
  unsubscribePageUrl,
} from './newsletter-emails.ts';
import { signUnsubscribeToken } from './newsletter-tokens.ts';

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
}

export type SendResult =
  | { outcome: 'sent'; providerId: string | null }
  | { outcome: 'failed'; error: string }
  | { outcome: 'unknown'; error: string }
  /** Refused before sending, for a reason that applies to every recipient. */
  | { outcome: 'blocked'; error: string; temporary: boolean };

const SEND_TIMEOUT_MS = 15_000;

/** One POST to Resend. Never retries and never throws. */
export async function sendViaResend(
  email: OutgoingEmail,
  config: SendConfig,
  idempotencyKey: string,
  fetchFn: typeof fetch = fetch
): Promise<SendResult> {
  let response: Response;
  try {
    response = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        from: NEWSLETTER_FROM,
        to: [email.to],
        reply_to: NEWSLETTER_REPLY_TO,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: email.headers,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch (error) {
    // Timeout or dropped connection: Resend may already have accepted it.
    const reason = error instanceof Error ? error.name : 'error';
    return { outcome: 'unknown', error: `No answer from Resend (${reason})` };
  }

  const raw = await response.text().catch(() => '');
  if (response.ok) {
    let providerId: string | null = null;
    try {
      const id = JSON.parse(raw)?.id;
      if (typeof id === 'string') providerId = id;
    } catch {
      // Accepted all the same; only the id is missing.
    }
    return { outcome: 'sent', providerId };
  }

  const error = `Resend ${response.status}: ${raw.slice(0, 300)}`;
  if (response.status === 429) return { outcome: 'blocked', error, temporary: true };
  if (response.status === 401 || response.status === 403) {
    return { outcome: 'blocked', error, temporary: false };
  }
  // 408 and 409 (a request with this key is in flight) don't rule out a send.
  if (response.status >= 500 || response.status === 408 || response.status === 409) {
    return { outcome: 'unknown', error };
  }
  return { outcome: 'failed', error };
}

/** Render one person's copy, with their own signed unsubscribe link and headers. */
export async function renderForSubscriber(
  content: { subject: string; bodyMarkdown: string },
  recipient: { subscriberId: string; email: string },
  config: SendConfig
): Promise<OutgoingEmail> {
  const token = await signUnsubscribeToken(recipient.subscriberId, config.tokenSecret);
  return {
    to: recipient.email,
    ...contentEmail({
      ...content,
      unsubscribeUrl: unsubscribePageUrl(token),
      postalAddress: config.postalAddress,
    }),
    headers: listUnsubscribeHeaders(oneClickUnsubscribeUrl(token)),
  };
}

export interface Claim {
  deliveryId: string;
  subscriberId: string;
  email: string;
}

export interface BatchDeps {
  /** Take the next person, or null when nobody is left. */
  claim(): Promise<Claim | null>;
  send(claim: Claim): Promise<SendResult>;
  record(deliveryId: string, result: Exclude<SendResult, { outcome: 'blocked' }>): Promise<void>;
  /** Delete a claim whose mail definitely did not go out. */
  release(deliveryId: string): Promise<void>;
  sleep(ms: number): Promise<void>;
  now(): number;
}

export interface BatchResult {
  sent: number;
  failed: number;
  unknown: number;
  /**
   * drained  nobody is left to claim
   * paused   hit the batch size, the time budget or a rate limit; run again
   * halted   something is wrong that running again won't fix
   */
  end: 'drained' | 'paused' | 'halted';
  error: string | null;
}

/** Resend's default limit is two requests a second. */
const SPACING_MS = 600;
/** This many in a row that were not accepted stops the run. */
const MAX_CONSECUTIVE_PROBLEMS = 3;

export async function runBatch(
  deps: BatchDeps,
  limits: { max: number; deadline: number }
): Promise<BatchResult> {
  const result: BatchResult = { sent: 0, failed: 0, unknown: 0, end: 'paused', error: null };
  let problems = 0;

  for (let i = 0; i < limits.max; i++) {
    if (i > 0) await deps.sleep(SPACING_MS);
    if (deps.now() >= limits.deadline) return result;

    const claim = await deps.claim();
    if (!claim) return { ...result, end: 'drained' };

    // If anything from here to record() throws, the claim stays put on purpose.
    const outcome = await deps.send(claim);
    if (outcome.outcome === 'blocked') {
      await deps.release(claim.deliveryId);
      return { ...result, end: outcome.temporary ? 'paused' : 'halted', error: outcome.error };
    }
    await deps.record(claim.deliveryId, outcome);
    result[outcome.outcome] += 1;

    if (outcome.outcome === 'sent') {
      problems = 0;
    } else {
      problems += 1;
      result.error = outcome.error;
      if (problems >= MAX_CONSECUTIVE_PROBLEMS) return { ...result, end: 'halted' };
    }
  }
  return result;
}
