-- Written reads of a scorecard result, drafted by AI and approved by a person
-- (LEAP-011).
--
-- 1. crm_audit_report_requests.triage_consent: the words the person ticked to
--    get one. NULL means they were promised a single email, the report, so
--    nothing else may be sent to that address. That is every row older than
--    this file.
-- 2. audit_triage_drafts: one draft per request. status is
--      draft     waiting for review. Nothing has been emailed.
--      approved  a person approved it and the send was started. It stays here
--                when the mail provider never answered: it may have arrived, so
--                it is not sent again.
--      sent      the mail provider accepted it.
--    A draft goes when its request does, so the 90-day deletion of addresses
--    ("Scorecard Report Request Retention") removes these too: an edited draft
--    can hold a name.
-- 3. ai_model_configs.use_case may name audit_triage.
--
-- Only generate-audit-triage (service role) writes drafts; an admin at aal2 can
-- read them. Applying this file sends nothing.
--
-- Apply this BEFORE deploying crm-scorecard and generate-audit-triage. Safe to
-- re-run.

BEGIN;

ALTER TABLE public.crm_audit_report_requests
  ADD COLUMN IF NOT EXISTS triage_consent TEXT;

COMMENT ON COLUMN public.crm_audit_report_requests.triage_consent IS
  'The wording ticked to also get a written read by email. NULL: not asked for, so do not send one.';
COMMENT ON TABLE public.crm_audit_report_requests IS
  'A request for one report email, plus one written read when triage_consent is set. Not newsletter consent: do not mail these addresses anything else. Kept 90 days.';

CREATE TABLE IF NOT EXISTS public.audit_triage_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  result_id UUID NOT NULL REFERENCES public.crm_audit_results (id) ON DELETE CASCADE,
  report_request_id UUID NOT NULL UNIQUE
    REFERENCES public.crm_audit_report_requests (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'sent')),
  content JSONB NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  dropped JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(dropped) = 'array'),
  version INTEGER NOT NULL DEFAULT 1,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  last_error TEXT,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Nothing leaves draft without a named approver.
  CONSTRAINT audit_triage_drafts_approved CHECK (
    status = 'draft' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  ),
  CONSTRAINT audit_triage_drafts_sent CHECK ((status = 'sent') = (sent_at IS NOT NULL))
);

COMMENT ON COLUMN public.audit_triage_drafts.content IS
  '{note, findings: [{cite, text}], firstFix: {cite, text} | null}. See _shared/audit-triage.ts.';
COMMENT ON COLUMN public.audit_triage_drafts.dropped IS
  'What the model wrote that was removed in code, and why: [{text, cite, reason}].';
COMMENT ON COLUMN public.audit_triage_drafts.version IS
  'Goes up on every edit. Approving names the version that was read.';

CREATE INDEX IF NOT EXISTS idx_audit_triage_drafts_result
  ON public.audit_triage_drafts (result_id);

ALTER TABLE public.audit_triage_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.audit_triage_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.audit_triage_drafts TO authenticated;
GRANT ALL ON public.audit_triage_drafts TO service_role;

DROP POLICY IF EXISTS "Admins can read triage drafts" ON public.audit_triage_drafts;
CREATE POLICY "Admins can read triage drafts" ON public.audit_triage_drafts
  FOR SELECT TO authenticated USING (
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  );

-- Same name and shape as 20261115000001.
DROP POLICY IF EXISTS "audit_triage_drafts requires aal2" ON public.audit_triage_drafts;
CREATE POLICY "audit_triage_drafts requires aal2" ON public.audit_triage_drafts
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

-- Adds to whatever the constraint allows now rather than restating the list,
-- so that migrations landing in any order don't remove each other's token.
-- NOT VALID for the reason given in 20261221000101: an old row outside the
-- list must not stop this file.
DO $$
DECLARE
  definition TEXT;
  allowed TEXT[];
  wanted CONSTANT TEXT[] := ARRAY['audit_triage'];
BEGIN
  SELECT pg_get_constraintdef(oid) INTO definition
    FROM pg_constraint
   WHERE conrelid = 'public.ai_model_configs'::regclass
     AND conname = 'ai_model_configs_use_case_check';
  IF definition IS NULL THEN
    RAISE NOTICE 'ai_model_configs_use_case_check is not there, so every use case is allowed';
    RETURN;
  END IF;

  SELECT array_agg(m[1]) INTO allowed
    FROM regexp_matches(definition, '''([a-z_]+)''', 'g') AS m;
  IF wanted <@ allowed THEN
    RETURN;
  END IF;

  ALTER TABLE public.ai_model_configs DROP CONSTRAINT ai_model_configs_use_case_check;
  EXECUTE format(
    'ALTER TABLE public.ai_model_configs
       ADD CONSTRAINT ai_model_configs_use_case_check CHECK (
         use_case IS NULL
         OR string_to_array(replace(use_case, '' '', ''''), '','') <@ ARRAY[%s]
       ) NOT VALID',
    (SELECT string_agg(quote_literal(token), ', ' ORDER BY token)
       FROM (SELECT unnest(allowed) AS token UNION SELECT unnest(wanted)) AS t)
  );
END
$$;

COMMIT;
