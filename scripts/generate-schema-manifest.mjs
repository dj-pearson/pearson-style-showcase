#!/usr/bin/env node
/**
 * Works out what the database should look like after every migration, and
 * writes the two files the drift audit is made of:
 *
 *   scripts/data/schema-manifest.json    the expected schema, for review
 *   scripts/sql/audit-schema-drift.sql   the audit, with that manifest inside
 *
 * Why: the migration runner trusts its tracker, and nothing recorded as applied
 * is ever run again. The audit checks the schema itself.
 *
 * Needs psql and a throwaway Postgres 15 or newer on this machine, for example:
 *
 *   docker run --rm -d --name schema-scratch -p 54399:5432 -e POSTGRES_PASSWORD=scratch postgres:16
 *   SCRATCH_DATABASE_URL=postgresql://postgres:scratch@localhost:54399/postgres \
 *     node scripts/generate-schema-manifest.mjs
 *
 * It works in a database of its own that it creates and drops. It refuses a
 * server that is not local or that looks like a real Supabase.
 *
 *   --sql-only   rebuild the audit from the committed manifest (no Postgres)
 *
 * Run it after adding a migration. Until then the audit says so itself when it
 * meets a database with newer migrations than it knows.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS_DIR = join('supabase', 'migrations');
export const MANIFEST = join('scripts', 'data', 'schema-manifest.json');
export const AUDIT = join('scripts', 'sql', 'audit-schema-drift.sql');
const BOOTSTRAP = join('scripts', 'sql', 'scratch-bootstrap.sql');
const CATALOG = join('scripts', 'sql', 'schema-catalog.sql');
const REPORT = join('scripts', 'sql', 'audit-report.sql');

const lf = (text) => text.replace(/\r\n/g, '\n');
const read = (path) => lf(readFileSync(path, 'utf8'));

export const migrationFiles = () =>
  readdirSync(MIGRATIONS_DIR)
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort();

// ---------------------------------------------------------------------------
// Scratch database
// ---------------------------------------------------------------------------

/** Runs psql. Returns { ok, out, err }; throws only when psql itself is missing. */
export function psql(url, args, input) {
  const result = spawnSync('psql', [url, '-X', '-q', '-A', '-t', ...args], {
    encoding: 'utf8',
    input,
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, PGCLIENTENCODING: 'UTF8' },
  });
  if (result.error) throw result.error;
  return { ok: result.status === 0, out: result.stdout, err: lf(result.stderr) };
}

function must(url, args, input) {
  const result = psql(url, ['-v', 'ON_ERROR_STOP=1', ...args], input);
  if (!result.ok) throw new Error(result.err.trim());
  return result.out;
}

