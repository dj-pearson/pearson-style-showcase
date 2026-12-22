-- Newsletter consent record, issues, and the send ledger (LEAP-007).
--
-- Builds on 20261116000107_newsletter_double_opt_in.sql, which already added
-- confirmed_at and unsubscribed_at.
--
-- newsletter_subscribers gains:
--   source                where the signup form was (list in
--                         supabase/functions/_shared/newsletter-consent.ts).
--                         NULL means it was never recorded, which is true of
--                         every row older than this file.
--   consent_basis         how we know the person agreed. NULL means nothing
--                         is recorded, and a row with NULL gets no mail.
--   consented_at          when they agreed, by that basis.
--   nurture_enrolled_at   set by newsletter-confirm on the click. Nobody who
--                         confirmed before this file has it, so nobody already
--                         on the list is walked through the sequence.
--
-- consent_basis values:
--   double_opt_in         the person clicked the emailed confirmation link
--   legacy_single_opt_in  the row was active before double opt-in existed. The
--                         old form asked for no confirmation, nobody clicked a
--                         link, and confirmed_at on these rows is a backfill
--                         of the signup date. An issue skips them unless the
--                         admin includes them; nurture always skips them.
--
-- No mail can be sent by applying this file. newsletter-send refuses unless
-- its NEWSLETTER_SEND_ENABLED secret is exactly 'true'.
--
-- Deploy order: this file first, then the edge functions straight after (the
-- new newsletter-signup, -confirm and -unsubscribe use what it creates). No
-- step to repeat by hand: someone who confirms through the old function in
-- between has no consent_basis, and newsletter-send and newsletter-confirm
-- fill it in through record_newsletter_click_consent().
--
-- Addresses become lower case, one row each (section 1a). Rows merged away are
-- kept whole in newsletter_subscriber_merges.
--
-- Safe to re-run: guards on every object, the backfills only fill NULLs, and
-- once addresses are lower case there is nothing left to merge.

BEGIN;

-- 1. Consent record ----------------------------------------------------------

ALTER TABLE public.newsletter_subscribers
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS consent_basis TEXT,
  ADD COLUMN IF NOT EXISTS consented_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS nurture_enrolled_at TIMESTAMPTZ;

-- An unknown basis is refused, never coerced. NULL is allowed because a
-- pending signup has not consented yet.
ALTER TABLE public.newsletter_subscribers
  DROP CONSTRAINT IF EXISTS newsletter_subscribers_consent_basis_check;
ALTER TABLE public.newsletter_subscribers
  ADD CONSTRAINT newsletter_subscribers_consent_basis_check
  CHECK (consent_basis IN ('double_opt_in', 'legacy_single_opt_in'));

-- 1a. One row per address.
--
-- email was unique by exact case, and signup stored it as typed until October
-- 2025, so Jane@x.com and jane@x.com could both be active: two copies of every
-- issue, and unsubscribing one left the other on the list.

