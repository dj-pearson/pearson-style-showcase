-- Rollback for 20261221000501_crm_audit_results.sql
-- Remove the crm-scorecard function first; it uses both tables.
--
-- This deletes every saved scorecard, so every shared result link stops
-- working, and the record of which reports were emailed. Result ids already
-- stored in audit_requests stay there and point at nothing.

BEGIN;

DELETE FROM public.maintenance_tasks
 WHERE task_name = 'Scorecard Report Request Retention';
DROP TABLE IF EXISTS public.crm_audit_report_requests;
DROP TABLE IF EXISTS public.crm_audit_results;

COMMIT;
