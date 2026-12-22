import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  applyMigration,
  createScratch,
  migrationFiles,
  psql,
} from '../generate-schema-manifest.mjs';

/**
 * Every provider and use case the admin form offers must be one the database
 * accepts once all migrations are in. Several migrations widen the same two
 * constraints, so this is what catches one of them undoing another.
 *
 * Needs a throwaway local server; see schema-drift-audit.test.ts.
 */
const server = process.env.SCRATCH_DATABASE_URL ?? '';
const form = readFileSync('src/components/admin/AIModelConfigManager.tsx', 'utf8');
const unique = (values: string[]) => [...new Set(values)];
const providers = unique(
  [...form.matchAll(/<SelectItem value="([^"]+)"/g)].map((match) => match[1])
).filter((value) => value !== 'lightweight' && value !== 'normal');
const useCases = unique(
  [...form.matchAll(/\[([^\]]*)\]\.map\(\(useCase\)/g)].flatMap((match) =>
    [...match[1].matchAll(/'([^']+)'/g)].map((token) => token[1])
  )
);

it('finds the options in the form', () => {
  expect(providers).toContain('perplexity');
  expect(useCases).toEqual(
    expect.arrayContaining(['general', 'call_extraction', 'citation_check'])
  );
});

describe.skipIf(!server)('AI model options on a scratch Postgres', () => {
  let scratch: ReturnType<typeof createScratch>;
  const insert = (provider: string, useCase: string) =>
    psql(
      scratch.url,
      ['-v', 'ON_ERROR_STOP=1', '-At'],
      `INSERT INTO ai_model_configs (provider, model_name, api_key_secret_name, use_case)
       VALUES ('${provider}', 'test-${provider}-${useCase}', 'TEST_KEY', '${useCase}')`
    );

  beforeAll(() => {
    scratch = createScratch(server, `ai_model_options_test_${process.pid}`);
    for (const file of migrationFiles()) applyMigration(scratch.url, file);
  }, 120_000);
  afterAll(() => {
    scratch?.drop();
  });

  it('refuses a value the form does not offer', () => {
    expect(insert('not-a-provider', 'general').ok).toBe(false);
    expect(insert('claude', 'not_a_use_case').ok).toBe(false);
  });
  it.each(providers)('accepts provider %s', (provider) => {
    expect(insert(provider, 'general')).toMatchObject({ ok: true });
  });
  it.each(useCases)('accepts use case %s', (useCase) => {
    expect(insert('claude', useCase)).toMatchObject({ ok: true });
  });
});
