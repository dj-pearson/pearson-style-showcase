-- Case studies with provenance (LEAP-006).
--
-- 1. case_studies gains a slug (its page is /case-studies/<slug>), the buyer's
--    vertical, the Pipeline Automation Ladder rung before and after, who the
--    client is and whether they agreed to be named, and metrics.
-- 2. An admin can manage the table. Until now it had a public read policy for
--    published rows and a service-role policy, so nobody could edit a draft
--    from the dashboard.
--
-- metrics is an array of
--   { name, value, unit, period, label, provenance }
-- where label is measured, floor or unmeasured. src/lib/case-studies.ts
-- decides what may be shown: a metric without provenance never is.
--
-- Published rows are readable by anyone, column by column. So a client's name
-- can only be stored once they have agreed to be named: see the CHECK.
--
-- Safe to re-run. Apply before using the Case Studies tab; the public pages
-- work without it.

BEGIN;

ALTER TABLE public.case_studies
  ADD COLUMN IF NOT EXISTS slug text,
  ADD COLUMN IF NOT EXISTS vertical text,
  ADD COLUMN IF NOT EXISTS ladder_rung_before smallint,
  ADD COLUMN IF NOT EXISTS ladder_rung_after smallint,
  ADD COLUMN IF NOT EXISTS client_named boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS client_name text,
  ADD COLUMN IF NOT EXISTS client_descriptor text,
  ADD COLUMN IF NOT EXISTS metrics jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.case_studies
  DROP CONSTRAINT IF EXISTS case_studies_slug_format,
  DROP CONSTRAINT IF EXISTS case_studies_vertical_format,
  DROP CONSTRAINT IF EXISTS case_studies_rungs_on_ladder,
  DROP CONSTRAINT IF EXISTS case_studies_name_needs_permission,
  DROP CONSTRAINT IF EXISTS case_studies_metrics_is_array;

ALTER TABLE public.case_studies
  ADD CONSTRAINT case_studies_slug_format
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 200),
  ADD CONSTRAINT case_studies_vertical_format
    CHECK (vertical ~ '^[a-z0-9-]{1,40}$'),
  ADD CONSTRAINT case_studies_rungs_on_ladder
    CHECK (ladder_rung_before BETWEEN 0 AND 4 AND ladder_rung_after BETWEEN 0 AND 4),
  ADD CONSTRAINT case_studies_name_needs_permission
    CHECK (client_name IS NULL OR client_named),
  ADD CONSTRAINT case_studies_metrics_is_array
    CHECK (jsonb_typeof(metrics) = 'array');

CREATE UNIQUE INDEX IF NOT EXISTS case_studies_slug_key ON public.case_studies (slug);

COMMENT ON COLUMN public.case_studies.client_named IS
  'True only when the client has agreed to be named. Otherwise the site shows client_descriptor.';
COMMENT ON COLUMN public.case_studies.metrics IS
  'Array of {name, value, unit, period, label, provenance}. label: measured, floor or unmeasured. No provenance, not shown.';
COMMENT ON COLUMN public.case_studies.results IS
  'Unsourced result lines from before metrics existed. The site no longer shows them.';

GRANT SELECT, INSERT, UPDATE, DELETE ON public.case_studies TO authenticated;

-- One policy with both conditions. The usual restrictive "requires aal2"
-- policy would also hide published rows from anyone signed in without a second
-- factor, and those are public.
DROP POLICY IF EXISTS "Admins at aal2 can manage case studies" ON public.case_studies;
CREATE POLICY "Admins at aal2 can manage case studies" ON public.case_studies
  FOR ALL TO authenticated
  USING (
    (auth.jwt() ->> 'aal') = 'aal2'
    AND (
      auth.jwt() ->> 'role' = 'admin'
      OR public.is_email_whitelisted(auth.jwt() ->> 'email')
      OR public.has_role(auth.uid(), 'admin')
    )
  )
  WITH CHECK (
    (auth.jwt() ->> 'aal') = 'aal2'
    AND (
      auth.jwt() ->> 'role' = 'admin'
      OR public.is_email_whitelisted(auth.jwt() ->> 'email')
      OR public.has_role(auth.uid(), 'admin')
    )
  );

COMMIT;