-- The one spelling an address is stored in: lower case, no whitespace of any
-- kind at either end. The characters are the ones trim() removes in the signup
-- function (btrim alone leaves tabs and newlines). Whitespace inside an address
-- stays: taking it out would make an address nobody typed. Changing this means
-- rebuilding the index and the check below, which both use it.
CREATE OR REPLACE FUNCTION public.newsletter_address(p_email TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT lower(regexp_replace(
    p_email,
    '^[ \t\n\v\f\r\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+'
      || '|[ \t\n\v\f\r\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$',
    '', 'g'));
$$;

-- This table keeps every row as it was before being merged or lowercased. The
-- rollback restores from it, and newsletter-unsubscribe uses it to follow a
-- link signed for a row that is gone. It holds addresses, so nobody but the
-- service role can read it, and deleting the subscriber deletes these too.

CREATE TABLE IF NOT EXISTS public.newsletter_subscriber_merges (
  id UUID PRIMARY KEY,
  -- The row that now stands for this address; equal to id when that row was
  -- kept and only its email or status changed.
  merged_into UUID NOT NULL REFERENCES public.newsletter_subscribers(id) ON DELETE CASCADE,
  prior JSONB NOT NULL,
  merged_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_newsletter_subscriber_merges_into
  ON public.newsletter_subscriber_merges (merged_into);

ALTER TABLE public.newsletter_subscriber_merges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.newsletter_subscriber_merges FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.newsletter_subscriber_merges TO service_role;

DO $$
DECLARE
  v_changed INTEGER;
  v_removed INTEGER;
  v_opted_out INTEGER;
BEGIN
  -- One whole row is kept per address, never a mix of columns from several, so
  -- its consent dates stay the ones it was recorded with. First choice:
  --   1. an opt-out: an unsubscribed row, the latest one, or else a confirmed
  --      row someone switched off by hand (no unsubscribed_at). An opt-out on
  --      any spelling covers them all, even if another signed up later.
  --   2. an active row whose confirmation link was clicked
  --   3. an active row from before confirmation links (0107 backfill)
  --   4. a pending row, the one mailed last
  -- A pending link on a row that is not kept stops working.
  WITH ranked AS (
    SELECT s.id,
           public.newsletter_address(s.email) AS address,
           first_value(s.id) OVER w AS keep,
           count(*) OVER (PARTITION BY public.newsletter_address(s.email)) AS copies
    FROM public.newsletter_subscribers s
    WINDOW w AS (
      PARTITION BY public.newsletter_address(s.email)
      ORDER BY
        CASE
          WHEN s.unsubscribed_at IS NOT NULL
               OR (NOT s.active AND s.confirmed_at IS NOT NULL) THEN 1
          WHEN s.active AND s.confirmation_sent_at IS NOT NULL
               AND s.confirmed_at >= s.confirmation_sent_at THEN 2
          WHEN s.active AND s.confirmed_at IS NOT NULL THEN 3
          ELSE 4
        END,
        s.unsubscribed_at DESC NULLS LAST,
        s.confirmed_at ASC NULLS LAST,
        s.confirmation_sent_at DESC NULLS LAST,
        s.id
    )
  )
  INSERT INTO public.newsletter_subscriber_merges (id, merged_into, prior)
  SELECT s.id, r.keep, to_jsonb(s)
  FROM ranked r
  JOIN public.newsletter_subscribers s ON s.id = r.id
  WHERE r.copies > 1 OR s.email <> r.address
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_changed = ROW_COUNT;

  DELETE FROM public.newsletter_subscribers s
  USING public.newsletter_subscriber_merges m
  WHERE m.id = s.id AND m.merged_into <> s.id;
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  -- An address someone opted out of gets no mail and has no live confirm link.
  UPDATE public.newsletter_subscribers s
  SET active = false,
      confirmation_token_hash = NULL,
      confirmation_sent_at = NULL
  WHERE (s.unsubscribed_at IS NOT NULL OR (NOT s.active AND s.confirmed_at IS NOT NULL))
    AND v_removed > 0
    AND EXISTS (
      SELECT 1 FROM public.newsletter_subscriber_merges m
      WHERE m.merged_into = s.id AND m.id <> s.id);
  GET DIAGNOSTICS v_opted_out = ROW_COUNT;

  UPDATE public.newsletter_subscribers
  SET email = public.newsletter_address(email)
  WHERE email <> public.newsletter_address(email);

  RAISE NOTICE 'newsletter: % duplicate rows merged away (% addresses kept as opted out); % kept rows recorded before a change. Originals are in newsletter_subscriber_merges.',
    v_removed, v_opted_out, v_changed - v_removed;
END;
$$;

-- The check is what makes an exact lookup by the lowercased address enough.
ALTER TABLE public.newsletter_subscribers
  DROP CONSTRAINT IF EXISTS newsletter_subscribers_email_normal;
ALTER TABLE public.newsletter_subscribers
  ADD CONSTRAINT newsletter_subscribers_email_normal CHECK (email = public.newsletter_address(email));
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_subscribers_address_key
  ON public.newsletter_subscribers (public.newsletter_address(email));

-- 1b. What is known about consent.
--
-- Confirmed through the US-107 link: newsletter-confirm only acts on a row
-- whose confirmation was mailed, and leaves confirmation_sent_at in place.
-- A function because the edge functions call it too, for rows confirmed by the
-- old newsletter-confirm after this file ran. It never sets nurture_enrolled_at.
CREATE OR REPLACE FUNCTION public.record_newsletter_click_consent()
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.newsletter_subscribers
  SET consent_basis = 'double_opt_in',
      consented_at = confirmed_at
  WHERE consent_basis IS NULL
    AND active = true
    AND unsubscribed_at IS NULL
    AND confirmation_sent_at IS NOT NULL
    AND confirmed_at >= confirmation_sent_at;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.record_newsletter_click_consent() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_newsletter_click_consent() TO service_role;

SELECT public.record_newsletter_click_consent();

-- Active with a confirmed_at but never mailed a confirmation: the US-107
-- backfill. consented_at is when the form was submitted.
UPDATE public.newsletter_subscribers
SET consent_basis = 'legacy_single_opt_in',
    consented_at = COALESCE(subscribed_at, created_at)
WHERE consent_basis IS NULL
  AND active = true
  AND unsubscribed_at IS NULL
  AND confirmation_sent_at IS NULL
  AND confirmed_at IS NOT NULL;

-- Everyone else (pending, unsubscribed) keeps NULL. An unsubscribe clears
-- confirmation_sent_at, so which basis a past subscriber had can't be told.

COMMENT ON COLUMN public.newsletter_subscribers.source IS
  'Signup form the address came from; allowed values are in _shared/newsletter-consent.ts. NULL = never recorded.';
COMMENT ON COLUMN public.newsletter_subscribers.consent_basis IS
  'double_opt_in = clicked the confirmation link. legacy_single_opt_in = active before double opt-in existed; no click, and confirmed_at is a backfilled signup date. NULL = nothing recorded, gets no mail.';
COMMENT ON COLUMN public.newsletter_subscribers.nurture_enrolled_at IS
  'Set by newsletter-confirm when the link is clicked. NULL = never gets the nurture sequence.';

-- The one definition of who may be mailed. Claims and counts both use it.
CREATE OR REPLACE FUNCTION public.newsletter_can_receive(
  p_active BOOLEAN,
  p_confirmed_at TIMESTAMPTZ,
  p_unsubscribed_at TIMESTAMPTZ,
  p_consent_basis TEXT,
  p_include_legacy BOOLEAN
) RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT COALESCE(p_active, false)
     AND p_confirmed_at IS NOT NULL
     AND p_unsubscribed_at IS NULL
     AND COALESCE(
           p_consent_basis = 'double_opt_in'
           OR (COALESCE(p_include_legacy, false) AND p_consent_basis = 'legacy_single_opt_in'),
           false);
$$;

-- 2. Issues ------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.newsletter_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 200 AND subject !~ '[\r\n]'),
  body_markdown TEXT NOT NULL CHECK (length(btrim(body_markdown)) BETWEEN 1 AND 100000),
  -- Change detection for "tested exactly this", not a security hash.
  content_hash TEXT GENERATED ALWAYS AS (md5(md5(subject) || md5(body_markdown))) STORED,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'sending', 'stopped', 'sent')),
  tested_hash TEXT,
  tested_at TIMESTAMPTZ,
  tested_to TEXT,
  include_legacy BOOLEAN NOT NULL DEFAULT false,
  recipient_count INTEGER,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error TEXT,
  created_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Nothing leaves draft without a test of this exact content and a named
  -- approver. It also freezes the content: editing an approved issue changes
  -- content_hash, which this refuses.
  CONSTRAINT newsletter_issues_tested_and_approved CHECK (
    status = 'draft'
    OR (tested_hash IS NOT NULL AND tested_hash = content_hash
        AND approved_by IS NOT NULL AND approved_at IS NOT NULL
        AND recipient_count IS NOT NULL)
  )
);

