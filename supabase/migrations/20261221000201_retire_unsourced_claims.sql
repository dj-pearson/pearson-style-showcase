-- Take unsourced claims, blank articles and dead affiliate tags off the live
-- site (US-123).
--
-- The 2026-08-11 claims audit (AI_CRM_AUTOMATION_STRATEGY.md section 11.4)
-- cleaned the code. These rows are the same claims in the database. Nothing is
-- deleted: rows go to status 'draft' (articles to published = false), and every
-- old value, new value and reason is kept in public.claims_cleanup_20261221.
--
-- Kept, because section 11.4 lists it as structural and checkable:
--   achievements "Drove over $600K in monthly sales across 29 locations",
--   the matching XSport Fitness highlights, and "Building 7 AI-powered SaaS
--   platforms". The FAQ "Do I need technical expertise to implement AI?"
--   stays too: it carries no figure.
--
-- To see what was taken down and why:
--   SELECT table_name, label, reason FROM public.claims_cleanup_20261221;
-- To put one row back once it has a source (there is no admin screen for these
-- four tables, so this is SQL):
--   UPDATE public.achievements SET status = 'published'
--    WHERE label = '90% customer retention rate';
-- To put one work-experience highlight back:
--   UPDATE public.work_experience
--      SET highlights = array_append(highlights, 'Maintained 90% customer retention rate')
--    WHERE company = 'USA TODAY NETWORK';
--
-- Safe to re-run. The ledger is what makes it so: a value is only changed when
-- its ledger row is newly inserted, so a second run changes nothing, and it
-- does not take down a row the owner has since restored. Matching is on the
-- exact current text, so a row that has been edited since 2026-12-21 is left
-- alone.
--
-- Fails, changing nothing, when there are placeholder links to fix but
-- amazon_pipeline_settings does not hold exactly one real tag.

BEGIN;

CREATE TABLE IF NOT EXISTS public.claims_cleanup_20261221 (
  table_name  TEXT NOT NULL,
  row_id      UUID NOT NULL,
  column_name TEXT NOT NULL,
  label       TEXT NOT NULL,
  old_value   JSONB NOT NULL,
  new_value   JSONB NOT NULL,
  reason      TEXT NOT NULL,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (table_name, row_id, column_name)
);

COMMENT ON TABLE public.claims_cleanup_20261221 IS
  'What migration 20261221000201 changed, with prior values and reasons. Its rollback reads this table.';

-- No policies on purpose: RLS with no policy, and no grants, leaves it to
-- service_role and the database owner.
ALTER TABLE public.claims_cleanup_20261221 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.claims_cleanup_20261221 FROM PUBLIC, anon, authenticated;

-- 1. Case studies ------------------------------------------------------------

WITH claims (title, needle, reason) AS (
  VALUES
    ('Generative NFT Collection', '10,000 unique NFTs generated',
     '"10,000 unique NFTs" is on the 11.4 retired list; "80%" faster generation has no source'),
    ('AI-Powered Business Automation', '60% reduction in manual tasks',
     '"60%" automated is on the 11.4 retired list; "95% accuracy", "$50k+ annual cost savings" and "3x faster" name no client, period or baseline'),
    ('Sales Team Performance Optimization', '40% revenue growth achieved',
     '"40%" growth, "25%" conversion, "90%" satisfaction and "30%" shorter cycle name no client, period or baseline')
), logged AS (
  INSERT INTO public.claims_cleanup_20261221
    (table_name, row_id, column_name, label, old_value, new_value, reason)
  SELECT 'case_studies', t.id, 'status', t.title, to_jsonb(t.status), to_jsonb('draft'::text), c.reason
  FROM public.case_studies t
  JOIN claims c ON t.title = c.title AND c.needle = ANY (t.results)
  WHERE t.status = 'published'
  ON CONFLICT DO NOTHING
  RETURNING row_id
)
UPDATE public.case_studies t SET status = 'draft', updated_at = now()
FROM logged WHERE t.id = logged.row_id;

-- 2. FAQs --------------------------------------------------------------------

WITH claims (question, needle, reason) AS (
  VALUES
    ('What makes AI automation different from traditional automation?',
     'Our clients typically see 40% higher efficiency',
     '"40% higher efficiency" for clients has no source'),
    ('How long does AI implementation typically take?',
     'Most clients start seeing ROI within the first 60 days',
     '"ROI within the first 60 days" for most clients has no source'),
    ('What''s the ROI timeline for AI solutions?',
     'Based on data from our 50+ client implementations',
     '"50+" clients is on the 11.4 retired list; "35-50%" cost reduction, "6.5 hours", "40%" accuracy and the $8,000 client example have no source'),
    ('How do you measure AI project success?',
     'a recent client had baseline metrics of 120 manual invoice processing hours/month',
     'The client example (120 to 40 hours a month, 8% to 0.5% errors, "67%", "94%") has no source')
), logged AS (
  INSERT INTO public.claims_cleanup_20261221
    (table_name, row_id, column_name, label, old_value, new_value, reason)
  SELECT 'faqs', t.id, 'status', t.question, to_jsonb(t.status), to_jsonb('draft'::text), c.reason
  FROM public.faqs t
  JOIN claims c ON t.question = c.question AND strpos(t.answer, c.needle) > 0
  WHERE t.status = 'published'
  ON CONFLICT DO NOTHING
  RETURNING row_id
)
UPDATE public.faqs t SET status = 'draft', updated_at = now()
FROM logged WHERE t.id = logged.row_id;

