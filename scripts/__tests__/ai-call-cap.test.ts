import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MIGRATIONS_DIR,
  applyMigration,
  createScratch,
  migrationFiles,
  psql,
} from '../generate-schema-manifest.mjs';

/**
 * Proves the daily cap on public model calls against a real Postgres, where
 * simultaneous callers are really simultaneous. Needs a throwaway local server;
 * see schema-drift-audit.test.ts:
 *
 *   SCRATCH_DATABASE_URL=postgresql://postgres:scratch@localhost:54399/postgres \
 *     npx vitest run scripts/__tests__/ai-call-cap.test.ts
 */
const server = process.env.SCRATCH_DATABASE_URL ?? '';
const FILE = '20261221000801_public_ai_daily_cap.sql';

describe.skipIf(!server)('daily cap on public model calls, on a scratch Postgres', () => {
  let scratch: ReturnType<typeof createScratch>;

  const run = (sql: string) => {
    const result = psql(scratch.url, ['-v', 'ON_ERROR_STOP=1', '-At'], sql);
    if (!result.ok) throw new Error(result.err);
    return result.out.trim();
  };
  const claim = (feature: string, cap: number) => run(`SELECT claim_ai_call('${feature}', ${cap})`);
  const calls = (feature: string) =>
    run(`SELECT coalesce(sum(calls), 0) FROM ai_call_counts WHERE feature = '${feature}'`);

  /** One claim in its own connection, holding its transaction open for a while. */
  const slowClaim = (feature: string, cap: number) =>
    new Promise<string>((resolve, reject) => {
      const child = spawn('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', scratch.url]);
      let out = '';
      let err = '';
      child.stdout.on('data', (data) => (out += data));
      child.stderr.on('data', (data) => (err += data));
      child.on('close', (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(err))));
      child.stdin.end(
        `BEGIN;
         SELECT claim_ai_call('${feature}', ${cap});
         DO $$ BEGIN PERFORM pg_sleep(0.2); END $$;
         COMMIT;`
      );
    });

  beforeAll(() => {
    scratch = createScratch(server, `ai_call_cap_test_${process.pid}`);
    for (const file of migrationFiles()) if (file < FILE) applyMigration(scratch.url, file);
    const sql = readFileSync(join(MIGRATIONS_DIR, FILE), 'utf8');
    run(sql);
    run(sql);
  }, 120_000);

  afterAll(() => {
    scratch?.drop();
  });

  it('gives the last call to one of two simultaneous callers', async () => {
    expect(claim('last-one', 2)).toBe('t');
    const answers = await Promise.all([slowClaim('last-one', 2), slowClaim('last-one', 2)]);
    expect(answers.sort()).toEqual(['f', 't']);
    expect(calls('last-one')).toBe('2');
  });

  it('gives the first call of a day to one of many when the cap is one', async () => {
    const answers = await Promise.all(Array.from({ length: 6 }, () => slowClaim('first-one', 1)));
    expect(answers.sort()).toEqual(['f', 'f', 'f', 'f', 'f', 't']);
    expect(calls('first-one')).toBe('1');
  });

  it('refuses every call at a cap of zero, below it, or without one', () => {
    expect(claim('off', 0)).toBe('f');
    expect(claim('off', -5)).toBe('f');
    expect(run(`SELECT claim_ai_call('off', NULL)`)).toBe('f');
    expect(calls('off')).toBe('0');
  });

  it('counts each feature and each day apart', () => {
    expect(claim('one', 1)).toBe('t');
    expect(claim('one', 1)).toBe('f');
    expect(claim('two', 1)).toBe('t');
    run(`UPDATE ai_call_counts SET day = day - 1 WHERE feature = 'one'`);
    expect(claim('one', 1)).toBe('t');
  });

  it('is for the service role only', () => {
    const can = (role: string) =>
      run(`SELECT has_function_privilege('${role}', 'claim_ai_call(text, integer)', 'EXECUTE')`);
    expect(['anon', 'authenticated', 'service_role'].map(can)).toEqual(['f', 'f', 't']);
    expect(run(`SELECT has_table_privilege('anon', 'ai_call_counts', 'SELECT')`)).toBe('f');
  });

  it('adds the two use cases and keeps every one that was allowed', () => {
    const allowed = (useCase: string) =>
      psql(
        scratch.url,
        ['-v', 'ON_ERROR_STOP=1'],
        `BEGIN;
         INSERT INTO ai_model_configs (provider, model_name, api_key_secret_name, use_case)
         VALUES ('claude', 'test', 'TEST', '${useCase}');
         ROLLBACK;`
      ).ok;
    expect(allowed('call_extraction, site_answers')).toBe(true);
    expect(allowed('general,all,article_generation,content_generation')).toBe(true);
    expect(allowed('document_processing,social_content,ticket_response,url_extraction')).toBe(true);
    expect(allowed('made_up')).toBe(false);
  });

  it('rolls back, and applies again afterwards', () => {
    run(readFileSync(join(MIGRATIONS_DIR, 'rollbacks', FILE), 'utf8'));
    expect(run(`SELECT to_regclass('ai_call_counts') IS NULL`)).toBe('t');
    run(readFileSync(join(MIGRATIONS_DIR, FILE), 'utf8'));
    expect(claim('again', 1)).toBe('t');
  });
});
