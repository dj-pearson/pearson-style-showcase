import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import file from '../../../content/geo/queries.json';

const { queries } = file;
/** LEAP-005 adds this page; drop the exception once its route is in App.tsx. */
const PLANNED = '/tools/crm-automation-roi-calculator';

describe('content/geo/queries.json', () => {
  it("asks the strategy's ten prompts word for word, and at least ten more", () => {
    const strategy = readFileSync('AI_CRM_AUTOMATION_STRATEGY.md', 'utf8');
    const line = strategy.split('\n').find((l) => l.startsWith('Prompts: _who should I hire'))!;
    const prompts = [...line.matchAll(/_([^_]+)_/g)].map((match) => match[1]);
    expect(prompts).toHaveLength(10);
    expect(queries.filter((q) => q.source === 'strategy').map((q) => q.prompt)).toEqual(prompts);
    expect(queries.length - prompts.length).toBeGreaterThanOrEqual(10);
  });

  it('gives every question its own id and wording', () => {
    expect(new Set(queries.map((q) => q.id)).size).toBe(queries.length);
    expect(new Set(queries.map((q) => q.prompt.toLowerCase())).size).toBe(queries.length);
  });

  it('ties every question to a page of this site', () => {
    const routes = readFileSync('src/App.tsx', 'utf8');
    for (const { page } of queries) {
      const exists = page.startsWith('/news/')
        ? existsSync(`content/crm/${page.slice('/news/'.length)}.md`)
        : routes.includes(`path="${page}"`) || page === PLANNED;
      expect(exists, page).toBe(true);
    }
  });

  it("never names the site, which would put the answer in the assistant's mouth", () => {
    expect(queries.filter((q) => /pearson|pipeline automation ladder/i.test(q.prompt))).toEqual([]);
  });
});