/** Creates an empty database with the Supabase stand-ins. Returns its URL and a drop(). */
export function createScratch(serverUrl, name) {
  const { hostname } = new URL(serverUrl);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    throw new Error(`refusing to use ${hostname}: the scratch Postgres must be on this machine`);
  }
  const looksReal = must(serverUrl, [
    '-c',
    `SELECT count(*) FROM pg_roles WHERE rolname IN ('supabase_admin', 'authenticator')`,
  ]);
  if (looksReal.trim() !== '0') {
    throw new Error('refusing: this server has Supabase roles, so it is not a throwaway one');
  }

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const drop = () => must(serverUrl, ['-c', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`]);
  drop();
  must(serverUrl, ['-c', `CREATE DATABASE ${name}`]);
  must(url.href, ['-f', BOOTSTRAP]);
  return { url: url.href, drop };
}

const errorsIn = (stderr) =>
  [...stderr.matchAll(/^psql:[^\n]*?:(\d+): ERROR:\s+(.*)$/gm)].map((m) => ({
    line: Number(m[1]),
    error: m[2],
  }));

/**
 * Applies one migration the way the runner does, in one transaction. If that
 * fails, applies it again statement by statement, so the rest of the file still
 * counts, and returns what went wrong. Returns null for a clean apply.
 */
export function applyMigration(url, file) {
  const path = join(MIGRATIONS_DIR, file);
  const whole = psql(url, ['-1', '-v', 'ON_ERROR_STOP=1', '-f', path]);
  if (!whole.ok) {
    const failures = errorsIn(psql(url, ['-f', path]).err);
    return {
      file,
      summary: `does not apply to an empty database as one transaction (${failures.length} statements fail). What those statements write is not part of this audit.`,
      failures,
    };
  }
  // A migration can also catch its own error and carry on.
  const swallowed = [...whole.err.matchAll(/NOTICE:\s+(.*unavailable.*)$/gm)].map((m) => m[1]);
  if (swallowed.length) {
    return {
      file,
      summary: 'applied, but skipped the part that needs an extension the scratch database lacks.',
      failures: swallowed.map((error) => ({ error })),
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

function snapshot(url, catalogSql) {
  const out = must(
    url,
    ['-f', '-'],
    `SET search_path = '';\nSELECT coalesce(json_agg(json_build_array(kind, object, parent, attr, value)), '[]') FROM (\n${catalogSql}\n) AS facts;\n`
  );
  return new Map(JSON.parse(out).map((row) => [JSON.stringify([row[0], row[1], row[3]]), row]));
}

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function buildManifest(url) {
  const catalogSql = read(CATALOG);
  const files = migrationFiles();
  const problems = [];
  const sources = new Map(); // fact key -> index of the migration that last changed it
  const dropped = new Map(); // object key -> index of the migration that removed it

  let before = snapshot(url, catalogSql);
  const olderTables = [...before.values()].filter((r) => r[0] === 'table').map((r) => r[1]);

  files.forEach((file, index) => {
    const problem = applyMigration(url, file);
    if (problem) problems.push(problem);

    const after = snapshot(url, catalogSql);
    for (const [key, row] of after) {
      if (before.get(key)?.[4] !== row[4]) sources.set(key, index);
    }
    const objectsAfter = new Set([...after.values()].map((r) => JSON.stringify([r[0], r[1]])));
    for (const row of before.values()) {
      const object = JSON.stringify([row[0], row[1]]);
      if (!objectsAfter.has(object)) dropped.set(object, index);
    }
    // DROP POLICY IF EXISTS also names policies that predate the migrations, so
    // the scratch database never had them. Production may still.
    const sql = read(join(MIGRATIONS_DIR, file));
    for (const m of sql.matchAll(
      /DROP POLICY IF EXISTS\s+"([^"]+)"\s+ON\s+(?:public\.)?((?:storage\.)?\w+)/gi
    )) {
      dropped.set(JSON.stringify(['policy', `${m[2]}.${m[1]}`]), index);
    }
    before = after;
  });

  const older = new Set(olderTables);
  const objects = new Map();
  for (const [key, [kind, object, parent, attr, value]] of before) {
    const id = JSON.stringify([kind, object]);
    dropped.delete(id);
    let source = sources.get(key) ?? null;
    // Nothing in the repo says what these should be.
    if (source === null && older.has(parent) && ['column', 'constraint', 'index'].includes(kind)) {
      continue;
    }
    // Supabase's default grants come with the table or function; no migration
    // wrote them, so naming its CREATE as the cause would mislead.
    const owner = { 'table privileges': 'table', 'function privileges': 'function' }[kind];
    if (owner && source !== null) {
      const created = sources.get(
        JSON.stringify([owner, object, owner === 'table' ? 'row level security' : 'returns'])
      );
      const touchesGrants = /\b(GRANT|REVOKE)\b/i.test(read(join(MIGRATIONS_DIR, files[source])));
      if (created === source && !touchesGrants) source = null;
    }
    if (!objects.has(id)) objects.set(id, [kind, object, parent, {}]);
    objects.get(id)[3][attr] = [value, source];
  }

  return {
    about:
      'Generated by scripts/generate-schema-manifest.mjs. Do not edit. objects: [kind, name, table, {fact: [value, index into migrations, or null if no migration set it]}]. dropped: [kind, name, index of the migration that removes it].',
    migrations: files,
    olderTables: olderTables.sort(byCodePoint),
    problems,
    dropped: [...dropped]
      .map(([id, index]) => [...JSON.parse(id), index])
      .sort((a, b) => byCodePoint(JSON.stringify(a), JSON.stringify(b))),
    objects: [...objects.keys()].sort(byCodePoint).map((id) => {
      const [kind, object, parent, facts] = objects.get(id);
      const sorted = Object.keys(facts).sort(byCodePoint);
      return [kind, object, parent, Object.fromEntries(sorted.map((a) => [a, facts[a]]))];
    }),
  };
}

/** One object per line, ASCII only, so a changed policy is a one-line diff. */
export function renderManifest(manifest) {
  const ascii = (value) =>
    JSON.stringify(value).replace(
      /[\u007f-\uffff]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
    );
  const list = (items) => `[\n${items.map(ascii).join(',\n')}\n]`;
  const parts = Object.entries(manifest).map(
    ([key, value]) => `${JSON.stringify(key)}: ${Array.isArray(value) ? list(value) : ascii(value)}`
  );
  return `{\n${parts.join(',\n')}\n}\n`;
}

// ---------------------------------------------------------------------------
// Audit script
// ---------------------------------------------------------------------------

export function renderAudit(manifestText) {
  const tag = '$schema_manifest$';
  if (manifestText.includes(tag)) throw new Error('manifest contains the dollar-quote tag');
  const stripHeader = (sql) => sql.replace(/^(--[^\n]*\n)+/, '');

  return `-- Compares this database with what supabase/migrations should have built, and
-- prints a plain-English report. It changes nothing: it runs in a READ ONLY
-- transaction and ends with ROLLBACK.
--
-- Run it on the production server:
--
--   docker exec -i supabase-db-d484so0g4swk0k0c8s0ggg88 psql -U postgres -d postgres -X -q -A -t < scripts/sql/audit-schema-drift.sql
--
-- or with any connection string:
--
--   psql "$DATABASE_URL" -X -q -A -t -f scripts/sql/audit-schema-drift.sql
--
-- Each difference is tagged [ACCESS] (who can reach data), [CAN BREAK] (a
-- feature may fail) or [MINOR], and names the migration that defines it.
--
-- Generated by scripts/generate-schema-manifest.mjs. Do not edit: change
-- schema-catalog.sql or audit-report.sql beside this file and regenerate.

BEGIN TRANSACTION READ ONLY;
-- Every name prints with its schema, whatever the server's own setting is.
SET LOCAL search_path = '';

-- Two tables that may not exist, or that this login may not read. Looked up here so
-- that neither can stop the report.
DO $lookup$
DECLARE
  versions text := '';
  job text;
BEGIN
  BEGIN
    EXECUTE 'SELECT coalesce(string_agg(substring(version FROM ''^[0-9]+''), '','' ORDER BY version), '''') FROM supabase_migrations.schema_migrations'
      INTO versions;
  EXCEPTION WHEN OTHERS THEN versions := '';
  END;
  BEGIN
    EXECUTE 'SELECT max(CASE WHEN active THEN ''scheduled ('' || schedule || '')'' ELSE ''present but switched off'' END) FROM cron.job WHERE jobname = ''maintenance-scheduler'''
      INTO job;
    job := coalesce(job, 'NOT scheduled in this database');
  EXCEPTION WHEN OTHERS THEN job := 'could not be read (pg_cron is not installed, or no permission)';
  END;
  PERFORM pg_catalog.set_config('schema_audit.applied', versions, true);
  PERFORM pg_catalog.set_config('schema_audit.cron', job, true);
END
$lookup$;

WITH doc(m) AS (SELECT ${tag}${manifestText}${tag}::jsonb),
found AS MATERIALIZED (
${stripHeader(read(CATALOG)).trimEnd()}
),
${stripHeader(read(REPORT)).trimEnd()}

ROLLBACK;
`;
}

// ---------------------------------------------------------------------------

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--sql-only')) {
    writeFileSync(AUDIT, renderAudit(read(MANIFEST)));
    console.log(`wrote ${AUDIT}`);
    process.exit(0);
  }
  const serverUrl = process.env.SCRATCH_DATABASE_URL;
  if (!serverUrl) {
    console.error(
      'Set SCRATCH_DATABASE_URL to a throwaway local Postgres. See the top of this file.'
    );
    process.exit(2);
  }
  const scratch = createScratch(serverUrl, `schema_manifest_${process.pid}`);
  try {
    const manifest = buildManifest(scratch.url);
    const text = renderManifest(manifest);
    writeFileSync(MANIFEST, text);
    writeFileSync(AUDIT, renderAudit(text));
    console.log(
      `wrote ${MANIFEST} and ${AUDIT}: ${manifest.migrations.length} migrations, ${manifest.objects.length} objects`
    );
    if (manifest.problems.length) {
      console.log(`\n${manifest.problems.length} migrations did not apply cleanly:`);
      for (const { file, failures } of manifest.problems) {
        console.log(`  ${file}`);
        for (const f of failures) console.log(`    ${f.line ? `line ${f.line}: ` : ''}${f.error}`);
      }
    }
  } finally {
    scratch.drop();
  }
}
