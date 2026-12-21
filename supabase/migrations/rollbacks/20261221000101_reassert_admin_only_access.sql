-- Rollback for the migration of the same name.
--
-- WARNING: this loosens access. It puts back the policies and the narrow
-- use_case check of 20251119162204, except that the policies are TO
-- authenticated. The case for rolling back is an admin locked out of the AI
-- model screen, and that takes a signed-in user, never an anonymous one.
--
-- Not undone, on purpose:
--   * open policies the migration dropped under other names (its NOTICE output
--     named them);
--   * the change to tasks_full_view. Nothing in the code reads that view, so
--     widening it again would serve no one.
--
-- The narrow check fails if a row uses one of the newer use_case values, and
-- then nothing changes. Clear those first:
--   UPDATE public.ai_model_configs SET use_case = 'general'
--   WHERE use_case NOT IN ('general', 'ticket_response', 'content_generation');

BEGIN;

ALTER TABLE public.ai_model_configs
  DROP CONSTRAINT IF EXISTS ai_model_configs_use_case_check;
ALTER TABLE public.ai_model_configs
  ADD CONSTRAINT ai_model_configs_use_case_check CHECK (
    use_case IN ('general', 'ticket_response', 'content_generation')
  );
COMMENT ON COLUMN public.ai_model_configs.use_case IS NULL;

DROP POLICY IF EXISTS "Admin users can view AI model configs" ON public.ai_model_configs;
CREATE POLICY "Admin users can view AI model configs"
  ON public.ai_model_configs FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admin users can manage AI model configs" ON public.ai_model_configs;
CREATE POLICY "Admin users can manage AI model configs"
  ON public.ai_model_configs FOR ALL TO authenticated
  USING (true);

COMMIT;
