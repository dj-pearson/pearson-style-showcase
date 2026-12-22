/**
 * The CRM Automation Scorecard (LEAP-003). Three POST actions:
 *
 *   save    {answers}           -> {id}. Stores the answers, scored here.
 *   read    {id}                -> {answers, created_at}, or 404.
 *   report  {result_id, email, triage?}
 *                               -> emails the scored report for a saved result.
 *                                  {status: 'sent'}, or 'unknown' (202) when the
 *                                  mail provider never said. `triage: true`
 *                                  also asks for a written read; the reply has
 *                                  triage_requested once that is on record.
 *
 * A saved result is public to anyone holding its random id, so its row has no
 * personal data and `read` touches no other table. The address a report went
 * to is in crm_audit_report_requests, which nothing public reads.
 *
 * Signing up for the newsletter is a separate call to newsletter-signup; a
 * report request is not consent to it.
 */
import { getCorsHeaders, handleCors } from '../_shared/cors.ts';
import {
  checkRateLimit,
  clientNetwork,
  getClientIdentifier,
  createRateLimitResponse,
  type RateLimitConfig,
} from '../_shared/rate-limiter.ts';
import {
  EmailRefused,
  SEND_TIMEOUT_MS,
  withTimeout,
  type LeadDb,
  type LeadDeps,
} from '../_shared/leads.ts';
import { postalAddress } from '../_shared/newsletter-config.ts';
import { createEdgeFunctionLogger } from '../_shared/production-logger.ts';
import { parseAnswers, scoreAnswers } from '../_shared/scorecard.ts';
import { TRIAGE_CONSENT } from '../_shared/triage-consent.ts';
import { validateEmail } from '../newsletter-signup/validation.ts';
import { reportEmail } from './report-email.ts';

const baseLogger = createEdgeFunctionLogger('crm-scorecard');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Per client network (see clientNetwork), held in memory. */
const RATE_LIMITS: Record<string, RateLimitConfig> = {
  save: { windowMs: HOUR, maxRequests: 20, burstAllowance: 0, keyPrefix: 'scorecard-save' },
  read: { windowMs: 60_000, maxRequests: 60, burstAllowance: 0, keyPrefix: 'scorecard-read' },
  report: { windowMs: HOUR, maxRequests: 5, burstAllowance: 0, keyPrefix: 'scorecard-report' },
};

/**
 * Report emails in any 24 hours, counted in the database so that changing
 * network address or restarting the server doesn't reset them. The second one
 * is what stops many clients together from mailing strangers in bulk.
 */
export const REPORTS_PER_ADDRESS = 3;
export const REPORTS_TOTAL = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESULTS = 'crm_audit_results';
const REPORTS = 'crm_audit_report_requests';

function check(what: string, error: { message: string } | null): void {
  if (error) throw new Error(`${what} failed: ${error.message}`);
}

async function findResult(db: LeadDb, id: unknown) {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const { data, error } = await db
    .from(RESULTS)
    .select('answers, created_at')
    .eq('id', id)
    .maybeSingle();
  check('Result lookup', error);
  const answers = parseAnswers(data?.answers);
  return answers ? { answers, created_at: data.created_at as string } : null;
}

/**
 * Report emails that went out, may have, or are going out since yesterday, for
 * one address or all. Only a certain failure is left out: if a timeout were,
 * a slow mail provider would switch both limits off.
 */
async function recentReports(db: LeadDb, email?: string): Promise<number> {
  let query = db
    .from(REPORTS)
    .select('id', { count: 'exact', head: true })
    .gte('created_at', new Date(Date.now() - DAY).toISOString())
    .neq('status', 'failed');
  if (email) query = query.eq('email', email);
  const { count, error } = await query;
  check('Report count', error);
  if (typeof count !== 'number') throw new Error('Report count failed: no count returned');
  return count;
}

export const createScorecardHandler =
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
      const body: Record<string, unknown> | null = await req.json().catch(() => null);
      const action = body?.action;
      if (!body || (action !== 'save' && action !== 'read' && action !== 'report')) {
        return json({ error: 'Invalid request' }, 400);
      }

      const rateLimit = checkRateLimit(
        clientNetwork(getClientIdentifier(req)),
        RATE_LIMITS[action]
      );
      if (!rateLimit.allowed) {
        log.warn('Scorecard rate limit exceeded', { action });
        return createRateLimitResponse(rateLimit, corsHeaders);
      }

      if (action === 'save') {
        const answers = parseAnswers(body.answers);
        if (!answers) return json({ error: 'Answer all twelve questions' }, 400);
        const { rung, weakestGroup } = scoreAnswers(answers);
        const { data, error } = await getDeps()
          .db.from(RESULTS)
          .insert({ answers, rung, weakest_group: weakestGroup })
          .select('id')
          .single();
        check('Result insert', error);
        return json({ id: data.id });
      }

      if (action === 'read') {
        const result = await findResult(getDeps().db, body.id);
        return result ? json(result) : json({ error: 'No such result' }, 404);
      }

      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const valid = validateEmail(email);
      if (!valid.valid) return json({ error: valid.error }, 400);

      const deps = getDeps();
      const result = await findResult(deps.db, body.result_id);
      if (!result) return json({ error: 'No such result' }, 404);

      // Built first, so that a fault in it can't be taken for a doubtful send.
      const triage = body.triage === true;
      const report = reportEmail(String(body.result_id), result.answers, postalAddress(), triage);

      // Claim a place first and count after, so simultaneous requests see each
      // other: they can be refused one too many, never sent one too many.
      const { data: claimed, error: claimError } = await deps.db
        .from(REPORTS)
        .insert({
          result_id: body.result_id,
          email,
          status: 'pending',
          ...(triage ? { triage_consent: TRIAGE_CONSENT } : {}),
        })
        .select('id')
        .single();
      check('Report insert', claimError);

      if (
        (await recentReports(deps.db, email)) > REPORTS_PER_ADDRESS ||
        (await recentReports(deps.db)) > REPORTS_TOTAL
      ) {
        const { error } = await deps.db.from(REPORTS).delete().eq('id', claimed.id);
        check('Report release', error);
        log.warn('Daily scorecard report limit reached');
        // Doesn't say which limit, so nobody can test whether an address was used.
        return json({ error: 'Too many reports requested. Try again tomorrow.' }, 429);
      }

      let status: 'sent' | 'failed' | 'unknown';
      try {
        await withTimeout(
          deps.sendEmail({ to: email, replyTo: 'dan@danpearson.net', ...report }),
          sendTimeoutMs
        );
        status = 'sent';
      } catch (error) {
        status = error instanceof EmailRefused ? 'failed' : 'unknown';
        log.error(`Scorecard report ${claimed.id}: ${status}`, error);
      }

      const { error: statusError } = await deps.db
        .from(REPORTS)
        .update({ status })
        .eq('id', claimed.id);
      if (statusError)
        log.error(`Could not record the status of report ${claimed.id}`, statusError);

      if (status === 'failed') return json({ error: 'The report was not sent' }, 502);
      return json(
        { status, ...(triage ? { triage_requested: true } : {}) },
        status === 'sent' ? 200 : 202
      );
    } catch (error) {
      log.error('crm-scorecard failed', error);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  };