-- 3. Achievements ------------------------------------------------------------

WITH claims (label, company, reason) AS (
  VALUES
    ('Increased client retention by 30%', 'Pearson Media',
     'Client outcome with no client, period or baseline'),
    ('Boosted revenue by 25%', 'Pearson Media & Fitness World',
     'One figure across two unrelated businesses, no period or baseline'),
    ('Secured 15% growth in annual sales', 'Multiple Organizations',
     'Names no organization, year or baseline'),
    ('Exceeded sales quotas by 20% in 6 months', 'USA TODAY',
     '"Exceeding quota by 20%" is on the 11.4 retired list; restorable with a quota record'),
    ('90% customer retention rate', 'USA TODAY',
     'Employment record with no source on file; restorable with one'),
    ('Doubled membership base', 'Fitness World',
     'Employment record with no source on file; restorable with start and end counts'),
    ('Expanded team from 5 to 15 personal trainers', 'Bally Total Fitness',
     'Employment record with no source on file; restorable if Dan confirms the headcount')
), logged AS (
  INSERT INTO public.claims_cleanup_20261221
    (table_name, row_id, column_name, label, old_value, new_value, reason)
  SELECT 'achievements', t.id, 'status', t.label, to_jsonb(t.status), to_jsonb('draft'::text), c.reason
  FROM public.achievements t
  JOIN claims c ON t.label = c.label AND t.company = c.company
  WHERE t.status = 'published'
  ON CONFLICT DO NOTHING
  RETURNING row_id
)
UPDATE public.achievements t SET status = 'draft', updated_at = now()
FROM logged WHERE t.id = logged.row_id;

-- 4. Work-experience highlights ----------------------------------------------
-- The jobs stay published. Only the listed highlights come out, in place.

WITH claims (company, highlight, reason) AS (
  VALUES
    ('Pearson Media LLC', 'Developed 10,000+ unique NFTs with 100% trait uniqueness',
     '"10,000 unique NFTs" is on the 11.4 retired list'),
    ('Pearson Media LLC', 'Created AI automation reducing manual tasks by 60%',
     '"60%" automated is on the 11.4 retired list'),
    ('Infomax Office Systems', 'Managing team of 10 direct reports',
     'Headcount with no source on file; restorable if Dan confirms it'),
    ('USA TODAY NETWORK', 'Exceeded sales quotas by 20% within six months',
     '"Exceeding quota by 20%" is on the 11.4 retired list; restorable with a quota record'),
    ('USA TODAY NETWORK', 'Maintained 90% customer retention rate',
     'No source on file; restorable with one')
), hits AS (
  SELECT t.id, t.company, t.highlights,
         array_agg(c.highlight) AS retired,
         string_agg('"' || c.highlight || '": ' || c.reason, '; ' ORDER BY c.highlight) AS reason
  FROM public.work_experience t
  JOIN claims c ON t.company = c.company AND c.highlight = ANY (t.highlights)
  WHERE t.status = 'published'
  GROUP BY t.id, t.company, t.highlights
), logged AS (
  INSERT INTO public.claims_cleanup_20261221
    (table_name, row_id, column_name, label, old_value, new_value, reason)
  SELECT 'work_experience', h.id, 'highlights', h.company, to_jsonb(h.highlights),
         to_jsonb(ARRAY(
           SELECT u.item FROM unnest(h.highlights) WITH ORDINALITY AS u (item, pos)
           WHERE u.item <> ALL (h.retired) ORDER BY u.pos
         )),
         h.reason
  FROM hits h
  ON CONFLICT DO NOTHING
  RETURNING row_id, new_value
)
UPDATE public.work_experience t
SET highlights = ARRAY(
      SELECT e.item FROM jsonb_array_elements_text(logged.new_value) WITH ORDINALITY AS e (item, pos)
      ORDER BY e.pos
    ),
    updated_at = now()
FROM logged WHERE t.id = logged.row_id;

-- 5. Profile text ------------------------------------------------------------
-- NULL rather than new copy: the byline and /about then use the position in
-- src/hooks/useProfileSettings.ts, so it is written once. Text typed into
-- Profile Settings in the admin dashboard still overrides it.

