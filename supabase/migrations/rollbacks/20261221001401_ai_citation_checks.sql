-- Rollback for 20261221001401_ai_citation_checks.sql
-- Remove citation-check first; it uses what this drops.
--
-- This deletes every stored result. A model config tagged citation_check loses
-- that tag. One that had no other tag, and any perplexity row, is deleted:
-- nothing else could use it, and as a general model it would be picked for
-- writing.

BEGIN;

DO $$
BEGIN
  PERFORM cron.unschedule('citation-check-tick');
EXCEPTION WHEN OTHERS THEN
  NULL; -- pg_cron is missing, or the job was never scheduled
END;
$$;

DROP FUNCTION IF EXISTS public.trigger_citation_check_tick();
DROP FUNCTION IF EXISTS public.ai_citation_report(INTEGER);
DROP TABLE IF EXISTS public.ai_citation_results;
DROP TABLE IF EXISTS public.ai_citation_runs;
DROP TABLE IF EXISTS public.ai_citation_scheduler;

DELETE FROM public.ai_model_configs
WHERE provider = 'perplexity' OR replace(use_case, ' ', '') = 'citation_check';

UPDATE public.ai_model_configs
SET use_case = array_to_string(
  array_remove(string_to_array(replace(use_case, ' ', ''), ','), 'citation_check'), ',')
WHERE 'citation_check' = ANY (string_to_array(replace(use_case, ' ', ''), ','));

ALTER TABLE public.ai_model_configs
  DROP CONSTRAINT IF EXISTS ai_model_configs_use_case_check;
ALTER TABLE public.ai_model_configs
  ADD CONSTRAINT ai_model_configs_use_case_check CHECK (
    use_case IS NULL
    OR string_to_array(replace(use_case, ' ', ''), ',') <@ ARRAY[
      'general',
      'all',
      'article_generation',
      'audit_triage',
      'content_generation',
      'document_processing',
      'social_content',
      'ticket_response',
      'url_extraction'
    ]
  ) NOT VALID;

ALTER TABLE public.ai_model_configs
  DROP CONSTRAINT IF EXISTS ai_model_configs_provider_check;
ALTER TABLE public.ai_model_configs
  ADD CONSTRAINT ai_model_configs_provider_check CHECK (
    provider IN ('gemini-free', 'gemini-paid', 'claude', 'openai', 'lovable')
  ) NOT VALID;

COMMIT;
