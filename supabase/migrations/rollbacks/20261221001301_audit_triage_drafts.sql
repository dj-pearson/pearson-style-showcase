-- Rollback for 20261221001301_audit_triage_drafts.sql
-- Remove generate-audit-triage and put back the previous crm-scorecard first;
-- both use what this drops.
--
-- This deletes every draft and the record of which ones were sent, and the
-- record of who asked for one. A model config tagged audit_triage loses that
-- tag, and becomes general if it had no other.

BEGIN;

DROP TABLE IF EXISTS public.audit_triage_drafts;
ALTER TABLE public.crm_audit_report_requests DROP COLUMN IF EXISTS triage_consent;
COMMENT ON TABLE public.crm_audit_report_requests IS
  'A request for one report email. Not newsletter consent: do not mail these addresses anything else. Kept 90 days.';

UPDATE public.ai_model_configs
SET use_case = COALESCE(
  NULLIF(array_to_string(
    array_remove(string_to_array(replace(use_case, ' ', ''), ','), 'audit_triage'), ','), ''),
  'general')
WHERE 'audit_triage' = ANY (string_to_array(replace(use_case, ' ', ''), ','));

-- Takes this file's tokens out of whatever the constraint allows now.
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
  IF NOT wanted && allowed THEN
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
       FROM (SELECT unnest(allowed) AS token EXCEPT SELECT unnest(wanted)) AS t)
  );
END
$$;

COMMIT;
