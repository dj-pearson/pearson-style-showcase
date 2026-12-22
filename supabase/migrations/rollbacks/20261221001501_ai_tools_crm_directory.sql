-- Rollback of 20261221001501_ai_tools_crm_directory.sql.
--
-- Drops the columns and what was typed into them: which tools are sorted,
-- their CRMs, reviews and sources. Export ai_tools first if any of that is
-- wanted. Run the rollback of 20261221001502 before this one. /ai-tools falls
-- back to the general list.

BEGIN;

DROP INDEX IF EXISTS public.ai_tools_slug_key;

ALTER TABLE public.ai_tools
  DROP CONSTRAINT IF EXISTS ai_tools_slug_format,
  DROP CONSTRAINT IF EXISTS ai_tools_crm_relevance_known,
  DROP CONSTRAINT IF EXISTS ai_tools_integrates_with_known,
  DROP CONSTRAINT IF EXISTS ai_tools_capture_checks_known,
  DROP CONSTRAINT IF EXISTS ai_tools_checks_need_review,
  DROP CONSTRAINT IF EXISTS ai_tools_review_needs_note,
  DROP CONSTRAINT IF EXISTS ai_tools_source_needs_date,
  DROP COLUMN IF EXISTS slug,
  DROP COLUMN IF EXISTS crm_relevance,
  DROP COLUMN IF EXISTS integrates_with,
  DROP COLUMN IF EXISTS capture_checks,
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS review_note,
  DROP COLUMN IF EXISTS source_url,
  DROP COLUMN IF EXISTS source_checked_on;

COMMIT;