DROP TRIGGER IF EXISTS update_newsletter_issues_updated_at ON public.newsletter_issues;
CREATE TRIGGER update_newsletter_issues_updated_at
  BEFORE UPDATE ON public.newsletter_issues
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3. Send ledger -------------------------------------------------------------
--
-- One row per subscriber per issue or nurture step, inserted BEFORE the mail
-- goes out. The unique constraints are what stop a retry, a double click or
-- two overlapping cron runs from mailing someone twice.
--
--   claimed  about to be sent. Still claimed 15 minutes later means the sender
--            died in between; it is relabelled unknown.
--   sent     Resend accepted it
--   failed   Resend refused it; nothing was sent
--   unknown  no answer, so it may or may not have arrived. Never retried.

CREATE TABLE IF NOT EXISTS public.newsletter_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id UUID NOT NULL REFERENCES public.newsletter_subscribers(id) ON DELETE CASCADE,
  issue_id UUID REFERENCES public.newsletter_issues(id) ON DELETE RESTRICT,
  nurture_step TEXT CHECK (nurture_step ~ '^[a-z0-9-]{1,40}$'),
  status TEXT NOT NULL DEFAULT 'claimed'
    CHECK (status IN ('claimed', 'sent', 'failed', 'unknown')),
  provider_id TEXT,
  error TEXT,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  CONSTRAINT newsletter_deliveries_one_target CHECK (num_nonnulls(issue_id, nurture_step) = 1),
  CONSTRAINT newsletter_deliveries_issue_once UNIQUE (issue_id, subscriber_id),
  CONSTRAINT newsletter_deliveries_step_once UNIQUE (nurture_step, subscriber_id)
);

