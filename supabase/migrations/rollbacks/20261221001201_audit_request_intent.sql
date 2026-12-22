-- Rollback of 20261221001201_audit_request_intent.sql.
--
-- Turn off AGENT_SUPERVISION_OFFERED first: without the column a request that
-- carries an intent cannot be stored. Drops the intents recorded so far.

BEGIN;

ALTER TABLE public.audit_requests
  DROP CONSTRAINT IF EXISTS audit_requests_intent_known,
  DROP COLUMN IF EXISTS intent;

COMMIT;
