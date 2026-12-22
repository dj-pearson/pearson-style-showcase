-- Rollback of 20261221002001_admin_data_needs_a_login.sql.
--
-- Restores the old ai_tools policy, so the admin and the site behave as before.
-- The anonymous privileges are not given back: nothing uses them. If something
-- turns out to need one, grant that one.

BEGIN;

DROP POLICY IF EXISTS "Admins can read all AI tools" ON public.ai_tools;
DROP POLICY IF EXISTS "Anyone can read active AI tools" ON public.ai_tools;
DROP POLICY IF EXISTS "Anyone can read AI tools" ON public.ai_tools;
CREATE POLICY "Anyone can read AI tools" ON public.ai_tools FOR SELECT USING (true);

COMMIT;
