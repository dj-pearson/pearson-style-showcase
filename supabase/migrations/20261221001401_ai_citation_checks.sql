-- Monthly check of whether AI assistants cite danpearson.net (LEAP-013).
--
-- 1. ai_citation_runs: one pass over content/geo/queries.json. Only one run can
--    be open at a time.
-- 2. ai_citation_results: one row per question and assistant, holding the
--    question as asked, the provider, the model and the time. status is
--      queued, asking   not answered yet
--      cited            the answer cites this site; cited_url says where
--      not_cited        the assistant answered and did not
--      failed           no usable answer. Says nothing about being cited.
--      not_configured   no model or key for this assistant; nothing was asked
--      not_measurable   the assistant has no API; nothing was asked
--    A share is cited / (cited + not_cited). The other four are never in it.
-- 3. ai_citation_report(): the finished runs, for the admin.
-- 4. ai_model_configs may name the use case citation_check and the provider
--    perplexity.
-- 5. A pg_cron job that calls citation-check every ten minutes. The function
--    ignores it unless CITATION_CHECK_ENABLED is exactly 'true', so applying
--    this file asks nothing and spends nothing.
--
-- Only citation-check (service role) writes; an admin at aal2 can read. Apply
-- this BEFORE deploying citation-check. Safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ai_citation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'schedule')),
  started_by UUID,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

-- Two overlapping runs would pay for every question twice.
CREATE UNIQUE INDEX IF NOT EXISTS ai_citation_runs_one_open
  ON public.ai_citation_runs ((true)) WHERE finished_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ai_citation_runs_started
  ON public.ai_citation_runs (started_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_citation_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.ai_citation_runs (id) ON DELETE CASCADE,
  query_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  assistant TEXT NOT NULL
    CHECK (assistant IN ('chatgpt', 'claude', 'gemini', 'perplexity', 'google_ai_overviews')),
  provider TEXT,
  model TEXT,
  status TEXT NOT NULL CHECK (status IN (
    'queued', 'asking', 'cited', 'not_cited', 'failed', 'not_configured', 'not_measurable')),
  cited_url TEXT,
  named_unlinked TEXT[] NOT NULL DEFAULT '{}',
  searched BOOLEAN,
  citations TEXT[] NOT NULL DEFAULT '{}',
  answer TEXT,
  error TEXT,
  claimed_at TIMESTAMPTZ,
  checked_at TIMESTAMPTZ,
  CONSTRAINT ai_citation_results_once UNIQUE (run_id, query_id, assistant),
  CONSTRAINT ai_citation_results_url CHECK ((status = 'cited') = (cited_url IS NOT NULL)),
  -- A verdict needs an answer, and the model that gave it. Anything else needs
  -- a reason once it is settled.
  CONSTRAINT ai_citation_results_verdict CHECK (
    CASE
      WHEN status IN ('cited', 'not_cited')
        THEN answer IS NOT NULL AND provider IS NOT NULL AND model IS NOT NULL
          AND searched IS NOT NULL AND checked_at IS NOT NULL AND error IS NULL
      WHEN status IN ('queued', 'asking') THEN checked_at IS NULL
      ELSE answer IS NULL AND error IS NOT NULL AND checked_at IS NOT NULL
    END)
);

COMMENT ON COLUMN public.ai_citation_results.named_unlinked IS
  'For not_cited: which of ladder, audit and site the answer names without citing this site.';
COMMENT ON COLUMN public.ai_citation_results.searched IS
  'False when the model answered from memory, so it had nothing to cite.';
COMMENT ON COLUMN public.ai_citation_results.citations IS 'Every page the answer cites.';

