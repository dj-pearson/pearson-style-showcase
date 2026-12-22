-- CRM Automation Scorecard (LEAP-003).
--
-- 1. crm_audit_results: one row per completed scorecard. Anyone who has a
--    row's random id can read that row through the crm-scorecard function, so
--    it holds nothing about the person: no name, address, IP or browser.
-- 2. crm_audit_report_requests: where a report was emailed, and when. Kept
--    apart from the shareable row, and the daily limits on report email are
--    counted from it.
--
-- There is no anon access to either table, so results can't be listed. The
-- function writes and reads with the service role; an admin at aal2 can read
-- both. audit_requests.scorecard_result_id holds a result id as text and stays
-- without a foreign key: a bad id in a link must not lose an audit request.
--
-- Apply this BEFORE deploying crm-scorecard and maintenance-runner. Safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS public.crm_audit_results (
  -- Version 4: 122 random bits. It is the only thing that guards the row.
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  answers JSONB NOT NULL CHECK (jsonb_typeof(answers) = 'object'),
  rung SMALLINT NOT NULL CHECK (rung BETWEEN 0 AND 4),
  weakest_group TEXT CHECK (weakest_group IN ('Capture', 'Data', 'Flow', 'Trust')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.crm_audit_results IS
  'Readable by anyone holding the id. Never add personal data; see crm_audit_report_requests.';
COMMENT ON COLUMN public.crm_audit_results.answers IS
  'Check id to answer position, as in supabase/functions/_shared/scorecard.ts.';
COMMENT ON COLUMN public.crm_audit_results.rung IS
  'As scored by the server on the day, for reporting. The result page scores the answers again.';
COMMENT ON COLUMN public.crm_audit_results.weakest_group IS
  'NULL when every answer was the top one.';

CREATE INDEX IF NOT EXISTS idx_crm_audit_results_created
  ON public.crm_audit_results (created_at DESC);

CREATE TABLE IF NOT EXISTS public.crm_audit_report_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  result_id UUID NOT NULL REFERENCES public.crm_audit_results (id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'unknown')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.crm_audit_report_requests IS
  'A request for one report email. Not newsletter consent: do not mail these addresses anything else. Kept 90 days.';
COMMENT ON COLUMN public.crm_audit_report_requests.status IS
  'failed: certainly not sent. unknown: the mail provider did not say. All but failed count towards the daily limits.';

CREATE INDEX IF NOT EXISTS idx_crm_audit_report_requests_created
  ON public.crm_audit_report_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_audit_report_requests_email
  ON public.crm_audit_report_requests (email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_audit_report_requests_result
  ON public.crm_audit_report_requests (result_id);

ALTER TABLE public.crm_audit_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_audit_report_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.crm_audit_results, public.crm_audit_report_requests
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.crm_audit_results, public.crm_audit_report_requests TO authenticated;
GRANT ALL ON public.crm_audit_results, public.crm_audit_report_requests TO service_role;

DO $$
DECLARE
  tbl TEXT;
  is_admin CONSTANT TEXT := $p$(
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  )$p$;
  is_aal2 CONSTANT TEXT := $p$((auth.jwt() ->> 'aal') = 'aal2')$p$;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['crm_audit_results', 'crm_audit_report_requests']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Admins can read scorecards" ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY "Admins can read scorecards" ON public.%I
         FOR SELECT TO authenticated USING %s', tbl, is_admin);

    -- Same name and shape as 20261115000001.
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tbl || ' requires aal2', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I
         AS RESTRICTIVE FOR ALL TO authenticated USING %s WITH CHECK %s',
      tbl || ' requires aal2', tbl, is_aal2, is_aal2);
  END LOOP;
END
$$;

-- Retention: only the addresses. How long to keep crm_audit_results is
-- undecided, because deleting a row breaks a link somebody shared.
INSERT INTO public.maintenance_tasks (task_name, task_type, description, schedule_cron, enabled)
VALUES (
  'Scorecard Report Request Retention',
  'db_cleanup',
  'Delete the addresses scorecard reports went to after 90 days, as the privacy policy says.',
  '25 3 * * *',
  true
)
ON CONFLICT (task_name) DO NOTHING;

COMMIT;
