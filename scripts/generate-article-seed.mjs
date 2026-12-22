#!/usr/bin/env node
/**
 * Generates a Supabase seed migration from the markdown articles in content/.
 *
 * The markdown files are the editable source of truth - write and review them
 * there, then regenerate. Seeding is idempotent on `slug`, so re-running never
 * duplicates a row and never clobbers edits made afterwards in the admin.
 *
 *   node scripts/generate-article-seed.mjs > supabase/migrations/<ts>_seed_crm_pillars.sql
 *
 * Two more modes write the migration that adds any of the same articles a
 * database lacks, dated as published, and its rollback:
 *
 *   node scripts/generate-article-seed.mjs restore  > supabase/migrations/<ts>_restore_missing_crm_articles.sql
 *   node scripts/generate-article-seed.mjs rollback > supabase/migrations/rollbacks/<ts>_restore_missing_crm_articles.sql
 *
 * A second argument writes the articles as an earlier migration carried them,
 * which is how the tests compare the shipped files:
 *
 *   node scripts/generate-article-seed.mjs restore 20261221000102
 *
 * The frontmatter parser lives in scripts/lib/content.mjs, shared with the
 * prerenderer so the seeded rows and the prerendered HTML cannot drift.
 */

import { createHash } from 'node:crypto';
import { readArticles } from './lib/content.mjs';

const sqlString = (value) => `'${String(value).replace(/'/g, "''")}'`;
const sqlArray = (values) => `ARRAY[${values.map(sqlString).join(', ')}]::text[]`;

const COLUMNS = `  slug, title, excerpt, content, category, tags, author, read_time,
  featured, published, seo_title, seo_description, seo_keywords, target_keyword`;

const sqlValues = ({ meta, body }) => `    ${sqlString(meta.slug)},
    ${sqlString(meta.title)},
    ${sqlString(meta.excerpt)},
    ${sqlString(body)},
    ${sqlString(meta.category)},
    ${sqlArray(meta.tags)},
    ${sqlString(meta.author)},
    ${sqlString(meta.read_time)},
    ${meta.featured},
    ${meta.published},
    ${sqlString(meta.seo_title)},
    ${sqlString(meta.seo_description)},
    ${sqlArray(meta.seo_keywords)},
    ${sqlString(meta.target_keyword)}`;

const articles = readArticles(process.argv[3]);
const rows = articles.map((article) => `  (\n${sqlValues(article)}\n  )`);

const seed = () => `-- Seed the AI CRM automation articles.
--
-- Generated from content/crm/*.md by scripts/generate-article-seed.mjs. Edit the
-- markdown and regenerate rather than editing this file; the markdown is what a
-- human reviews. Idempotent on slug, so re-running will not duplicate rows or
-- overwrite edits made in the admin afterwards.
--
-- Every article carries category 'CRM' and CRM tags, so /topics/ai-crm-automation
-- picks them up with no further wiring, and the complete guide's slug is the
-- \`pillarContent\` target configured in src/pages/TopicHub.tsx.

INSERT INTO articles (
${COLUMNS}
)
SELECT * FROM (VALUES
${rows.join(',\n')}
) AS seed(
${COLUMNS}
)
WHERE NOT EXISTS (
  SELECT 1 FROM articles a WHERE a.slug = seed.slug
);
`;

// The site's own copy of each article is dated noon UTC on its frontmatter date
// (src/lib/static-articles.ts), and created_at is what Article.tsx, the feed and
// the sitemap show as the publication date. Leaving it to default to now()
// would redate every article to the day the migration ran.
const noonUtc = (day) => `'${day}T12:00:00Z'::timestamptz`;
const publishedAt = ({ meta }) => noonUtc(meta.published_at);
const updatedAt = ({ meta }) => noonUtc(meta.updated_at ?? meta.published_at);

const CATEGORY_NOTE = 'CRM automation and AI in the sales pipeline';