WITH logged AS (
  INSERT INTO public.claims_cleanup_20261221
    (table_name, row_id, column_name, label, old_value, new_value, reason)
  SELECT 'profile_settings', t.id, v.column_name, v.old_text, to_jsonb(v.old_text), 'null'::jsonb,
         'Predates the AI CRM automation position'
  FROM public.profile_settings t
  CROSS JOIN LATERAL (
    VALUES
      ('hero_tagline', t.hero_tagline,
       U&'Sales Leader \2022 NFT Developer \2022 AI Enthusiast'),
      ('bio_headline', t.bio_headline,
       'Bridging the gap between sales and technology'),
      ('bio_subheadline', t.bio_subheadline,
       'With 15+ years closing deals and a passion for AI-powered automation, I build products that actually sell.')
  ) AS v (column_name, current_text, old_text)
  WHERE v.current_text = v.old_text
  ON CONFLICT DO NOTHING
  RETURNING row_id, column_name
), cols AS (
  SELECT row_id, array_agg(column_name) AS names FROM logged GROUP BY row_id
)
UPDATE public.profile_settings t
SET hero_tagline    = CASE WHEN 'hero_tagline'    = ANY (cols.names) THEN NULL ELSE t.hero_tagline END,
    bio_headline    = CASE WHEN 'bio_headline'    = ANY (cols.names) THEN NULL ELSE t.bio_headline END,
    bio_subheadline = CASE WHEN 'bio_subheadline' = ANY (cols.names) THEN NULL ELSE t.bio_subheadline END
FROM cols WHERE t.id = cols.row_id;

-- 6. Placeholder and blank articles ------------------------------------------

WITH logged AS (
  INSERT INTO public.claims_cleanup_20261221
    (table_name, row_id, column_name, label, old_value, new_value, reason)
  SELECT 'articles', t.id, 'published',
         CASE WHEN t.title = '' THEN '(blank title)' ELSE t.title END,
         to_jsonb(t.published), to_jsonb(false),
         CASE WHEN t.title = '' THEN 'Empty title, slug and body'
              ELSE 'Unfilled generator template' END
  FROM public.articles t
  WHERE t.published
    AND (
      (t.title = '[Will be based on your source topic]'
        AND t.slug = 'will-be-based-on-your-source-topic'
        AND t.content = '[Full original article in markdown]')
      OR (t.title = '' AND t.slug = '' AND t.content = '')
    )
  ON CONFLICT DO NOTHING
  RETURNING row_id
)
UPDATE public.articles t SET published = false
FROM logged WHERE t.id = logged.row_id;

-- 7. Placeholder Amazon tags -------------------------------------------------
-- These five are every non-real tag found in the 155 published articles on
-- 2026-12-21 (66 links, 9 articles). Only the tag value inside an amazon.*
-- URL is replaced.

DO $migration$
DECLARE
  link_pattern CONSTANT TEXT :=
    '(https?://(?:[a-z0-9-]+\.)*amazon\.[a-z.]+/[^\s"''<>)]*[?&;]tag=)'
    || '(?:YOUR_AFFILIATE_TAG|YOUR_AFFILIATE_ID|your_affiliate_id|yourtag|YOUR_AMAZON_ASSOCIATE_ID)'
    || '(?![A-Za-z0-9_-])';
  real_tags TEXT[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.articles WHERE content ~ link_pattern) THEN
    RETURN;
  END IF;

  -- 'your-tag-20' is the column default, not a tag anyone set.
  SELECT array_agg(DISTINCT btrim(amazon_tag)) INTO real_tags
  FROM public.amazon_pipeline_settings
  WHERE btrim(amazon_tag) ~ '^[A-Za-z0-9][A-Za-z0-9-]*-[0-9]{2}$'
    AND btrim(amazon_tag) <> 'your-tag-20';

  IF COALESCE(cardinality(real_tags), 0) <> 1 THEN
    RAISE EXCEPTION
      'amazon_pipeline_settings must hold exactly one real Associates tag, found %. Set it in the admin dashboard (Amazon Pipeline, Amazon Associate Tag) and run this migration again.',
      COALESCE(cardinality(real_tags), 0);
  END IF;

  WITH logged AS (
    INSERT INTO public.claims_cleanup_20261221
      (table_name, row_id, column_name, label, old_value, new_value, reason)
    SELECT 'articles', t.id, 'content', t.slug, to_jsonb(t.content),
           to_jsonb(regexp_replace(t.content, link_pattern, '\1' || real_tags[1], 'g')),
           'Amazon links carried a placeholder Associates tag'
    FROM public.articles t
    WHERE t.content ~ link_pattern
    ON CONFLICT DO NOTHING
    RETURNING row_id, new_value
  )
  UPDATE public.articles t SET content = logged.new_value #>> '{}'
  FROM logged WHERE t.id = logged.row_id;
END
$migration$;

COMMIT;
