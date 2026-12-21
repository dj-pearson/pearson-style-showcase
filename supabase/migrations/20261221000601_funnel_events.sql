-- First-party funnel events (LEAP-009).
--
-- 1. funnel_events: one row per step a consenting visitor took. The track-event
--    edge function writes it on the service role; there is no anon access. It
--    holds no address, user agent, name or email, and only the day, not the
--    time: a time would let a row be matched to the lead saved that second.
-- 2. funnel_report(): the counts for the admin Leads tab, worked out here so
--    the browser never downloads rows. It runs as the caller, so RLS applies,
--    and it raises for anyone who may not read the table. RLS alone would hand
--    them an empty result that looks like "no visitors".
-- 3. A daily maintenance task that deletes rows after 13 months.
--
-- Event names are declared in supabase/functions/_shared/funnel-events.ts and
-- checked there, not repeated in a constraint here.
--
-- The ADE Hub does not read any of this. Its activation reader uses PostHog
-- and its signup count uses auth.users, which on this site holds only admins.
--
-- Apply BEFORE deploying track-event and maintenance-runner. Safe to re-run.

BEGIN;

-- 1. Table -------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.funnel_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event TEXT NOT NULL CHECK (event ~ '^[a-z_]{1,40}$'),
  session_id UUID NOT NULL,
  properties JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(properties) = 'object' AND octet_length(properties::text) <= 1000),
  occurred_on DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'utc')::date)
);

COMMENT ON TABLE public.funnel_events IS
  'Funnel steps from visitors who accepted analytics. No personal data. Kept 13 months.';
COMMENT ON COLUMN public.funnel_events.session_id IS
  'Random, made in the browser, gone when the tab closes. Never store it on a lead.';

CREATE INDEX IF NOT EXISTS idx_funnel_events_day ON public.funnel_events (occurred_on, event);

ALTER TABLE public.funnel_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.funnel_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.funnel_events TO authenticated;
GRANT ALL ON public.funnel_events TO service_role;

DROP POLICY IF EXISTS "Admins can read funnel events" ON public.funnel_events;
CREATE POLICY "Admins can read funnel events" ON public.funnel_events
  FOR SELECT TO authenticated
  USING (
    auth.jwt() ->> 'role' = 'admin'
    OR public.is_email_whitelisted(auth.jwt() ->> 'email')
    OR public.has_role(auth.uid(), 'admin')
  );

-- Same name and shape as 20261115000001.
DROP POLICY IF EXISTS "funnel_events requires aal2" ON public.funnel_events;
CREATE POLICY "funnel_events requires aal2" ON public.funnel_events
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

-- 2. Report ------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.funnel_report(p_from DATE, p_to DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  range_start CONSTANT TIMESTAMPTZ := p_from::timestamp AT TIME ZONE 'utc';
  range_end CONSTANT TIMESTAMPTZ := (p_to + 1)::timestamp AT TIME ZONE 'utc';
BEGIN
  IF ((auth.jwt() ->> 'aal') = 'aal2' AND (
        auth.jwt() ->> 'role' = 'admin'
        OR public.is_email_whitelisted(auth.jwt() ->> 'email')
        OR public.has_role(auth.uid(), 'admin')
      )) IS NOT TRUE THEN
    RAISE EXCEPTION 'funnel_report needs an admin signed in with MFA'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (p_from <= p_to) IS NOT TRUE THEN
    RAISE EXCEPTION 'p_from must not be after p_to' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  RETURN (
    WITH in_range AS (
      SELECT event, session_id, properties
        FROM public.funnel_events
       WHERE occurred_on BETWEEN p_from AND p_to
    ),
    reached AS (
      SELECT DISTINCT event, session_id FROM in_range
    ),
    counts AS (
      SELECT f.event,
             min(f.occurred_on) AS first_recorded_on,
             count(*) FILTER (WHERE f.occurred_on BETWEEN p_from AND p_to) AS events,
             count(DISTINCT f.session_id)
               FILTER (WHERE f.occurred_on BETWEEN p_from AND p_to) AS sessions
        FROM public.funnel_events f
       GROUP BY f.event
    ),
    -- Sessions that reached both, for every pair: step conversion.
    overlap AS (
      SELECT a.event AS from_event, b.event AS to_event, count(*) AS sessions
        FROM reached a
        JOIN reached b ON b.session_id = a.session_id AND b.event <> a.event
       GROUP BY a.event, b.event
    ),
    articles AS (
      SELECT v.slug,
             count(*) AS sessions,
             count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM reached r
                WHERE r.session_id = v.session_id AND r.event = 'audit_cta_clicked'
             )) AS audit_clicks,
             count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM reached r
                WHERE r.session_id = v.session_id AND r.event = 'audit_requested'
             )) AS audit_requests
        FROM (
          SELECT DISTINCT properties ->> 'slug' AS slug, session_id
            FROM in_range
           WHERE event = 'article_viewed' AND properties ? 'slug'
        ) v
       GROUP BY v.slug
       ORDER BY audit_requests DESC, audit_clicks DESC, sessions DESC, v.slug
       LIMIT 20
    )
    SELECT jsonb_build_object(
      'events', (SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]') FROM counts c),
      'overlap', (SELECT coalesce(jsonb_agg(to_jsonb(o)), '[]') FROM overlap o),
      'articles', (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]') FROM articles a),
      -- From the lead tables, so with or without analytics consent.
      'leads', jsonb_build_object(
        'audit_requests', (
          SELECT count(*) FROM public.audit_requests
           WHERE submitted_at >= range_start AND submitted_at < range_end
        ),
        'booked', (
          SELECT count(DISTINCT (lead_table, lead_id)) FROM public.lead_stage_events
           WHERE to_stage = 'booked' AND changed_at >= range_start AND changed_at < range_end
        )
      )
    )
  );
END
$fn$;

REVOKE ALL ON FUNCTION public.funnel_report(DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.funnel_report(DATE, DATE) TO authenticated;

-- 3. Retention ---------------------------------------------------------------

INSERT INTO public.maintenance_tasks (task_name, task_type, description, schedule_cron, enabled)
VALUES (
  'Funnel Event Retention',
  'db_cleanup',
  'Delete funnel events older than 13 months, as the privacy policy says.',
  '20 3 * * *',
  true
)
ON CONFLICT (task_name) DO NOTHING;

COMMIT;
