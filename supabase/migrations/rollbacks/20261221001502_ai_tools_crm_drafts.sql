-- Rollback of 20261221001502_ai_tools_crm_drafts.sql.
--
-- Deletes the seeded tools that are still drafts. One that has been approved
-- is the owner's now and stays.

BEGIN;

DELETE FROM public.ai_tools
WHERE status = 'Draft'
  AND slug IN (
    'fathom', 'avoma', 'fireflies-ai', 'tldv', 'grain', 'weflow',
    'scratchpad', 'dedupely', 'insycle', 'momentum', 'apollo-io'
  );

COMMIT;
