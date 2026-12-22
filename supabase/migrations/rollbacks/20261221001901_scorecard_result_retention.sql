-- Rollback of 20261221001901_scorecard_result_retention.sql. Results already
-- deleted do not come back.

BEGIN;

DELETE FROM public.maintenance_tasks WHERE task_name = 'Scorecard Result Retention';

COMMIT;
