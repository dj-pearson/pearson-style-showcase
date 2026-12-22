import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readArticles, readCollection, readPillars } from '../lib/content.mjs';
import { MAX_OVERLAP, overlap, readDeclarations } from '../lib/grid-checks.mjs';
import { renderIndexModule, renderModule } from '../generate-article-fallback.mjs';
import { renderCorpus } from '../generate-ask-dan-corpus.mjs';
import { firstYearCost, CRM_AI_PRICES } from '../../supabase/functions/_shared/crm-ai-prices';
import { CRM_FAQS } from '../../src/lib/crm-automation';

const DIR = 'content/crm/grid';
type Page = { meta: Record<string, string | boolean | string[]>; body: string };
const pages: Page[] = readCollection('grid');
const pillars: Page[] = readPillars();
const SAMPLE = 'zoho-assignment-rules-real-estate';
const CONCEPTS =
  'Routing accuracy, the workflow thicket and rung 1, Rules, all apply to Zoho in real estate.';

describe('the grid', () => {
  it('declares every page, and every declared page exists', () => {
    const declared = readDeclarations(DIR).map(({ slug }: { slug: string }) => slug);
    expect([...declared].sort()).toEqual(pages.map(({ meta }) => meta.slug));
    expect(pages.length).toBeGreaterThanOrEqual(12);
  });

  it('gives each cell one page', () => {
    const cells = readDeclarations(DIR).map(
      (cell: { crm: string; kind: string; vertical?: string; failureMode: string }) =>
        `${cell.crm} ${cell.kind} ${cell.vertical ?? cell.failureMode}`
    );
    expect(new Set(cells).size).toBe(cells.length);
  });

  it('has a limit well above any pair of real pages and well below a find-and-replace copy', () => {
    const all = [...pages, ...pillars];
    const real = all.flatMap((a) => all.filter((b) => b !== a).map((b) => overlap(a.body, b.body)));
    // Measured on 2026-12-22: 3.2% for the closest pair, 82% or more for a copy.
    expect(Math.max(...real)).toBeLessThan(MAX_OVERLAP / 2);
    for (const { body } of pages) {
      const copy = body
        .replace(/Zoho( CRM)?|HubSpot|Pipedrive|GoHighLevel|HighLevel|Salesforce/g, 'Acme')
        .replace(/commercial real estate|real estate|construction|home services/gi, 'insurance')
        .replace(/contractor|brokerage|agent|estimator|broker/gi, 'adviser');
      expect(overlap(copy, body)).toBeGreaterThan(MAX_OVERLAP * 8);
    }
  });
});

