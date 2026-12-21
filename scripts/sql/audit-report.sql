-- The comparison half of audit-schema-drift.sql. The generator prepends the
-- manifest and the catalog query, as the CTEs `doc` and `found`, and adds the
-- settings the DO block at the top of that file made.
settings AS (
  SELECT nullif(current_setting('schema_audit.applied', true), '') AS applied,
         coalesce(nullif(current_setting('schema_audit.cron', true), ''), 'could not be read') AS cron
),
files AS (
  SELECT (o - 1)::int AS n, name,
         substring(name FROM '^\d+') AS version
    FROM doc, jsonb_array_elements_text(doc.m -> 'migrations') WITH ORDINALITY AS x(name, o)
),
latest AS (SELECT max(version) AS version FROM files),
pending AS (
  SELECT f.n, f.name FROM files f, settings s
   WHERE s.applied IS NOT NULL
     AND NOT f.version = ANY (string_to_array(s.applied, ','))
),
expected AS (
  SELECT o ->> 0 AS kind, o ->> 1 AS object, o ->> 2 AS parent,
         f.key AS attr, f.value ->> 0 AS value, (f.value ->> 1)::int AS source
    FROM doc,
         jsonb_array_elements(doc.m -> 'objects') AS o,
         jsonb_each(o -> 3) AS f
),
older_tables AS (
  SELECT t AS name FROM doc, jsonb_array_elements_text(doc.m -> 'olderTables') AS t
),
dropped AS (
  SELECT o ->> 0 AS kind, o ->> 1 AS object, (o ->> 2)::int AS source
    FROM doc, jsonb_array_elements(doc.m -> 'dropped') AS o
),
expected_objects AS (
  SELECT kind, object, max(parent) AS parent, max(source) AS source FROM expected GROUP BY kind, object
),
found_objects AS (
  SELECT kind, object, max(parent) AS parent FROM found GROUP BY kind, object
),
missing_tables AS (
  SELECT object FROM expected_objects e WHERE kind = 'table'
     AND NOT EXISTS (SELECT 1 FROM found_objects f WHERE f.kind = 'table' AND f.object = e.object)
),
extra_tables AS (
  SELECT object FROM found_objects f WHERE kind = 'table'
     AND NOT EXISTS (SELECT 1 FROM expected_objects e WHERE e.kind = 'table' AND e.object = f.object)
),

-- What a policy found in the database lets a visitor do, when it lets everyone in.
open_policies AS (
  SELECT object, 'As written it lets anyone, signed in or not, ' || max(value) FILTER (WHERE attr = 'covers')
                 || ' rows in this table.' AS warning
    FROM found WHERE kind = 'policy'
   GROUP BY object
  HAVING max(value) FILTER (WHERE attr = 'type') = 'grants access'
     AND max(value) FILTER (WHERE attr = 'roles') ~ '\y(everyone|anon)\y'
     AND (max(value) FILTER (WHERE attr = 'rule for existing rows') = 'true'
          OR max(value) FILTER (WHERE attr = 'rule for new values') = 'true')
),

-- Views an anonymous visitor may read that skip the policies on their tables.
-- Listed even when the migrations made them that way, so not a difference.
owner_views AS (
  SELECT DISTINCT v.object
    FROM found v
    JOIN found g ON g.kind = 'table privileges' AND g.object = v.object
                AND g.attr IN ('anon', 'PUBLIC') AND g.value ~ '\yselect\y'
   WHERE v.kind = 'view' AND v.attr = 'runs as' AND v.value = 'its owner'
),

