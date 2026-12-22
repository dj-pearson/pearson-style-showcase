import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  AUDIT,
  MANIFEST,
  applyMigration,
  buildManifest,
  createScratch,
  migrationFiles,
  psql,
  renderAudit,
  renderManifest,
} from '../generate-schema-manifest.mjs';

type Fact = [value: string, migration: number | null];
type Entry = [kind: string, object: string, parent: string | null, facts: Record<string, Fact>];
interface Manifest {
  migrations: string[];
  problems: { file: string }[];
  objects: Entry[];
}

const lf = (s: string) => s.replace(/\r\n/g, '\n');
const manifestText = lf(readFileSync(MANIFEST, 'utf8'));
const manifest = JSON.parse(manifestText) as Manifest;

const sourceOf = (kind: string, object: string, fact: string) => {
  const entry = manifest.objects.find(([k, o]) => k === kind && o === object);
  const index = entry?.[3][fact]?.[1];
  return typeof index === 'number' ? manifest.migrations[index] : undefined;
};

describe('schema drift audit, committed files', () => {
  it('has an audit script built from the committed manifest', () => {
    expect(lf(readFileSync(AUDIT, 'utf8'))).toBe(renderAudit(manifestText));
  });

  it('only names migrations that exist', () => {
    // One way on purpose. A migration added since is allowed: the audit warns
    // when it meets a database newer than its manifest.
    const files = new Set(migrationFiles());
    expect(manifest.migrations.filter((f) => !files.has(f))).toEqual([]);
  });

  it('credits the migration that last defined an object', () => {
    expect(
      sourceOf(
        'policy',
        'ai_model_configs.Admin users can view AI model configs',
        'rule for existing rows'
      )
    ).toBe('20260811000003_ai_model_configs_use_case_and_rls.sql');
    expect(sourceOf('view', 'tasks_full_view', 'runs as')).toBe(
      '20261221000101_reassert_admin_only_access.sql'
    );
  });

  it('is one read-only transaction', () => {
    const sql = renderAudit(manifestText);
    expect(sql).toContain('BEGIN TRANSACTION READ ONLY;');
    expect(sql.trimEnd().endsWith('ROLLBACK;')).toBe(true);
    expect(sql.match(/^(BEGIN TRANSACTION|COMMIT|ROLLBACK)\b/gm)).toEqual([
      'BEGIN TRANSACTION',
      'ROLLBACK',
    ]);
  });
});

/**
 * Proves the audit against a real Postgres. Needs a throwaway local server:
 *
 *   SCRATCH_DATABASE_URL=postgresql://postgres:scratch@localhost:54399/postgres \
 *     npx vitest run scripts/__tests__/schema-drift-audit.test.ts
 */
const server = process.env.SCRATCH_DATABASE_URL ?? '';

