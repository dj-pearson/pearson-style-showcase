-- Rollback for 20261221000901_ask_dan_log.sql
-- Remove the ask-dan function first; it writes this table. This deletes every
-- question kept so far.

BEGIN;

DELETE FROM public.maintenance_tasks WHERE task_name = 'Ask Dan Question Retention';
DROP TABLE IF EXISTS public.ask_dan_log;

COMMIT;
