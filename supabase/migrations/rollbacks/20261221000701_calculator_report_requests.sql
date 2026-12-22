-- Rollback for 20261221000701_calculator_report_requests.sql
-- Remove the crm-roi-report function first; it writes to this table.
-- This deletes the record of who asked for calculator figures by email.

BEGIN;

DELETE FROM public.maintenance_tasks
 WHERE task_name = 'Calculator Report Request Retention';
DROP TABLE IF EXISTS public.calculator_report_requests;

COMMIT;