describe('the gate', () => {
  let root: string;
  let dir: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'grid-'));
    cpSync('content/crm', root, { recursive: true });
    dir = join(root, 'grid');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const file = (slug: string) => join(dir, `${slug}.md`);
  const edit = (slug: string, change: (text: string) => string) =>
    writeFileSync(file(slug), change(readFileSync(file(slug), 'utf8')));
  const read = () => readCollection('grid', { dir });
  const replaceBody = (body: string) =>
    edit(SAMPLE, (text) => {
      const [, frontmatter] = text.split(/^---$/m);
      return `---${frontmatter}---\n\n${body}\n\n## Sources\n\n${text.split('## Sources\n\n')[1]}`;
    });

  it('passes the genuine pages', () => {
    expect(read()).toHaveLength(pages.length);
  });

  it('fails a copy of another page with the company type and CRM swapped', () => {
    const source = readFileSync(file('pipedrive-required-fields-bad-data'), 'utf8');
    replaceBody(
      `${source.split(/^---$/m)[2].split('## Sources')[0].replaceAll('Pipedrive', 'Zoho')}\n${CONCEPTS}`
    );
    expect(read).toThrow(/9\d% of the text is also in/);
  });

  it('fails a page that takes a fifth of its text from another', () => {
    const words = (slug: string) => readFileSync(file(slug), 'utf8').split(/^---$/m)[2].split(' ');
    const lifted = words('pipedrive-required-fields-bad-data').slice(20, 260).join(' ');
    edit(SAMPLE, (text) => text.replace('\n## Sources', `\n${lifted}\n\n## Sources`));
    expect(read).toThrow(/of the text is also in/);
  });

  it('fails a page that only names its check, failure mode and rung', () => {
    const filler = 'The team met on a quiet morning and talked for a while over coffee. ';
    replaceBody(`${CONCEPTS}\n\n## More\n\n${filler.repeat(80)}`);
    expect(read).toThrow(/does not discuss it/);
  });

  it('fails a page that never names one of them', () => {
    edit(SAMPLE, (text) => text.replace(/workflow thicket/gi, 'mess'));
    expect(read).toThrow(/never names its failure mode "The workflow thicket"/);
  });

  it.each([
    ['an unknown check id', { checks: ['email-sinc'] }, /unknown check id "email-sinc"/],
    ['no check id', { checks: [] }, /at least one check id/],
    ['an unknown failure mode', { failureMode: 'Bad data' }, /unknown failure mode/],
    ['an unknown rung', { rung: 5 }, /unknown rung/],
    ['another slug', { slug: 'something-else' }, /not declared/],
  ])('fails a declaration with %s', (_, change, message) => {
    const cells = readDeclarations(dir).map((cell: { slug: string }) =>
      cell.slug === SAMPLE ? { ...cell, ...change } : cell
    );
    writeFileSync(`${dir}.json`, JSON.stringify(cells));
    expect(read).toThrow(message);
  });

  it.each([
    ['a source without the date it was read', (t: string) => t.replace(/, read 2026-12-22/, '')],
    [
      'a price without a source',
      (t: string) => t.replace('\n## Sources', '\nIt costs $40.\n\n## Sources'),
    ],
    ['a banned term', (t: string) => t.replace('\n## Sources', '\nWe leverage it.\n\n## Sources')],
    [
      'a pending term',
      (t: string) => t.replace('\n## Sources', '\nThe capture layer.\n\n## Sources'),
    ],
    [
      'published that is not true or false',
      (t: string) => t.replace(/^published: \w+/m, 'published: yes'),
    ],
    [
      'a link to a page that is not published',
      (t: string) =>
        t.replace('\n## Sources', '\n[x](/news/zoho-zia-scores-stale-data)\n\n## Sources'),
    ],
  ])('fails %s', (_, change) => {
    edit(SAMPLE, change);
    expect(read).toThrow(SAMPLE);
  });

  it('fails one of the main articles that links to a page that is not published', () => {
    const pillar = join(root, 'pipeline-automation-ladder.md');
    writeFileSync(pillar, `${readFileSync(pillar, 'utf8')}\n[x](/news/${SAMPLE})\n`);
    edit(SAMPLE, (text) => text.replace(/^published: \w+/m, 'published: false'));
    expect(() => readCollection('crm', { dir: root })).toThrow(/is not published/);
    edit(SAMPLE, (text) => text.replace(/^published: \w+/m, 'published: true'));
    expect(readCollection('crm', { dir: root })).toHaveLength(pillars.length);
  });
});

/** Every other output is built from these three or from readArticles().filter(published). */
describe('the published flag', () => {
  const outputs = (articles: Page[]) => [
    renderModule(articles),
    renderIndexModule(articles),
    renderCorpus(articles, CRM_FAQS),
  ];

  it('keeps a draft out of the article files, the index and the Ask Dan corpus', () => {
    const drafts = pages.filter(({ meta }) => !meta.published);
    for (const output of outputs(readArticles())) {
      for (const { meta } of drafts) expect(output).not.toContain(meta.slug);
    }
    const live = readArticles().filter(({ meta }: Page) => meta.published);
    expect(outputs(readArticles())).toEqual(outputs(live));
  });

  it.each(pages.map(({ meta }) => [meta.slug as string]))('publishes %s on its own', (slug) => {
    const flipped = readArticles().map((article: Page) =>
      article.meta.slug === slug
        ? { ...article, meta: { ...article.meta, published: true } }
        : article
    );
    for (const output of outputs(flipped)) {
      expect(output).toContain(slug);
      for (const { meta } of pages) {
        if (meta.slug !== slug && !meta.published) expect(output).not.toContain(meta.slug);
      }
    }
  });

  it('leaves pages the migrations carry to content/crm itself', () => {
    expect(pillars).toHaveLength(
      readdirSync('content/crm').filter((f) => f.endsWith('.md')).length
    );
  });
});

describe('the prices in the HubSpot and Agentforce comparison', () => {
  const text = readFileSync('content/crm/hubspot-breeze-vs-salesforce-agentforce.md', 'utf8');
  const tier = (id: string) => CRM_AI_PRICES.tiers.find((candidate) => candidate.id === id)!;
  const usd = (value: number) => `$${value.toLocaleString('en-US')}`;

  it('agree with crm-ai-prices.ts', () => {
    const hubspot = tier('hubspot-sales-professional');
    expect(text).toContain(`${usd(hubspot.price.usd)}/seat paid monthly`);
    expect(text).toContain(`${usd(hubspot.oneOff!.usd)} on Sales Hub Professional`);
    expect(text).toContain(`Paid monthly, it is ${usd(firstYearCost(hubspot, 20))}.`);
    const agentforce = tier('salesforce-agentforce-for-sales');
    expect(text).toContain(`from ${usd(agentforce.price.usd)}/user/month`);
    expect(text).toContain(`another ${usd(firstYearCost(agentforce, 20))} a year`);
  });
});
