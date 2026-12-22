-- Delete scorecard results after 12 months (the owner's decision, 2026-12-22).
-- 20261221000501 left the period open. The maintenance runner does the deleting;
-- the period is SCORECARD_RESULT_RETENTION_MONTHS in
-- supabase/functions/_shared/retention.ts, which the privacy policy prints.
--
-- Deploy maintenance-runner before this task first runs, or that run is
-- recorded as failed with "Unknown task".
--
-- Safe to re-run.

BEGIN;

INSERT INTO public.maintenance_tasks (task_name, task_type, description, schedule_cron, enabled)
VALUES (
  'Scorecard Result Retention',
  'db_cleanup',
  'Delete scorecard results after 12 months, as the privacy policy says. Their share links stop working.',
  '45 3 * * *',
  true
)
ON CONFLICT (task_name) DO NOTHING;

COMMIT;
