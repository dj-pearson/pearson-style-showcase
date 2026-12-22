-- Cost-of-manual-capture calculator (LEAP-005): the "email me this" requests.
--
-- calculator_report_requests holds who asked for their figures by email, the
-- figures' inputs and the consent text they were shown. The calculator itself
-- stores nothing. The daily limits on report email are counted from this table.
--
-- No anon access: crm-roi-report writes with the service role, and an admin at
-- aal2 can read. Rows are deleted after 90 days by maintenance-runner.
--
-- Apply this BEFORE deploying crm-roi-report and maintenance-runner. Safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS public.calculator_report_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'calculator' CHECK (source = 'calculator'),
  seats INTEGER NOT NULL CHECK (seats BETWEEN 1 AND 1000),
  hours_per_week NUMERIC(3, 1) NOT NULL CHECK (hours_per_week BETWEEN 0.5 AND 60),
  hourly_cost INTEGER NOT NULL CHECK (hourly_cost BETWEEN 1 AND 1000),
  crm TEXT NOT NULL CHECK (crm ~ '^[a-z0-9-]{1,40}$'),
  consent_text TEXT NOT NULL CHECK (consent_text <> ''),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'unknown')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.calculator_report_requests IS
  'A request for one email with the calculator''s figures. Not newsletter consent: do not mail these addresses anything else. Kept 90 days.';
COMMENT ON COLUMN public.calculator_report_requests.consent_text IS
  'What the form said when the button was pressed. created_at is when.';
COMMENT ON COLUMN public.calculator_report_requests.status IS
  'failed: certainly not sent. unknown: the mail provider did not say. All but failed count towards the daily limits.';

CREATE INDEX IF NOT EXISTS idx_calculator_report_requests_created
  ON public.calculator_report_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calculator_report_requests_email
  ON public.calculator_report_requests (email, created_at DESC);

ALTER TABLE public.calculator_report_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.calculator_report_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.calculator_report_requests TO authenticated;
GRANT ALL ON public.calculator_report_requests TO service_role;

DROP POLICY IF EXISTS "Admins can read calculator requests" ON public.calculator_report_requests;
CREATE POLICY "Admins can read calculator requests" ON public.calculator_report_requests
  FOR SELECT TO authenticated USING (
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  );

-- Same name and shape as 20261115000001.
DROP POLICY IF EXISTS "calculator_report_requests requires aal2" ON public.calculator_report_requests;
CREATE POLICY "calculator_report_requests requires aal2" ON public.calculator_report_requests
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

INSERT INTO public.maintenance_tasks (task_name, task_type, description, schedule_cron, enabled)
VALUES (
  'Calculator Report Request Retention',
  'db_cleanup',
  'Delete the addresses and inputs of emailed calculator figures after 90 days, as the privacy policy says.',
  '35 3 * * *',
  true
)
ON CONFLICT (task_name) DO NOTHING;

COMMIT;
