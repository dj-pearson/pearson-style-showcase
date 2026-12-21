-- Rollback for 20261221000601_funnel_events.sql
-- Remove the track-event function first; it inserts into this table.
--
-- This deletes every recorded funnel event. Leads are not touched.

BEGIN;

DELETE FROM public.maintenance_tasks WHERE task_name = 'Funnel Event Retention';
DROP FUNCTION IF EXISTS public.funnel_report(DATE, DATE);
DROP TABLE IF EXISTS public.funnel_events;

COMMIT;
