-- Tables and functions that only the admin uses need a signed-in user, and an
-- unpublished tool is for admins.
--
-- 1. Six tables lose their anonymous privileges. Nothing on the public site
--    reads them.
-- 2. ai_tools: visitors see Active rows. Admins see all of them.
-- 3. Eight functions the signed-in admin calls lose anonymous EXECUTE. Three
--    more are for the service role and the scheduler only.
--
-- has_role, has_permission and is_email_whitelisted stay callable: row policies
-- call them as the visitor. increment_article_view is meant for visitors.
--
-- A table or function that is not there is skipped. Safe to re-run.

BEGIN;

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY[
    'amazon_pipeline_settings',
    'analytics_settings',
    'permissions',
    'role_permissions',
    'vault_command_templates',
    'amazon_price_history'
  ] LOOP
    IF to_regclass('public.' || name) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', name);
    END IF;
  END LOOP;

  FOREACH name IN ARRAY ARRAY[
    'get_user_permissions(uuid)',
    'get_user_roles(uuid)',
    'verify_trust_token(text, uuid, text)',
    'update_device_last_used(uuid, text)',
    'rotate_trust_token(text, text, uuid, text)',
    'increment_media_usage(uuid)',
    'search_media(text, text, text, integer, integer)',
    'get_folder_tree()'
  ] LOOP
    IF to_regprocedure('public.' || name) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', name);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', name);
    END IF;
  END LOOP;

  FOREACH name IN ARRAY ARRAY[
    'claim_amazon_throttle(integer)',
    'check_alert_rules()',
    'cleanup_expired_trusted_devices()'
  ] LOOP
    IF to_regprocedure('public.' || name) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', name);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', name);
    END IF;
  END LOOP;
END
$$;

DROP POLICY IF EXISTS "Anyone can read AI tools" ON public.ai_tools;
DROP POLICY IF EXISTS "Anyone can read active AI tools" ON public.ai_tools;
CREATE POLICY "Anyone can read active AI tools"
  ON public.ai_tools FOR SELECT
  USING (status = 'Active');

DROP POLICY IF EXISTS "Admins can read all AI tools" ON public.ai_tools;
CREATE POLICY "Admins can read all AI tools"
  ON public.ai_tools FOR SELECT TO authenticated
  USING (
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  );

COMMIT;