describe.skipIf(!server)('schema drift audit, on a scratch Postgres', () => {
  const name = `schema_audit_test_${process.pid}`;
  let scratch: ReturnType<typeof createScratch>;

  const run = (url: string, args: string[], sql?: string) => {
    const result = psql(url, ['-v', 'ON_ERROR_STOP=1', ...args], sql);
    if (!result.ok) throw new Error(result.err);
    return result.out;
  };
  const audit = (url: string) => run(url, ['-f', AUDIT]);

  /** Audits a copy of the migrated database after `sql` has changed it. */
  const auditAfter = (sql: string) => {
    const copy = `${name}_copy`;
    const url = new URL(scratch.url);
    url.pathname = `/${copy}`;
    run(server, ['-c', `CREATE DATABASE ${copy} TEMPLATE ${name}`]);
    try {
      run(url.href, [], sql);
      return audit(url.href);
    } finally {
      run(server, ['-c', `DROP DATABASE ${copy} WITH (FORCE)`]);
    }
  };

  beforeAll(() => {
    scratch = createScratch(server, name);
    // Only what the manifest covers, so a newer migration does not fail this.
    for (const file of manifest.migrations) applyMigration(scratch.url, file);
  }, 120_000);

  afterAll(() => {
    scratch?.drop();
  });

  it('reports nothing on a fully migrated database', () => {
    const report = audit(scratch.url);
    expect(report).toContain('RESULT: no differences.');
    expect(report).not.toMatch(/^DIFFERENCES$/m);
  });

  it('lists every migration that did not fully apply', () => {
    expect(manifest.problems.length).toBeGreaterThan(0);
    const report = audit(scratch.url);
    for (const { file } of manifest.problems) expect(report).toContain(file);
  });

  it('reports a removed policy, function and column, each with its migration', () => {
    const report = auditAfter(`
      DROP POLICY "contacts requires aal2" ON public.contacts;
      DROP FUNCTION public.increment_article_view(text);
      ALTER TABLE public.projects DROP COLUMN github_link;`);
    expect(report).toContain('RESULT: 3 differences.');
    expect(report).toMatch(
      /\[ACCESS\] MISSING policy "contacts requires aal2" on contacts\n.*wider than intended.*\n.*20261115000001_/
    );
    expect(report).toMatch(
      /MISSING function increment_article_view\(text\)\n.*\n.*20260911000001_article_view_counter/
    );
    expect(report).toMatch(/MISSING column projects\.github_link\n.*\n.*20250716201805-/);
  });

  it('reports a changed policy, function and column', () => {
    const report = auditAfter(`
      ALTER POLICY "Admin users can view AI model configs" ON public.ai_model_configs USING (true);
      ALTER FUNCTION public.increment_article_view(text) SECURITY INVOKER;
      ALTER TABLE public.projects ALTER COLUMN title DROP NOT NULL;`);
    expect(report).toContain('RESULT: 3 differences.');
    expect(report).toContain(
      'As written it lets anyone, signed in or not, read rows in this table.'
    );
    expect(report).toContain('Migration: 20260811000003_ai_model_configs_use_case_and_rls.sql');
    expect(report).toMatch(/DIFFERENT function increment_article_view\(text\)\n\s+runs as/);
    expect(report).toMatch(/should be: text not null\n\s+is:\s+text\n/);
  });

  it('still reports functions when a whole table is missing and another is extra', () => {
    const report = auditAfter(`
      DROP TABLE public.amazon_price_alerts CASCADE;
      DROP FUNCTION public.increment_article_view(text);
      CREATE TABLE public.made_by_hand (id int);
      CREATE FUNCTION public.also_by_hand() RETURNS int LANGUAGE sql AS 'SELECT 1';`);
    expect(report).toContain('MISSING table amazon_price_alerts');
    expect(report).not.toContain('MISSING column amazon_price_alerts');
    expect(report).toContain('MISSING function increment_article_view(text)');
    expect(report).toMatch(/EXTRA table made_by_hand\n.*\n.*Row level security is off/);
    expect(report).not.toContain('made_by_hand.id');
    expect(report).toContain('EXTRA function also_by_hand()');
  });

  it('reports a view whose options or grants changed, and flags it for review', () => {
    const clean = audit(scratch.url);
    expect(clean).toContain('VIEWS THE PUBLIC KEY CAN READ PAST ROW LEVEL SECURITY');
    expect(clean).not.toContain('  - tasks_full_view');

    const report = auditAfter(`
      ALTER VIEW public.tasks_full_view RESET (security_invoker);
      GRANT SELECT ON public.tasks_full_view TO anon;
      CREATE VIEW public.new_view AS SELECT id FROM public.tasks;`);
    expect(report).toMatch(/\[ACCESS\] DIFFERENT view tasks_full_view\n\s+runs as/);
    expect(report).toMatch(/\[ACCESS\] DIFFERENT table privileges tasks_full_view\n.*\(anon\)/);
    expect(report).toContain('EXTRA view new_view');
    expect(report).toContain('  - tasks_full_view');
    expect(report).toContain('  - new_view');
  });

  it('says when an extra policy should have been removed by a migration', () => {
    const report = auditAfter(`
      CREATE POLICY "Articles can be updated" ON public.articles FOR UPDATE USING (true);`);
    expect(report).toContain('RESULT: 1 difference.');
    expect(report).toContain('A migration removes this, but it is still here.');
    expect(report).toContain('Migration: 20251007232740_');
  });

  it('groups a privilege that differs the same way on many tables', () => {
    const report = auditAfter('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM service_role;');
    const count = Number(report.match(/RESULT: (\d+) difference/)?.[1]);
    // Each table losing the same grants is one line, not one line per table.
    const tables = manifest.objects.filter(([kind]) => kind === 'table').length;
    expect(tables).toBeGreaterThan(50);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(tables / 4);
    expect(report).toContain('the edge functions (service_role)');
  });

  it('ignores line endings, comments and spacing in a function body', () => {
    const report = auditAfter(`
      DO $do$ BEGIN
        EXECUTE replace(
          pg_get_functiondef('public.increment_article_view(text)'::regprocedure),
          E'\\n', E' -- applied from Windows\\r\\n  ');
      END $do$;`);
    expect(report).toContain('RESULT: no differences.');
  });

  it('marks differences from migrations that are still waiting', () => {
    const versions = manifest.migrations
      .map((f) => f.match(/^\d+/)![0])
      .filter((v) => v !== '20261115000001');
    const report = auditAfter(`
      CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (version text);
      INSERT INTO supabase_migrations.schema_migrations
        VALUES ${versions.map((v) => `('${v}')`).join(',')}, ('29991231000000');
      DROP POLICY "contacts requires aal2" ON public.contacts;`);
    expect(report).toContain('20261115000001_require_aal2_for_admin_tables.sql  (not applied yet)');
    expect(report).toContain('newer migrations than this audit knows: 29991231000000');
  });

  it('cannot write, even if the script is changed to try', () => {
    const tampered = readFileSync(AUDIT, 'utf8').replace(
      /ROLLBACK;\s*$/,
      'DELETE FROM public.articles;\nROLLBACK;\n'
    );
    const result = psql(scratch.url, ['-v', 'ON_ERROR_STOP=1'], tampered);
    expect(result.ok).toBe(false);
    expect(result.err).toContain('read-only transaction');
  });

  // Skipped once a newer migration exists: the manifest is then allowed to lag.
  it.skipIf(migrationFiles().join() !== manifest.migrations.join())(
    'regenerates to the committed manifest',
    () => {
      const fresh = createScratch(server, `${name}_gen`);
      try {
        expect(renderManifest(buildManifest(fresh.url))).toBe(manifestText);
      } finally {
        fresh.drop();
      }
    },
    120_000
  );
});