-- No row means the scheduler has never arrived. Same shape and reason as
-- newsletter_scheduler.
CREATE TABLE IF NOT EXISTS public.ai_citation_scheduler (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  last_tick_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE public.ai_citation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_citation_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_citation_scheduler ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_citation_runs, public.ai_citation_results, public.ai_citation_scheduler
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_citation_runs, public.ai_citation_results TO authenticated;
GRANT ALL ON public.ai_citation_runs, public.ai_citation_results, public.ai_citation_scheduler
  TO service_role;

DROP POLICY IF EXISTS "Admins read citation runs" ON public.ai_citation_runs;
CREATE POLICY "Admins read citation runs" ON public.ai_citation_runs
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Admins read citation results" ON public.ai_citation_results;
CREATE POLICY "Admins read citation results" ON public.ai_citation_results
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Same restrictive aal2 rule as 20261115000001.
DROP POLICY IF EXISTS "ai_citation_runs requires aal2" ON public.ai_citation_runs;
CREATE POLICY "ai_citation_runs requires aal2" ON public.ai_citation_runs
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');
DROP POLICY IF EXISTS "ai_citation_results requires aal2" ON public.ai_citation_results;
CREATE POLICY "ai_citation_results requires aal2" ON public.ai_citation_results
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

-- One JSON value, because a table read stops at PostgREST's 1000 rows, which is
-- under a year of results. SECURITY INVOKER: the policies above decide who gets
-- rows. The answers themselves are left out; they are read one at a time.
CREATE OR REPLACE FUNCTION public.ai_citation_report(p_runs INTEGER DEFAULT 12)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH runs AS (
    SELECT r.id, r.trigger, r.started_at
    FROM public.ai_citation_runs r
    WHERE r.finished_at IS NOT NULL
    ORDER BY r.started_at DESC
    LIMIT LEAST(GREATEST(p_runs, 1), 36)
  )
  SELECT jsonb_build_object(
    'runs', COALESCE((SELECT jsonb_agg(to_jsonb(runs) ORDER BY runs.started_at DESC) FROM runs), '[]'),
    'results', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', x.id, 'run_id', x.run_id, 'query_id', x.query_id, 'prompt', x.prompt,
        'assistant', x.assistant, 'model', x.model, 'status', x.status,
        'cited_url', x.cited_url, 'named_unlinked', x.named_unlinked,
        'searched', x.searched, 'error', x.error, 'checked_at', x.checked_at))
      FROM public.ai_citation_results x
      JOIN runs ON runs.id = x.run_id), '[]'));
$$;

REVOKE ALL ON FUNCTION public.ai_citation_report(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_citation_report(INTEGER) TO authenticated, service_role;

-- Adds to whatever the constraint allows now rather than restating the list,
-- so that migrations landing in any order don't remove each other's token.
-- NOT VALID for the reason given in 20261221000101: an old row outside the
-- list must not stop this file.
DO $$
DECLARE
  definition TEXT;
  allowed TEXT[];
  wanted CONSTANT TEXT[] := ARRAY['citation_check'];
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

-- NOT VALID, and skipped once the value is in, so running this again can't undo
-- a later addition.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.ai_model_configs'::regclass
      AND conname = 'ai_model_configs_provider_check'
      AND pg_get_constraintdef(oid) LIKE '%perplexity%'
  ) THEN
    ALTER TABLE public.ai_model_configs
      DROP CONSTRAINT IF EXISTS ai_model_configs_provider_check;
    ALTER TABLE public.ai_model_configs
      ADD CONSTRAINT ai_model_configs_provider_check CHECK (
        provider IN ('gemini-free', 'gemini-paid', 'claude', 'openai', 'lovable', 'perplexity')
      ) NOT VALID;
  END IF;
END
$$;

-- Same shape and app.settings.* configuration as trigger_newsletter_tick().
CREATE OR REPLACE FUNCTION public.trigger_citation_check_tick()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url text := current_setting('app.settings.functions_url', true);
  v_key text := current_setting('app.settings.service_role_key', true);
BEGIN
  IF COALESCE(v_url, '') = '' OR COALESCE(v_key, '') = '' THEN
    RAISE NOTICE 'citation check tick: app.settings.functions_url / service_role_key not configured; skipping';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := v_url || '/citation-check',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body    := jsonb_build_object('action', 'tick')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_citation_check_tick() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  CREATE EXTENSION IF NOT EXISTS pg_net;
  BEGIN
    PERFORM cron.unschedule('citation-check-tick');
  EXCEPTION WHEN OTHERS THEN
    NULL; -- not scheduled yet
  END;
  PERFORM cron.schedule('citation-check-tick', '*/10 * * * *', 'SELECT public.trigger_citation_check_tick();');
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'citation check tick: pg_cron/pg_net unavailable (%). Point an external cron at POST /citation-check {"action":"tick"} with the service-role key.', SQLERRM;
END;
$$;

COMMIT;