CREATE INDEX IF NOT EXISTS idx_newsletter_deliveries_subscriber
  ON public.newsletter_deliveries (subscriber_id);
CREATE INDEX IF NOT EXISTS idx_newsletter_deliveries_claimed
  ON public.newsletter_deliveries (claimed_at) WHERE status = 'claimed';

-- 4. Access ------------------------------------------------------------------
--
-- Admins at aal2 read both tables and write drafts. Status, test and approval
-- columns are not granted to them: only newsletter-send (service role) moves
-- an issue out of draft or writes the ledger.

ALTER TABLE public.newsletter_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_deliveries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.newsletter_issues, public.newsletter_deliveries FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.newsletter_issues TO authenticated;
GRANT INSERT (subject, body_markdown), UPDATE (subject, body_markdown)
  ON public.newsletter_issues TO authenticated;
GRANT SELECT ON public.newsletter_deliveries TO authenticated;
GRANT ALL ON public.newsletter_issues, public.newsletter_deliveries TO service_role;

DROP POLICY IF EXISTS "Admins read newsletter issues" ON public.newsletter_issues;
CREATE POLICY "Admins read newsletter issues" ON public.newsletter_issues
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Admins create newsletter drafts" ON public.newsletter_issues;
CREATE POLICY "Admins create newsletter drafts" ON public.newsletter_issues
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') AND status = 'draft');
DROP POLICY IF EXISTS "Admins edit newsletter drafts" ON public.newsletter_issues;
CREATE POLICY "Admins edit newsletter drafts" ON public.newsletter_issues
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND status = 'draft')
  WITH CHECK (public.has_role(auth.uid(), 'admin') AND status = 'draft');
DROP POLICY IF EXISTS "Admins delete newsletter drafts" ON public.newsletter_issues;
CREATE POLICY "Admins delete newsletter drafts" ON public.newsletter_issues
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND status = 'draft');

DROP POLICY IF EXISTS "Admins read newsletter deliveries" ON public.newsletter_deliveries;
CREATE POLICY "Admins read newsletter deliveries" ON public.newsletter_deliveries
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Same restrictive aal2 rule as 20261115000001.
DROP POLICY IF EXISTS "newsletter_issues requires aal2" ON public.newsletter_issues;
CREATE POLICY "newsletter_issues requires aal2" ON public.newsletter_issues
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');
DROP POLICY IF EXISTS "newsletter_deliveries requires aal2" ON public.newsletter_deliveries;
CREATE POLICY "newsletter_deliveries requires aal2" ON public.newsletter_deliveries
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

