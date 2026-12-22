-- Questions put to Ask Dan and what was answered (LEAP-019).
--
-- The row holds a question with email addresses and phone numbers taken out, the
-- published paragraphs shown for it, and the day. Nothing in it says who asked,
-- and it must stay that way: no address, no browser, no time of day.
--
-- Read the 'not_covered' rows for articles worth writing:
--   SELECT question, asked_on FROM ask_dan_log WHERE outcome = 'not_covered';
--
-- Apply this, and 20261221000801, BEFORE deploying ask-dan. Safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ask_dan_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- 300 characters asked; "[email removed]" can be longer than an address.
  question TEXT NOT NULL CHECK (char_length(question) <= 1500),
  answer TEXT,
  slugs TEXT[] NOT NULL DEFAULT '{}',
  outcome TEXT NOT NULL CHECK (outcome IN ('covered', 'not_covered', 'rejected', 'failed')),
  asked_on DATE NOT NULL DEFAULT (now() AT TIME ZONE 'utc')::date,
  CHECK ((outcome = 'covered') = (answer IS NOT NULL AND cardinality(slugs) > 0))
);

COMMENT ON TABLE public.ask_dan_log IS
  'Questions asked on the site and the published text shown for them. Kept 180 days. Never add who asked.';
COMMENT ON COLUMN public.ask_dan_log.outcome IS
  'rejected: the model cited something it was not given. failed: no usable model answer.';

CREATE INDEX IF NOT EXISTS idx_ask_dan_log_asked_on ON public.ask_dan_log (asked_on DESC);

ALTER TABLE public.ask_dan_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ask_dan_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ask_dan_log TO authenticated;
GRANT ALL ON public.ask_dan_log TO service_role;

DROP POLICY IF EXISTS "Admins can read Ask Dan questions" ON public.ask_dan_log;
CREATE POLICY "Admins can read Ask Dan questions" ON public.ask_dan_log
  FOR SELECT TO authenticated
  USING (
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  );

-- Same name and shape as 20261115000001.
DROP POLICY IF EXISTS "ask_dan_log requires aal2" ON public.ask_dan_log;
CREATE POLICY "ask_dan_log requires aal2" ON public.ask_dan_log
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

INSERT INTO public.maintenance_tasks (task_name, task_type, description, schedule_cron, enabled)
VALUES (
  'Ask Dan Question Retention',
  'db_cleanup',
  'Delete questions put to Ask Dan after 180 days, as the privacy policy says.',
  '35 3 * * *',
  true
)
ON CONFLICT (task_name) DO NOTHING;

COMMIT;
