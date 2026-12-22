-- Rollback for 20261221000401_newsletter_issues_and_nurture.sql
--
-- Redeploy the previous newsletter-signup and newsletter-confirm first; the
-- new ones write the columns dropped here.
--
-- This drops the send ledger. Re-applying the migration afterwards starts with
-- no memory of who was mailed, so export newsletter_deliveries and
-- newsletter_issues first if anything has been sent. nurture_enrolled_at goes
-- too, so nobody is walked through the sequence again.
--
-- Addresses get their original spelling back and rows that were merged away
-- return as they were, with one deliberate difference: if the row that stood
-- for them can't be mailed now (unsubscribed, switched off by hand, or waiting
-- for a confirmation), they come back inactive too, and unsubscribed if it is.
-- Undoing the merge must not put someone who opted out back on the list.

BEGIN;

DO $$
BEGIN
  PERFORM cron.unschedule('newsletter-tick');
EXCEPTION WHEN OTHERS THEN
  NULL; -- pg_cron missing or job not scheduled
END;
$$;

ALTER TABLE public.newsletter_subscribers
  DROP CONSTRAINT IF EXISTS newsletter_subscribers_email_normal;
DROP INDEX IF EXISTS public.newsletter_subscribers_address_key;

DO $$
DECLARE
  v_expected INTEGER;
  v_restored INTEGER;
BEGIN
  IF to_regclass('public.newsletter_subscriber_merges') IS NULL THEN RETURN; END IF;

  -- Spelling first, so a merged-away row can take its own back.
  UPDATE public.newsletter_subscribers s
  SET email = m.prior ->> 'email'
  FROM public.newsletter_subscriber_merges m
  WHERE m.id = s.id AND m.merged_into = s.id
    AND s.email = public.newsletter_address(m.prior ->> 'email')
    AND s.email <> m.prior ->> 'email';

  SELECT count(*) INTO v_expected
  FROM public.newsletter_subscriber_merges WHERE id <> merged_into;

  INSERT INTO public.newsletter_subscribers
  SELECT (jsonb_populate_record(
    NULL::public.newsletter_subscribers,
    m.prior || CASE WHEN s.active AND s.unsubscribed_at IS NULL THEN '{}'::jsonb ELSE
      jsonb_build_object('active', false,
                         'unsubscribed_at', COALESCE(to_jsonb(s.unsubscribed_at), m.prior -> 'unsubscribed_at'),
                         'confirmation_token_hash', NULL, 'confirmation_sent_at', NULL) END
  )).*
  FROM public.newsletter_subscriber_merges m
  JOIN public.newsletter_subscribers s ON s.id = m.merged_into
  WHERE m.id <> m.merged_into
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_restored = ROW_COUNT;

  -- The originals are dropped below, so losing one has to stop the rollback.
  IF v_restored <> v_expected THEN
    RAISE EXCEPTION 'newsletter rollback: % of % merged rows could be restored; nothing was changed',
      v_restored, v_expected;
  END IF;
  RAISE NOTICE 'newsletter rollback: % merged rows restored', v_restored;
END;
$$;

DROP TABLE IF EXISTS public.newsletter_subscriber_merges;
DROP TABLE IF EXISTS public.newsletter_scheduler;
DROP FUNCTION IF EXISTS public.newsletter_address(TEXT);
DROP FUNCTION IF EXISTS public.record_newsletter_click_consent();
DROP FUNCTION IF EXISTS public.trigger_newsletter_tick();
DROP FUNCTION IF EXISTS public.newsletter_delivery_counts();
DROP FUNCTION IF EXISTS public.expire_newsletter_claims();
DROP FUNCTION IF EXISTS public.newsletter_issue_audience(UUID, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.claim_newsletter_nurture_recipient(TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.claim_newsletter_issue_recipient(UUID);
DROP FUNCTION IF EXISTS public.newsletter_can_receive(BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, BOOLEAN);
DROP TABLE IF EXISTS public.newsletter_deliveries;
DROP TABLE IF EXISTS public.newsletter_issues;

ALTER TABLE public.newsletter_subscribers
  DROP CONSTRAINT IF EXISTS newsletter_subscribers_consent_basis_check,
  DROP COLUMN IF EXISTS nurture_enrolled_at,
  DROP COLUMN IF EXISTS consented_at,
  DROP COLUMN IF EXISTS consent_basis,
  DROP COLUMN IF EXISTS source;

COMMIT;
