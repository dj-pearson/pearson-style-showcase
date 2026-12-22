-- Rollback of 20261221001101_case_study_provenance.sql.
--
-- Drops the columns and what was typed into them: slugs, client details and
-- every metric. Export case_studies first if any row has been filled in.
-- The site falls back to showing no case study pages.

BEGIN;

DROP POLICY IF EXISTS "Admins at aal2 can manage case studies" ON public.case_studies;

DROP INDEX IF EXISTS public.case_studies_slug_key;

ALTER TABLE public.case_studies
  DROP CONSTRAINT IF EXISTS case_studies_slug_format,
  DROP CONSTRAINT IF EXISTS case_studies_vertical_format,
  DROP CONSTRAINT IF EXISTS case_studies_rungs_on_ladder,
  DROP CONSTRAINT IF EXISTS case_studies_name_needs_permission,
  DROP CONSTRAINT IF EXISTS case_studies_metrics_is_array,
  DROP COLUMN IF EXISTS slug,
  DROP COLUMN IF EXISTS vertical,
  DROP COLUMN IF EXISTS ladder_rung_before,
  DROP COLUMN IF EXISTS ladder_rung_after,
  DROP COLUMN IF EXISTS client_named,
  DROP COLUMN IF EXISTS client_name,
  DROP COLUMN IF EXISTS client_descriptor,
  DROP COLUMN IF EXISTS metrics;

COMMENT ON COLUMN public.case_studies.results IS NULL;

COMMIT;
