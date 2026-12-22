-- A daily cap on model calls that the public can start (LEAP-012, LEAP-019).
--
-- 1. ai_call_counts: one row per feature per UTC day, holding a number and
--    nothing else. It is also the only record that a pasted call existed.
-- 2. claim_ai_call(): takes one of the day's calls, or returns false when they
--    are gone. It is a single upsert, so two callers after the last one queue
--    on the row and the second sees the first one's count.
-- 3. ai_model_configs.use_case accepts 'call_extraction' and 'site_answers', so
--    a model can be chosen for demo-extract or ask-dan alone. Without such a
--    row they use the 'all' or 'general' ones.
--
-- Apply this BEFORE deploying demo-extract or ask-dan. Safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ai_call_counts (
  feature TEXT NOT NULL CHECK (feature ~ '^[a-z-]{1,40}$'),
  day DATE NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0 CHECK (calls >= 0),
  PRIMARY KEY (feature, day)
);

COMMENT ON TABLE public.ai_call_counts IS
  'Model calls started by visitors, per feature and UTC day. A count only: never add who or what.';

ALTER TABLE public.ai_call_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_call_counts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_call_counts TO authenticated;
GRANT ALL ON public.ai_call_counts TO service_role;

DROP POLICY IF EXISTS "Admins can read AI call counts" ON public.ai_call_counts;
CREATE POLICY "Admins can read AI call counts" ON public.ai_call_counts
  FOR SELECT TO authenticated
  USING (
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  );

-- Same name and shape as 20261115000001.
DROP POLICY IF EXISTS "ai_call_counts requires aal2" ON public.ai_call_counts;
CREATE POLICY "ai_call_counts requires aal2" ON public.ai_call_counts
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

CREATE OR REPLACE FUNCTION public.claim_ai_call(p_feature TEXT, p_daily_cap INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
BEGIN
  -- The upsert below would let the first call of a day past a cap of 0.
  IF (p_daily_cap > 0) IS NOT TRUE THEN
    RETURN false;
  END IF;

  INSERT INTO public.ai_call_counts AS c (feature, day, calls)
  VALUES (p_feature, (now() AT TIME ZONE 'utc')::date, 1)
  ON CONFLICT (feature, day) DO UPDATE
    SET calls = c.calls + 1
    WHERE c.calls < p_daily_cap;
  RETURN FOUND;
END
$fn$;

REVOKE ALL ON FUNCTION public.claim_ai_call(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ai_call(TEXT, INTEGER) TO service_role;

-- Adds to whatever the constraint allows now rather than restating the list,
-- so that migrations landing in any order don't remove each other's token.
-- NOT VALID for the reason given in 20261221000101: an old row outside the
-- list must not stop this file.
DO $$
DECLARE
  definition TEXT;
  allowed TEXT[];
  wanted CONSTANT TEXT[] := ARRAY['call_extraction', 'site_answers'];
BEGIN
  SELECT pg_get_constraintdef(oid) INTO definition
    FROM pg_constraint
   WHERE conrelid = 'public.ai_model_configs'::regclass
     AND conname = 'ai_model_configs_use_case_check';
  IF definition IS NULL THEN
    RAISE NOTICE 'ai_model_configs_use_case_check is not there, so every use case is allowed';
    RETURN;
  END IF;

  SELECT array_agg(m[1]) INTO allowed
    FROM regexp_matches(definition, '''([a-z_]+)''', 'g') AS m;
  IF wanted <@ allowed THEN
    RETURN;
  END IF;

  ALTER TABLE public.ai_model_configs DROP CONSTRAINT ai_model_configs_use_case_check;
  EXECUTE format(
    'ALTER TABLE public.ai_model_configs
       ADD CONSTRAINT ai_model_configs_use_case_check CHECK (
         use_case IS NULL
         OR string_to_array(replace(use_case, '' '', ''''), '','') <@ ARRAY[%s]
       ) NOT VALID',
    (SELECT string_agg(quote_literal(token), ', ' ORDER BY token)
       FROM (SELECT unnest(allowed) AS token UNION SELECT unnest(wanted)) AS t)
  );
END
$$;

COMMIT;
