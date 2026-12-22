-- Rollback for 20261221000801_public_ai_daily_cap.sql
-- Remove demo-extract and ask-dan first: without claim_ai_call they refuse
-- every request that needs a model.
--
-- This deletes the daily counts. The two use cases stay allowed: they
-- do nothing on their own, and removing one would fail if a row uses it.

BEGIN;

DROP FUNCTION IF EXISTS public.claim_ai_call(TEXT, INTEGER);
DROP TABLE IF EXISTS public.ai_call_counts;

COMMIT;