const restore = () => `-- Make sure every CRM article in content/crm has a row.
--
-- Generated from content/crm/*.md by \`node scripts/generate-article-seed.mjs restore\`.
-- Regenerate rather than editing.
--
-- For a database where the ${articles.length} articles of 20260811000002, 20260814000000 and
-- 20260814000003 are not in public.articles. Adds the current text of each, so
-- 20261116000300 has nothing left to do for them.
--
-- A row is only ever added. If the slug exists, whatever is in the table stays,
-- including edits made in the admin; a NOTICE counts them.
-- created_at carries each article's real publication date, so the site does not
-- redate them to the day this ran.
--
-- The admin's category picker lists article_categories, so CRM goes in there
-- too if it is missing.
--
-- Rollback: supabase/migrations/rollbacks/ (same file name).

BEGIN;

DO $crm_restore$
DECLARE
  added text[];
  total integer;
BEGIN
  WITH seed(
${COLUMNS},
  created_at, updated_at
  ) AS (VALUES
${articles.map((a) => `  (\n${sqlValues(a)},\n    ${publishedAt(a)},\n    ${updatedAt(a)}\n  )`).join(',\n')}
  ), inserted AS (
    INSERT INTO public.articles (
${COLUMNS},
  created_at, updated_at, view_count
    )
    SELECT seed.*, 0 FROM seed
     WHERE NOT EXISTS (SELECT 1 FROM public.articles a WHERE a.slug = seed.slug)
    RETURNING slug
  )
  SELECT coalesce(array_agg(slug ORDER BY slug), '{}'), (SELECT count(*) FROM seed)
    INTO added, total
    FROM inserted;

  RAISE NOTICE 'CRM articles added: % (%)', cardinality(added), array_to_string(added, ', ');
  RAISE NOTICE 'CRM articles already there and left alone: %', total - cardinality(added);
END
$crm_restore$;

INSERT INTO public.article_categories (name, slug, description)
SELECT 'CRM', 'crm', ${sqlString(CATEGORY_NOTE)}
 WHERE NOT EXISTS (
   SELECT 1 FROM public.article_categories WHERE lower(name) = 'crm' OR slug = 'crm'
 );

COMMIT;
`;

const rollback = () => `-- Rollback for the restore_missing_crm_articles migration of the same name.
--
-- Generated by \`node scripts/generate-article-seed.mjs rollback\`.
--
-- Deletes only rows that are still exactly what the migration wrote: same body,
-- same created_at and same updated_at. The admin stamps updated_at on every
-- save, so an article edited or unpublished since is kept.
--
-- The pages stay up either way: the site carries its own copy of these articles
-- and falls back to it when there is no row.

BEGIN;

DO $crm_restore$
DECLARE
  removed text[];
BEGIN
  WITH seed(slug, content_md5, created_at, updated_at) AS (VALUES
${articles
  .map(
    (a) =>
      `    (${sqlString(a.meta.slug)}, '${createHash('md5').update(a.body, 'utf8').digest('hex')}', ${publishedAt(a)}, ${updatedAt(a)})`
  )
  .join(',\n')}
  ), deleted AS (
    DELETE FROM public.articles a USING seed
     WHERE a.slug = seed.slug
       AND md5(a.content) = seed.content_md5
       AND a.created_at = seed.created_at
       AND a.updated_at = seed.updated_at
    RETURNING a.slug
  )
  SELECT coalesce(array_agg(slug ORDER BY slug), '{}') INTO removed FROM deleted;

  RAISE NOTICE 'CRM articles removed: % (%)', cardinality(removed), array_to_string(removed, ', ');
END
$crm_restore$;

DELETE FROM public.article_categories c
 WHERE c.name = 'CRM' AND c.slug = 'crm' AND c.description = ${sqlString(CATEGORY_NOTE)}
   AND NOT EXISTS (SELECT 1 FROM public.articles a WHERE a.category = c.name);

COMMIT;
`;

const modes = { seed, restore, rollback };
const mode = process.argv[2] ?? 'seed';
if (!Object.hasOwn(modes, mode)) {
  process.stderr.write(
    'usage: generate-article-seed.mjs [seed|restore|rollback] [as-of migration]\n'
  );
  process.exit(2);
}
process.stdout.write(modes[mode]());
