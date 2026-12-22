-- Rollback of 20261221001502_ai_tools_crm_tools.sql.
--
-- Deletes the seeded tools nobody has reviewed. One the owner reviewed is theirs
-- now and stays.

BEGIN;

DELETE FROM public.ai_tools
WHERE reviewed_at IS NULL
  AND slug IN (
    'fathom', 'avoma', 'fireflies-ai', 'tldv', 'grain', 'weflow',
    'scratchpad', 'dedupely', 'insycle', 'momentum', 'apollo-io'
  );

COMMIT;
