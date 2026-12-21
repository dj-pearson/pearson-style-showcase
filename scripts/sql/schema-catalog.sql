-- One row per comparable fact about the schema: (kind, object, parent, attr, value).
--
-- The manifest generator runs this on the scratch database and pastes it,
-- unchanged, into audit-schema-drift.sql, so both sides are normalised by the
-- same code. Run it with search_path set to '' so every name prints qualified.
-- A single SELECT, no trailing semicolon, plain psql-free SQL.
WITH api_roles(role_oid, role_name) AS (
  SELECT 0::oid, 'PUBLIC'
  UNION ALL
  SELECT oid, rolname::text FROM pg_roles
   WHERE rolname IN ('anon', 'authenticated', 'service_role')
),
-- Objects an extension installed are the extension's business.
ext AS (
  SELECT classid, objid FROM pg_depend WHERE deptype = 'e'
),
rels AS (
  SELECT c.oid, c.relname::text AS name, c.relkind, c.relrowsecurity, c.relacl,
         c.relowner, c.reloptions
    FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace
     AND c.relkind IN ('r', 'p', 'v', 'm')
     AND NOT EXISTS (SELECT 1 FROM ext e WHERE e.classid = 'pg_class'::regclass AND e.objid = c.oid)
),
tables AS (SELECT * FROM rels WHERE relkind IN ('r', 'p')),
fns AS (
  SELECT p.*, p.proname || '(' || coalesce((
           SELECT string_agg(format_type(t, NULL), ', ' ORDER BY o)
             FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY AS a(t, o)), '') || ')' AS signature
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.prokind IN ('f', 'p')
     AND NOT EXISTS (SELECT 1 FROM ext e WHERE e.classid = 'pg_proc'::regclass AND e.objid = p.oid)
),
facts(kind, object, parent, attr, value) AS (
  SELECT 'table', t.name, t.name, 'row level security',
         CASE WHEN t.relrowsecurity THEN 'on' ELSE 'off' END
    FROM tables t

  UNION ALL
  SELECT 'column', t.name || '.' || a.attname, t.name, 'definition',
         format_type(a.atttypid, a.atttypmod)
         || CASE WHEN a.attnotnull THEN ' not null' ELSE '' END
         || CASE WHEN a.attidentity <> '' THEN ' identity' ELSE '' END
         || CASE WHEN a.attgenerated <> '' THEN ' generated as ' WHEN d.oid IS NOT NULL THEN ' default ' ELSE '' END
         || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
    FROM tables t
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid = t.oid AND d.adnum = a.attnum

  UNION ALL
  SELECT 'constraint', t.name || '.' || c.conname, t.name, 'definition', pg_get_constraintdef(c.oid)
    FROM tables t
    JOIN pg_constraint c ON c.conrelid = t.oid AND c.contype IN ('c', 'f', 'p', 'u', 'x')

  UNION ALL
  SELECT 'index', t.name || '.' || i.relname, t.name, 'definition', pg_get_indexdef(i.oid)
    FROM tables t
    JOIN pg_index x ON x.indrelid = t.oid
    JOIN pg_class i ON i.oid = x.indexrelid
   WHERE NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.oid AND c.contype IN ('p', 'u', 'x'))

  UNION ALL
  SELECT 'trigger', r.relname || '.' || g.tgname, r.relname::text, 'definition',
         pg_get_triggerdef(g.oid) || CASE WHEN g.tgenabled = 'D' THEN ' (disabled)' ELSE '' END
    FROM pg_trigger g
    JOIN pg_class r ON r.oid = g.tgrelid
    JOIN pg_proc p ON p.oid = g.tgfoid
   WHERE NOT g.tgisinternal
     AND (r.relnamespace = 'public'::regnamespace OR p.pronamespace = 'public'::regnamespace)

  -- Policies on public tables, and on storage.objects, which the migrations also write.
  UNION ALL
  SELECT 'policy', x.rel || '.' || p.polname, x.rel, f.attr, f.value
    FROM pg_policy p
    JOIN pg_class r ON r.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
    CROSS JOIN LATERAL (
      SELECT CASE WHEN n.nspname = 'public' THEN r.relname::text ELSE n.nspname || '.' || r.relname END
    ) AS x(rel)
    CROSS JOIN LATERAL (VALUES
      ('type', CASE WHEN p.polpermissive THEN 'grants access' ELSE 'restricts access' END),
      ('covers', CASE p.polcmd WHEN 'r' THEN 'read' WHEN 'a' THEN 'insert' WHEN 'w' THEN 'update'
                               WHEN 'd' THEN 'delete' ELSE 'read, insert, update, delete' END),
      ('roles', (SELECT string_agg(CASE WHEN o = 0 THEN 'everyone' ELSE pg_get_userbyid(o)::text END, ', '
                                   ORDER BY CASE WHEN o = 0 THEN 'everyone' ELSE pg_get_userbyid(o)::text END)
                   FROM unnest(p.polroles) AS o)),
      ('rule for existing rows', coalesce(pg_get_expr(p.polqual, p.polrelid), 'none')),
      ('rule for new values', coalesce(pg_get_expr(p.polwithcheck, p.polrelid), 'none'))
    ) AS f(attr, value)
   WHERE n.nspname = 'public' OR (n.nspname = 'storage' AND r.relname = 'objects')

  UNION ALL
  SELECT 'function', p.signature, NULL, f.attr, f.value
    FROM fns p
    JOIN pg_language l ON l.oid = p.prolang
    CROSS JOIN LATERAL (VALUES
      ('returns', pg_get_function_result(p.oid)),
      ('runs as', CASE WHEN p.prosecdef THEN 'its owner (security definer)' ELSE 'the caller' END),
      ('settings', coalesce((SELECT string_agg(translate(s, '"'' ', ''), '; ' ORDER BY s) FROM unnest(p.proconfig) AS s), 'none')),
      -- Comments, line endings and spacing are dropped first, so a file applied
      -- from Windows or reformatted compares equal.
      ('body', l.lanname || ' ' || md5(btrim(regexp_replace(
                 regexp_replace(p.prosrc, '--[^\n\r]*', '', 'g'), '\s+', ' ', 'g'))))
    ) AS f(attr, value)

  UNION ALL
  SELECT 'view', v.name, v.name, f.attr, f.value
    FROM rels v
    CROSS JOIN LATERAL (VALUES
      -- Postgres 16 stopped printing table prefixes that 15 prints, so drop them.
      ('definition', regexp_replace(pg_get_viewdef(v.oid), '\m[a-z_][a-z0-9_]*\.', '', 'g')),
      ('runs as', CASE WHEN EXISTS (SELECT 1 FROM unnest(v.reloptions) AS o
                                     WHERE o IN ('security_invoker=true', 'security_invoker=on', 'security_invoker=1'))
                       THEN 'the caller' ELSE 'its owner' END)
    ) AS f(attr, value)
   WHERE v.relkind IN ('v', 'm')

  UNION ALL
  SELECT 'enum', t.typname, NULL, 'values',
         (SELECT string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = t.oid)
    FROM pg_type t
   WHERE t.typnamespace = 'public'::regnamespace AND t.typtype = 'e'
     AND NOT EXISTS (SELECT 1 FROM ext e WHERE e.classid = 'pg_type'::regclass AND e.objid = t.oid)

  -- Table and function privileges, for the roles a web request can arrive as.
  UNION ALL
  SELECT 'table privileges', r.name, r.name, ro.role_name,
         coalesce((SELECT string_agg(DISTINCT lower(a.privilege_type), ', ' ORDER BY lower(a.privilege_type))
                     FROM aclexplode(coalesce(r.relacl, acldefault('r', r.relowner))) AS a
                    WHERE a.grantee = ro.role_oid
                      AND a.privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')), 'none')
    FROM rels r CROSS JOIN api_roles ro

  UNION ALL
  SELECT 'column privileges', r.name || '.' || c.attname, r.name, ro.role_name,
         string_agg(DISTINCT lower(a.privilege_type), ', ' ORDER BY lower(a.privilege_type))
    FROM rels r
    JOIN pg_attribute c ON c.attrelid = r.oid AND c.attacl IS NOT NULL AND NOT c.attisdropped
    CROSS JOIN LATERAL aclexplode(c.attacl) AS a
    JOIN api_roles ro ON ro.role_oid = a.grantee
   GROUP BY r.name, c.attname, ro.role_name

  UNION ALL
  SELECT 'function privileges', p.signature, NULL, ro.role_name,
         CASE WHEN EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS a
                            WHERE a.grantee = ro.role_oid AND a.privilege_type = 'EXECUTE')
              THEN 'may run it' ELSE 'none' END
    FROM fns p CROSS JOIN api_roles ro

  UNION ALL
  SELECT 'storage bucket', b.id, NULL, 'readable without signing in',
         CASE WHEN b.public THEN 'yes' ELSE 'no' END
    FROM storage.buckets b
)
SELECT kind, object::text AS object, parent::text AS parent, attr,
       btrim(regexp_replace(value, '\s+', ' ', 'g')) AS value
  FROM facts
