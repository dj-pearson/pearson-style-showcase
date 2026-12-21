-- Rollback for 20261221000401_newsletter_issues_and_nurture.sql
--
-- Redeploy the previous newsletter-signup and newsletter-confirm first; the
-- new ones write the columns dropped here.
--
-- This drops the send ledger. Re-applying the migration afterwards starts with
-- no memory of who was mailed, so export newsletter_deliveries and
-- newsletter_issues first if anything has been sent. nurture_enrolled_at goes
-- too, so nobody is walked through the sequence again.

BEGIN;

DO $$
BEGIN
  PERFORM cron.unschedule('newsletter-tick');
EXCEPTION WHEN OTHERS THEN
  NULL; -- pg_cron missing or job not scheduled
END;
$$;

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
