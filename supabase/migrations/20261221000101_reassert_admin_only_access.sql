-- Assert admin-only access to ai_model_configs, and caller's-rights access to
-- the tasks_full_view view.
--
-- Intended state, whatever the database held before:
--
-- 1. ai_model_configs, as 20260811000003 defines it: admins read and write,
--    nobody else, and use_case is a list drawn from a fixed vocabulary.
--      * RLS is on.
--      * No other policy lets everyone in, whatever its name. Policies are ORed,
--        so one open policy would undo the admin-only pair.
--      * If a row carries a use_case outside the vocabulary, the check is added
--        as NOT VALID with a WARNING: it covers new writes, and one old row
--        cannot hold up the rest of this file.
--    Edge functions use the service role, which bypasses RLS. The only browser
--    reader is src/components/admin/AIModelConfigManager.tsx, behind the admin
--    login.
--
-- 2. tasks_full_view (20251202000001) follows the row level security of the
--    tables under it. A view runs with its owner's rights unless it says
--    security_invoker, and it is not covered by the policies on its tables.
--    Anonymous visitors have no use for it, so anon and PUBLIC lose their
--    privileges on it too. No code in src or supabase/functions queries it.
--
-- Safe to run again. Rollback: supabase/migrations/rollbacks/ (same file name).

BEGIN;

ALTER TABLE public.ai_model_configs ENABLE ROW LEVEL SECURITY;

DO $open_policies$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT policyname, cmd
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'ai_model_configs'
       AND permissive = 'PERMISSIVE'
       AND policyname NOT IN (
         'Admin users can view AI model configs', 'Admin users can manage AI model configs'
       )
       AND (btrim(qual, '() ') = 'true' OR btrim(with_check, '() ') = 'true')
       AND roles <> ARRAY['service_role']::name[]
  LOOP
    RAISE NOTICE 'ai_model_configs: dropping open policy "%" (%)', p.policyname, p.cmd;
    EXECUTE format('DROP POLICY %I ON public.ai_model_configs', p.policyname);
  END LOOP;
END
$open_policies$;

DROP POLICY IF EXISTS "Admin users can view AI model configs" ON public.ai_model_configs;
CREATE POLICY "Admin users can view AI model configs"
  ON public.ai_model_configs FOR SELECT
  USING (
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  );

DROP POLICY IF EXISTS "Admin users can manage AI model configs" ON public.ai_model_configs;
CREATE POLICY "Admin users can manage AI model configs"
  ON public.ai_model_configs FOR ALL
  USING (
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  )
  WITH CHECK (
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  );

ALTER TABLE public.ai_model_configs
  DROP CONSTRAINT IF EXISTS ai_model_configs_use_case_check;

-- The same vocabulary as 20260811000003; see that file for why it is a list.
ALTER TABLE public.ai_model_configs
  ADD CONSTRAINT ai_model_configs_use_case_check CHECK (
    use_case IS NULL
    OR string_to_array(replace(use_case, ' ', ''), ',') <@ ARRAY[
      'general',
      'all',
      'article_generation',
      'content_generation',
      'document_processing',
      'social_content',
      'ticket_response',
      'url_extraction'
    ]
  ) NOT VALID;

DO $validate$
BEGIN
  ALTER TABLE public.ai_model_configs VALIDATE CONSTRAINT ai_model_configs_use_case_check;
EXCEPTION WHEN check_violation THEN
  RAISE WARNING 'ai_model_configs: a row has a use_case outside the allowed list, so the check covers new writes only. Fix the row in the admin, then run this file again.';
END
$validate$;

COMMENT ON COLUMN public.ai_model_configs.use_case IS
'Comma-separated list of tasks this config serves. getAIConfigs prefers a specific match, then a config tagged all, then general. Adding a new task means adding its token to ai_model_configs_use_case_check.';

DO $tasks_view$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class
     WHERE relnamespace = 'public'::regnamespace AND relname = 'tasks_full_view' AND relkind = 'v'
  ) THEN
    RAISE NOTICE 'tasks_full_view: no such view, nothing to do';
    RETURN;
  END IF;

  REVOKE ALL ON public.tasks_full_view FROM PUBLIC, anon;

  -- security_invoker arrived in Postgres 15.
  IF current_setting('server_version_num')::int >= 150000 THEN
    EXECUTE 'ALTER VIEW public.tasks_full_view SET (security_invoker = true)';
  ELSE
    REVOKE ALL ON public.tasks_full_view FROM authenticated;
    RAISE WARNING 'tasks_full_view: this server predates security_invoker (Postgres 15), so signed-in users lose access to the view as well';
  END IF;
END
$tasks_view$;

COMMIT;