-- 5. Claims and counts (service role only) -----------------------------------
--
-- A claim picks one person, re-checks that they may be mailed, and writes the
-- ledger row, all in one transaction immediately before that one send. The
-- subscriber row is locked, so an unsubscribe lands either before the check or
-- after the claim. A parallel worker skips the locked row; if it lost a race
-- the insert does nothing and the loop looks again with a fresh snapshot.

CREATE OR REPLACE FUNCTION public.claim_newsletter_issue_recipient(p_issue_id UUID)
RETURNS TABLE (delivery_id UUID, subscriber_id UUID, email TEXT)
LANGUAGE plpgsql
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_issue public.newsletter_issues%ROWTYPE;
  v_sub RECORD;
  v_delivery UUID;
BEGIN
  LOOP
    -- Read every time round, so Stop takes effect on the next recipient.
    SELECT * INTO v_issue FROM public.newsletter_issues i
    WHERE i.id = p_issue_id AND i.status = 'sending';
    IF NOT FOUND THEN RETURN; END IF;

    SELECT s.id, s.email INTO v_sub
    FROM public.newsletter_subscribers s
    WHERE public.newsletter_can_receive(
            s.active, s.confirmed_at, s.unsubscribed_at, s.consent_basis, v_issue.include_legacy)
      -- Someone who confirms mid-send was not in the count that was approved.
      AND s.confirmed_at <= v_issue.approved_at
      AND NOT EXISTS (
        SELECT 1 FROM public.newsletter_deliveries d
        WHERE d.issue_id = p_issue_id AND d.subscriber_id = s.id)
    ORDER BY s.confirmed_at, s.id
    LIMIT 1
    FOR UPDATE OF s SKIP LOCKED;
    IF NOT FOUND THEN RETURN; END IF;

    INSERT INTO public.newsletter_deliveries AS d (issue_id, subscriber_id)
    VALUES (p_issue_id, v_sub.id)
    ON CONFLICT ON CONSTRAINT newsletter_deliveries_issue_once DO NOTHING
    RETURNING d.id INTO v_delivery;

    IF v_delivery IS NOT NULL THEN
      RETURN QUERY SELECT v_delivery, v_sub.id, v_sub.email;
      RETURN;
    END IF;
  END LOOP;
END;
$$;

-- p_after/p_before bound confirmed_at. The lower bound is what stops a backlog
-- from going out when sending is switched on after months off.
CREATE OR REPLACE FUNCTION public.claim_newsletter_nurture_recipient(
  p_step TEXT,
  p_previous_step TEXT,
  p_after TIMESTAMPTZ,
  p_before TIMESTAMPTZ
)
RETURNS TABLE (delivery_id UUID, subscriber_id UUID, email TEXT)
LANGUAGE plpgsql
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_sub RECORD;
  v_delivery UUID;
BEGIN
  LOOP
    SELECT s.id, s.email INTO v_sub
    FROM public.newsletter_subscribers s
    WHERE public.newsletter_can_receive(
            s.active, s.confirmed_at, s.unsubscribed_at, s.consent_basis, false)
      AND s.nurture_enrolled_at IS NOT NULL
      AND s.confirmed_at > p_after
      AND s.confirmed_at <= p_before
      AND NOT EXISTS (
        SELECT 1 FROM public.newsletter_deliveries d
        WHERE d.nurture_step = p_step AND d.subscriber_id = s.id)
      AND (p_previous_step IS NULL OR EXISTS (
        SELECT 1 FROM public.newsletter_deliveries d
        WHERE d.nurture_step = p_previous_step AND d.subscriber_id = s.id AND d.status = 'sent'))
    ORDER BY s.confirmed_at, s.id
    LIMIT 1
    FOR UPDATE OF s SKIP LOCKED;
    IF NOT FOUND THEN RETURN; END IF;

    INSERT INTO public.newsletter_deliveries AS d (nurture_step, subscriber_id)
    VALUES (p_step, v_sub.id)
    ON CONFLICT ON CONSTRAINT newsletter_deliveries_step_once DO NOTHING
    RETURNING d.id INTO v_delivery;

    IF v_delivery IS NOT NULL THEN
      RETURN QUERY SELECT v_delivery, v_sub.id, v_sub.email;
      RETURN;
    END IF;
  END LOOP;
