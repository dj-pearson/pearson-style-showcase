import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const GENERATOR = 'scripts/generate-article-content-update.mjs';
const NAME = '20261116000300_update_crm_article_content.sql';
/** The updates after the first, oldest first, with the number each one follows. */
const CORRECTIONS = [
  { name: '20261221000702_correct_crm_cost_figures.sql', after: '20261221000102', previous: NAME },
  {
    name: '20261221001701_refresh_crm_vendor_prices.sql',
    after: '20261221000702',
    previous: '20261221000702_correct_crm_cost_figures.sql',
  },
];
const MIGRATION = join('supabase', 'migrations', NAME);
const ROLLBACK = join('supabase', 'migrations', 'rollbacks', NAME);
const SNAPSHOT = join('scripts', 'data', 'crm-seeded-articles.json');

const lf = (s: string) => s.replace(/\r\n/g, '\n');
const generate = (mode: string, number = '') =>
  execFileSync('node', [GENERATOR, mode, number], { encoding: 'utf8' });

const slugs = readdirSync('content/crm')
  .filter((name) => name.endsWith('.md'))
  .map((name) => {
    const slug = readFileSync(join('content/crm', name), 'utf8').match(
      /^slug:\s*['"]?([a-z0-9-]+)/m
    )?.[1];
    if (!slug) throw new Error(`${name}: no slug`);
    return slug;
  });

/**
 * The first update, which has shipped: compared with the articles as it carried
 * them, not as they are now. The newest update is checked below.
 */
describe('CRM article content update migration', () => {
  const migration = generate('migration', '20261116000300');
  const rollback = generate('rollback', '20261116000300');

  it('matches the committed migration', () => {
    expect(lf(migration)).toBe(lf(readFileSync(MIGRATION, 'utf8')));
  });

  it('matches the committed rollback', () => {
    expect(lf(rollback)).toBe(lf(readFileSync(ROLLBACK, 'utf8')));
  });

  it('runs after every CRM seed migration', () => {
    const seeds = readdirSync(join('supabase', 'migrations')).filter((n) =>
      /^\d+_seed_crm_/.test(n)
    );
    expect(seeds.length).toBeGreaterThan(0);
    for (const seed of seeds) expect(seed < NAME).toBe(true);
  });

  it('covers every article in content/crm, in both directions', () => {
    expect(slugs.length).toBeGreaterThan(0);
    for (const slug of slugs) {
      expect(migration).toContain(`'${slug}',`);
      expect(rollback).toContain(`'${slug}',`);
    }
    const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
    expect(Object.keys(snapshot.articles).sort()).toEqual([...slugs].sort());
  });

  it('only updates rows whose current values match a known version', () => {
    for (const sql of [migration, rollback]) {
      expect(sql).toContain('= ANY (r.from_fingerprints)');
      expect(sql).toContain('GET DIAGNOSTICS n = ROW_COUNT');
      expect(sql).toContain("RAISE NOTICE 'CRM articles skipped, edited since seeding: %'");
    }
  });

  it('keeps the SQL around the article bodies ASCII', () => {
    for (const sql of [migration, rollback]) {
      const outsideBodies = sql
        .split('$crm_md$')
        .filter((_, i) => i % 2 === 0)
        .join('');
      // eslint-disable-next-line no-control-regex
      expect(outsideBodies).toMatch(/^[\x00-\x7f]*$/);
    }
  });
});

/**
 * If the markdown changes again without a new migration, this fails: follow
 * "To correct an article again" in the generator, or revert the markdown.
 */
describe.each(CORRECTIONS)('CRM article correction $name', ({ name, after, previous }) => {
  const read = (...path: string[]) =>
    lf(readFileSync(join('supabase', 'migrations', ...path), 'utf8'));
  const migration = read(name);
  const rollback = read('rollbacks', name);
  /** slug and the fingerprint written, then those accepted. */
  const rows = (sql: string) =>
    [
      ...sql.matchAll(
        /\(\n {8}'([a-z0-9-]+)',\n[\s\S]*?\$crm_md\$,\n {8}'([0-9a-f:]+)',\n {8}ARRAY\[([^\]]+)\]/g
      ),
    ].map(([, slug, to, from]) => ({ slug, to, from: from.match(/[0-9a-f:]{40,}/g)! }));

  it('matches the generator, and so does its rollback', () => {
    const number = name.split('_')[0];
    expect(lf(generate('migration', number))).toBe(migration);
    expect(lf(generate('rollback', number))).toBe(rollback);
  });

  it('changes only articles that differ from what the last migration wrote', () => {
    const edited = readdirSync(`scripts/data/crm-articles-as-of/${after}`);
    expect(rows(migration).map(({ slug }) => `${slug}.md`)).toEqual(edited);
  });

  it('starts from what the last update of each article wrote, and the rollback returns to it', () => {
    const before = new Map(
      [NAME, previous].flatMap((file) => rows(read(file))).map(({ slug, to }) => [slug, to])
    );
    for (const { slug, to, from } of rows(migration)) {
      expect(from).toContain(before.get(slug));
      expect(from).not.toContain(to);
      expect(rows(rollback)).toContainEqual({ slug, to: before.get(slug), from: [to] });
    }
  });
});

it('the newest correction writes content/crm as it is now', () => {
  expect(lf(generate('migration'))).toBe(
    lf(readFileSync(join('supabase', 'migrations', CORRECTIONS.at(-1)!.name), 'utf8'))
  );
});
