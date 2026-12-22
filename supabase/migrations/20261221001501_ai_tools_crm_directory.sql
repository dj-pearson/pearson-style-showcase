-- /ai-tools as a CRM and sales-stack directory (LEAP-015).
--
-- ai_tools gains:
--   slug               the tool's page, /ai-tools/<slug>. NULL: no page.
--   crm_relevance      core, adjacent or none. NULL: nobody has sorted it yet.
--   integrates_with    CRMs, as CRM_OPTIONS values from src/lib/crm-automation.ts
--   capture_checks     which of the twelve audit checks the tool addresses, as
--                      SCORECARD_CHECKS ids from
--                      supabase/functions/_shared/scorecard.ts
--   reviewed_at        when Dan reviewed it. NULL: the site says "Not reviewed".
--   review_note        what the review consisted of, shown beside the result
--   source_url         the vendor page the description and CRM list came from
--   source_checked_on  when that page was read
--
-- No existing row changes: all of them start unsorted and not reviewed.
-- src/lib/__tests__/ai-tools.test.ts fails when either id list below stops
-- matching the code.
--
-- Safe to re-run. The public pages work without it; the admin form shows the
-- directory fields once it is applied.

BEGIN;

ALTER TABLE public.ai_tools
  ADD COLUMN IF NOT EXISTS slug text,
  ADD COLUMN IF NOT EXISTS crm_relevance text,
  ADD COLUMN IF NOT EXISTS integrates_with text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS capture_checks text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS reviewed_at date,
  ADD COLUMN IF NOT EXISTS review_note text,
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS source_checked_on date;

ALTER TABLE public.ai_tools
  DROP CONSTRAINT IF EXISTS ai_tools_slug_format,
  DROP CONSTRAINT IF EXISTS ai_tools_crm_relevance_known,
  DROP CONSTRAINT IF EXISTS ai_tools_integrates_with_known,
  DROP CONSTRAINT IF EXISTS ai_tools_capture_checks_known,
  DROP CONSTRAINT IF EXISTS ai_tools_checks_need_review,
  DROP CONSTRAINT IF EXISTS ai_tools_review_needs_note,
  DROP CONSTRAINT IF EXISTS ai_tools_source_needs_date;

ALTER TABLE public.ai_tools
  ADD CONSTRAINT ai_tools_slug_format
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 200),
  ADD CONSTRAINT ai_tools_crm_relevance_known
    CHECK (crm_relevance IN ('none', 'adjacent', 'core')),
  ADD CONSTRAINT ai_tools_integrates_with_known
    CHECK (integrates_with <@ ARRAY[
      'hubspot', 'salesforce', 'pipedrive', 'gohighlevel', 'zoho', 'other'
    ]::text[]),
  ADD CONSTRAINT ai_tools_capture_checks_known
    CHECK (capture_checks <@ ARRAY[
      'call-logging', 'email-sync', 'stage-provenance', 'field-decay',
      'duplicates', 'enrichment', 'staleness', 'handoff',
      'stalled-deals', 'routing', 'forecast-variance', 'seller-time'
    ]::text[]),
  -- A list of checks is a verdict, so it needs a review behind it.
  ADD CONSTRAINT ai_tools_checks_need_review
    CHECK (capture_checks = '{}' OR reviewed_at IS NOT NULL),
  ADD CONSTRAINT ai_tools_review_needs_note
    CHECK ((reviewed_at IS NULL) = (review_note IS NULL) AND review_note !~ '^\s*$'),
  ADD CONSTRAINT ai_tools_source_needs_date
    CHECK ((source_url IS NULL) = (source_checked_on IS NULL) AND source_url ~ '^https://');

CREATE UNIQUE INDEX IF NOT EXISTS ai_tools_slug_key ON public.ai_tools (slug);

COMMENT ON COLUMN public.ai_tools.crm_relevance IS
  'core, adjacent or none. NULL means unsorted: listed apart from the CRM directory.';
COMMENT ON COLUMN public.ai_tools.capture_checks IS
  'SCORECARD_CHECKS ids the tool addresses. Only with reviewed_at. Empty on a reviewed row means it addresses none.';
COMMENT ON COLUMN public.ai_tools.reviewed_at IS
  'NULL means not reviewed, and the site says so.';

COMMIT;
