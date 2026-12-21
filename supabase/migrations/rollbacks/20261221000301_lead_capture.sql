-- Rollback for 20261221000301_lead_capture.sql
-- Redeploy the previous send-contact-email and remove submit-audit-request
-- first; both insert columns dropped here.
--
-- This deletes every audit request, the stage history and the attribution on
-- contact messages. The messages themselves stay. Export audit_requests and
-- lead_stage_events before running it if any of that is worth keeping.

BEGIN;

DROP TRIGGER IF EXISTS record_stage_change ON public.contact_submissions;
DROP POLICY IF EXISTS "Admins can move leads" ON public.contact_submissions;
DROP POLICY IF EXISTS "Admins can read leads" ON public.contact_submissions;
DROP INDEX IF EXISTS public.uq_contact_submissions_submission_id;
DROP INDEX IF EXISTS public.idx_contact_submissions_stage_submitted;

-- user_agent and referrer_url predate this migration (20251119023055), and
-- so does the aal2 policy (20261115000001).
ALTER TABLE public.contact_submissions
  DROP CONSTRAINT IF EXISTS contact_submissions_stage_check,
  DROP CONSTRAINT IF EXISTS contact_submissions_notification_check,
  DROP COLUMN IF EXISTS submission_id,
  DROP COLUMN IF EXISTS cta_id,
  DROP COLUMN IF EXISTS referring_page,
  DROP COLUMN IF EXISTS landing_page,
  DROP COLUMN IF EXISTS utm_source,
  DROP COLUMN IF EXISTS utm_medium,
  DROP COLUMN IF EXISTS utm_campaign,
  DROP COLUMN IF EXISTS utm_term,
  DROP COLUMN IF EXISTS utm_content,
  DROP COLUMN IF EXISTS stage,
  DROP COLUMN IF EXISTS notification_status;

-- Back to the Supabase default grants; RLS still decides what is visible.
GRANT ALL ON public.contact_submissions TO anon, authenticated;

DROP TABLE IF EXISTS public.audit_requests;
DROP TABLE IF EXISTS public.lead_stage_events;
DROP FUNCTION IF EXISTS public.record_lead_stage_change();

COMMIT;