END;
$$;

-- People this issue would still go to, split by basis. Used for the number in
-- the confirmation dialog, the check that it still holds, and "are we done".
CREATE OR REPLACE FUNCTION public.newsletter_issue_audience(p_issue_id UUID, p_cutoff TIMESTAMPTZ)
RETURNS TABLE (double_opt_in BIGINT, legacy BIGINT)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT count(*) FILTER (WHERE s.consent_basis = 'double_opt_in'),
         count(*) FILTER (WHERE s.consent_basis = 'legacy_single_opt_in')
  FROM public.newsletter_subscribers s
  WHERE public.newsletter_can_receive(
          s.active, s.confirmed_at, s.unsubscribed_at, s.consent_basis, true)
    AND s.confirmed_at <= p_cutoff
    AND NOT EXISTS (
      SELECT 1 FROM public.newsletter_deliveries d
      WHERE d.issue_id = p_issue_id AND d.subscriber_id = s.id);
$$;

CREATE OR REPLACE FUNCTION public.expire_newsletter_claims()
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.newsletter_deliveries
  SET status = 'unknown',
      finished_at = now(),
      error = 'The sender stopped between claiming this and recording a result.'
  WHERE status = 'claimed' AND claimed_at < now() - interval '15 minutes';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.newsletter_delivery_counts()
RETURNS TABLE (issue_id UUID, nurture_step TEXT, status TEXT, count BIGINT)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT d.issue_id, d.nurture_step,
         -- Honest even when nothing has run to relabel it.
         CASE WHEN d.status = 'claimed' AND d.claimed_at < now() - interval '15 minutes'
              THEN 'unknown' ELSE d.status END,
         count(*)
  FROM public.newsletter_deliveries d
  GROUP BY 1, 2, 3;
$$;

REVOKE ALL ON FUNCTION
  public.claim_newsletter_issue_recipient(UUID),
  public.claim_newsletter_nurture_recipient(TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ),
  public.newsletter_issue_audience(UUID, TIMESTAMPTZ),
  public.expire_newsletter_claims(),
  public.newsletter_delivery_counts()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.claim_newsletter_issue_recipient(UUID),
  public.claim_newsletter_nurture_recipient(TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ),
  public.newsletter_issue_audience(UUID, TIMESTAMPTZ),
  public.expire_newsletter_claims(),
  public.newsletter_delivery_counts()
TO service_role;

-- 6. Schedule ----------------------------------------------------------------
--
-- Same shape as trigger_maintenance_scheduler() in 20260716000000, with the
-- same app.settings.* configuration. While sending is off each tick only
-- records that it arrived.
--
-- Without pg_cron, pg_net or those settings no tick ever arrives and nothing
-- here raises an error, so newsletter-send writes the time of each one and the
-- admin shows it. No row means none has arrived.

CREATE TABLE IF NOT EXISTS public.newsletter_scheduler (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  last_tick_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE public.newsletter_scheduler ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.newsletter_scheduler FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.newsletter_scheduler TO service_role;

CREATE OR REPLACE FUNCTION public.trigger_newsletter_tick()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url text := current_setting('app.settings.functions_url', true);
  v_key text := current_setting('app.settings.service_role_key', true);
BEGIN
  IF COALESCE(v_url, '') = '' OR COALESCE(v_key, '') = '' THEN
    RAISE NOTICE 'newsletter tick: app.settings.functions_url / service_role_key not configured; skipping';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := v_url || '/newsletter-send',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body    := jsonb_build_object('action', 'tick')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_newsletter_tick() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  CREATE EXTENSION IF NOT EXISTS pg_net;
  BEGIN
    PERFORM cron.unschedule('newsletter-tick');
  EXCEPTION WHEN OTHERS THEN
    NULL; -- not scheduled yet
  END;
  PERFORM cron.schedule('newsletter-tick', '*/5 * * * *', 'SELECT public.trigger_newsletter_tick();');
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'newsletter tick: pg_cron/pg_net unavailable (%). Point an external cron at POST /newsletter-send {"action":"tick"} with the service-role key.', SQLERRM;
END;
$$;

COMMIT;
