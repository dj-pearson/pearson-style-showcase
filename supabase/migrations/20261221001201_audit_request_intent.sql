-- Why somebody asked for an audit (LEAP-018).
--
-- /agent-supervision ends in /book-audit?intent=supervision, and
-- submit-audit-request stores that here. NULL is an ordinary audit request.
--
-- The function only writes the column when there is an intent, so ordinary
-- requests are stored with or without this migration. Apply it before turning
-- on AGENT_SUPERVISION_OFFERED in src/lib/crm-automation.ts.
--
-- audit_requests already grants SELECT on the table to signed-in admins, so
-- the new column needs no grant. Safe to re-run.

BEGIN;

ALTER TABLE public.audit_requests ADD COLUMN IF NOT EXISTS intent text;

ALTER TABLE public.audit_requests DROP CONSTRAINT IF EXISTS audit_requests_intent_known;
ALTER TABLE public.audit_requests
  ADD CONSTRAINT audit_requests_intent_known CHECK (intent IN ('supervision'));

COMMENT ON COLUMN public.audit_requests.intent IS
  'What the requester came for: supervision (from /agent-supervision). NULL is the audit itself.';

COMMIT;