findings AS (
  -- Missing
  SELECT CASE WHEN e.kind = 'policy' THEN 1 WHEN e.kind = 'index' THEN 3 ELSE 2 END AS rank,
         'MISSING' AS verdict, e.kind, e.object, e.source,
         CASE e.kind
           WHEN 'policy' THEN coalesce(
             (SELECT CASE WHEN x.value = 'restricts access'
                          THEN 'A rule that limits access is not there, so access is wider than intended.'
                          ELSE 'A rule that gives access is not there. People who need this table may be shut out, or an older rule is doing the job.' END
                FROM expected x WHERE x.kind = 'policy' AND x.object = e.object AND x.attr = 'type'), '')
           WHEN 'table' THEN 'The table does not exist. Everything that belongs to it is missing too and is not listed separately.'
           WHEN 'index' THEN 'Lookups may be slower; a unique index also stops duplicates.'
           ELSE 'It does not exist in this database.'
         END AS detail
    FROM expected_objects e
   WHERE e.kind NOT IN ('table privileges', 'function privileges')
     AND NOT EXISTS (SELECT 1 FROM found_objects f WHERE f.kind = e.kind AND f.object = e.object)
     -- parent is null for functions and enums, and NOT (null IN ...) would drop them.
     AND (e.kind = 'table' OR e.parent IS NULL OR e.parent NOT IN (SELECT object FROM missing_tables))

  UNION ALL
  -- Different
  SELECT CASE WHEN e.kind IN ('policy', 'storage bucket') OR e.attr IN ('row level security', 'runs as', 'settings') THEN 1
              WHEN e.kind = 'index' THEN 3 ELSE 2 END,
         'DIFFERENT', e.kind, e.object, max(e.source),
         string_agg(CASE WHEN e.attr = 'body' THEN 'The code of the function is not the version in the migration.'
                         ELSE e.attr || E'\n        should be: ' || e.value || E'\n        is:        ' || f.value END,
                    E'\n      ' ORDER BY e.attr)
         || coalesce((SELECT E'\n      ' || o.warning FROM open_policies o WHERE e.kind = 'policy' AND o.object = e.object), '')
         || CASE WHEN bool_or(e.attr = 'row level security' AND f.value = 'off')
                 THEN E'\n      With row level security off, policies are ignored and the public key reaches every row.' ELSE '' END
    FROM expected e
    JOIN found f USING (kind, object, attr)
   WHERE e.value IS DISTINCT FROM f.value
     AND e.kind NOT IN ('table privileges', 'function privileges')
   GROUP BY e.kind, e.object,
            CASE WHEN e.kind IN ('policy', 'storage bucket') OR e.attr IN ('row level security', 'runs as', 'settings') THEN 1
                 WHEN e.kind = 'index' THEN 3 ELSE 2 END

  UNION ALL
  -- Extra
  SELECT CASE WHEN f.kind IN ('policy', 'column privileges') THEN 1
              WHEN f.kind = 'table' AND EXISTS (SELECT 1 FROM found t WHERE t.kind = 'table' AND t.object = f.object AND t.value = 'off') THEN 1
              ELSE 3 END,
         'EXTRA', f.kind, f.object, d.source,
         CASE WHEN d.source IS NOT NULL THEN 'A migration removes this, but it is still here.'
              ELSE 'No migration creates this. It was made by hand, or by something outside the repo.' END
         || coalesce((SELECT E'\n      ' || o.warning FROM open_policies o WHERE f.kind = 'policy' AND o.object = f.object), '')
         || CASE WHEN f.kind = 'table' AND EXISTS (SELECT 1 FROM found t WHERE t.kind = 'table' AND t.object = f.object AND t.value = 'off')
                 THEN E'\n      Row level security is off, so the public key may reach every row.' ELSE '' END
    FROM found_objects f
    LEFT JOIN dropped d ON d.kind = f.kind AND d.object = f.object
   WHERE f.kind NOT IN ('table privileges', 'function privileges')
     AND NOT EXISTS (SELECT 1 FROM expected_objects e WHERE e.kind = f.kind AND e.object = f.object)
     AND (f.kind IN ('table', 'policy') OR f.parent IS NULL OR f.parent NOT IN (SELECT object FROM extra_tables))
     AND (f.kind NOT IN ('column', 'constraint', 'index') OR f.parent NOT IN (SELECT name FROM older_tables) OR d.source IS NOT NULL)

  UNION ALL
  -- Privileges, one finding for all objects that differ the same way: a server
  -- with other defaults would otherwise print the same line for every table.
  SELECT CASE WHEN e.attr = 'service_role' THEN 2 ELSE 1 END,
         'DIFFERENT', e.kind,
         CASE WHEN count(*) = 1 THEN max(e.object) ELSE count(*) || ' objects, listed below' END,
         e.source,
         'What ' || CASE e.attr WHEN 'anon' THEN 'visitors with the public key (anon)' WHEN 'PUBLIC' THEN 'every database role (PUBLIC)'
                                WHEN 'authenticated' THEN 'signed-in users (authenticated)' ELSE 'the edge functions (service_role)' END
         || E' may do\n        should be: ' || e.value || E'\n        is:        ' || f.value
         || CASE WHEN count(*) > 1 THEN E'\n        on:        ' || string_agg(e.object, ', ' ORDER BY e.object) ELSE '' END
    FROM expected e
    JOIN found f USING (kind, object, attr)
   WHERE e.kind IN ('table privileges', 'function privileges') AND e.value IS DISTINCT FROM f.value
   GROUP BY e.kind, e.attr, e.value, f.value, e.source
),
numbered AS (
  SELECT f.*, row_number() OVER (ORDER BY (p.n IS NOT NULL), rank, coalesce(files.name, '~'), kind, object, verdict, detail) AS no,
         files.name AS file, p.n IS NOT NULL AS is_pending
    FROM findings f
    LEFT JOIN files ON files.n = f.source
    LEFT JOIN pending p ON p.n = f.source
),
totals AS (
  SELECT count(*) AS n, count(*) FILTER (WHERE rank = 1) AS access,
         count(*) FILTER (WHERE rank = 2) AS broken, count(*) FILTER (WHERE rank = 3) AS minor,
         count(*) FILTER (WHERE is_pending) AS waiting
    FROM numbered
),
report(part, no, line) AS (
  SELECT 1, 0, 'SCHEMA AUDIT: this database compared with supabase/migrations'
  UNION ALL SELECT 1, 1, 'Checked ' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC against '
                         || (SELECT count(*) FROM files) || ' migrations, the last being ' || (SELECT max(name) FROM files) || '.'
  UNION ALL SELECT 1, 2, 'Nothing was changed. This script only reads.'
  UNION ALL SELECT 1, 3, ''
  UNION ALL
  SELECT 1, 4, CASE WHEN n = 0 THEN 'RESULT: no differences.'
                    ELSE 'RESULT: ' || n || ' difference' || CASE WHEN n = 1 THEN '' ELSE 's' END || '. '
                         || access || ' about who can reach data, ' || broken || ' that can break a feature, '
                         || minor || ' minor.' END
               || CASE WHEN waiting > 0 THEN ' ' || waiting || ' of them belong to migrations that have not been applied yet; applying those should clear them.' ELSE '' END
    FROM totals
  UNION ALL
  SELECT 1, 5, 'NOTE: the migration tracker could not be read, so differences from migrations still waiting to be applied are not marked.'
    FROM settings WHERE applied IS NULL
  UNION ALL
  SELECT 1, 6, 'WARNING: this database has newer migrations than this audit knows: ' || string_agg(v, ', ' ORDER BY v)
               || '. Their objects show up below as EXTRA or DIFFERENT. Regenerate the audit: node scripts/generate-schema-manifest.mjs'
    FROM settings, latest, unnest(string_to_array(applied, ',')) AS v
   WHERE v > latest.version HAVING count(*) > 0

  UNION ALL SELECT 2, 0, E'\nDIFFERENCES' FROM totals WHERE n > 0
  UNION ALL
  SELECT 2, no, E'\n  ' || no || '. ' || CASE rank WHEN 1 THEN '[ACCESS] ' WHEN 2 THEN '[CAN BREAK] ' ELSE '[MINOR] ' END
         || verdict || ' ' || kind || ' '
         -- "table.name" reads better as: "name" on table
         || CASE WHEN kind IN ('policy', 'trigger', 'index', 'constraint')
                 THEN '"' || regexp_replace(object, '^(storage\.)?[^.]+\.', '') || '" on ' || substring(object FROM '^(?:storage\.)?[^.]+')
                 ELSE object END
         || E'\n      ' || detail
         || CASE WHEN file IS NOT NULL THEN E'\n      Migration: ' || file || CASE WHEN is_pending THEN '  (not applied yet)' ELSE '' END ELSE '' END
    FROM numbered

  UNION ALL SELECT 3, 0, E'\nMIGRATIONS BEHIND THESE DIFFERENCES (most first)\n  A file with several was probably never run here, or a later hand edit undid it.'
    FROM totals WHERE n > 0
  UNION ALL
  SELECT 3, row_number() OVER (ORDER BY count(*) DESC, file), '  ' || lpad(count(*)::text, 4) || '  ' || file
    FROM numbered WHERE file IS NOT NULL GROUP BY file
  UNION ALL SELECT 3, 100000, E'\nWHAT TO DO\n  Do not re-run an old migration: a later one may have replaced what it writes. Save this\n  output and have a new migration written that puts back what is really missing.'
    FROM totals WHERE n > 0

  UNION ALL
  SELECT 4, 0, E'\nVIEWS THE PUBLIC KEY CAN READ PAST ROW LEVEL SECURITY\n'
               || E'  These run with their owner''s rights (no security_invoker), so the policies on the tables\n'
               || E'  under them do not apply. Check that everything each one shows is meant to be public.\n'
               || string_agg('  - ' || object, E'\n' ORDER BY object)
    FROM owner_views HAVING count(*) > 0

  UNION ALL SELECT 5, 0, E'\nNOT CHECKED'
  UNION ALL SELECT 5, 1, '  - Rows in tables. A migration that only seeds or edits rows leaves no trace here.'
  UNION ALL SELECT 5, 2, '  - Columns, keys and indexes of tables older than the migrations: '
                         || (SELECT string_agg(name, ', ' ORDER BY name) FROM older_tables) || '. Their access rules were checked.'
  UNION ALL SELECT 5, 3, '  - Scheduled job maintenance-scheduler (20260716000000): ' || cron || '.' FROM settings
  UNION ALL
  SELECT 5, 3 + o, '  - ' || (x ->> 'file') || ': ' || (x ->> 'summary')
    FROM doc, jsonb_array_elements(doc.m -> 'problems') WITH ORDINALITY AS p(x, o)
)
SELECT line AS report FROM report ORDER BY part, no;
