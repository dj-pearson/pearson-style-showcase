import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as lib from '@/lib/crm-benchmark';
import { FAKE_EDITION, PUBLISHABLE_FAKE } from '@/test/fixtures/benchmark-edition';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import { benchmarkDocs } from '../lib/benchmark-docs.mjs';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import * as pages from '../lib/benchmark-page.mjs';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import { buildLlmsTxt, buildSitemap } from '../lib/index-files.mjs';

const site = 'https://danpearson.net';
const ctx = {
  site,
  person: { '@type': 'Person' },
  breadcrumb: (trail: unknown[]) => ({ '@type': 'BreadcrumbList', trail }),
  ctaHtml: (id: string) => `<aside>/book-audit?cta=${id}</aside>`,
};
const indexFiles = (list: unknown[]) => {
  const llms = buildLlmsTxt({
    site,
    author: 'Dan Pearson',
    positioning: 'p',
    thesis: 't',
    crmArticles: [],
    dbArticles: [],
    newsCategory: 'AI News',
    pages: list,
  });
  return { sitemap: buildSitemap(list, { site }).xml, llms };
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'benchmark-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true });
});
const save = (name: string, data: unknown) => writeFileSync(join(dir, name), JSON.stringify(data));

describe('loadBenchmark', () => {
  it('reads the real folder, where every file is ready and the kit is not an edition', async () => {
    const { editions } = await pages.loadBenchmark(pages.EDITIONS_DIR, lib);
    expect(JSON.stringify(editions)).not.toContain('Fake CRM');
  });

  it('has no editions in an empty or absent folder', async () => {
    expect((await pages.loadBenchmark(dir, lib)).editions).toEqual([]);
    expect((await pages.loadBenchmark(join(dir, 'none'), lib)).editions).toEqual([]);
  });

  it('puts the newest edition first', async () => {
    save('crm-capture-2027-01-15.json', PUBLISHABLE_FAKE);
    save('crm-capture-2027-02-15.json', { ...PUBLISHABLE_FAKE, edition: '2027-02-15' });
    const { editions } = await pages.loadBenchmark(dir, lib);
    expect(editions.map((edition: lib.Edition) => edition.edition)).toEqual([
      '2027-02-15',
      '2027-01-15',
    ]);
  });

  it('stops the build on the fixture, a draft, broken JSON or the wrong file name', async () => {
    const stops = (message: string) =>
      expect(pages.loadBenchmark(dir, lib)).rejects.toThrow(message);
    save('crm-capture-2027-01-15.json', FAKE_EDITION);
    await stops('test fixture');
    save('crm-capture-2027-01-15.json', { ...PUBLISHABLE_FAKE, tools: [] });
    await stops('at least 3 tools');
    writeFileSync(join(dir, 'crm-capture-2027-01-15.json'), '{');
    await stops('crm-capture-2027-01-15.json');
    save('crm-capture-2027-01-15.json', { ...PUBLISHABLE_FAKE, edition: '2027-01-20' });
    await stops('file name has to be');
  });
});

describe('with no edition', () => {
  const none = { lib, editions: [] };

  it('writes no page, no download and no link, so the URL is a 404', () => {
    expect(pages.benchmarkPage(none, ctx)).toEqual([]);
    expect(pages.benchmarkLink(none)).toBe('');
    pages.writeDownloads(none, join(dir, 'absent'));
    const files = indexFiles(pages.benchmarkPage(none, ctx));
    expect(files.sitemap).not.toContain('benchmarks');
    expect(files.llms).not.toMatch(/benchmark/i);
  });
});

describe('with an edition', () => {
  const benchmark = { lib, editions: [PUBLISHABLE_FAKE] };
  const [page] = pages.benchmarkPage(benchmark, ctx);

  it('shows scores, and "not tested" where there is none', () => {
    expect(page.content).toContain('<td>9 of 12 (2 wrong, 1 missing)</td>');
    expect(page.content).toContain('<td>0 of 5 (0 wrong, 5 missing)</td>');
    const routing = page.content.match(/<th scope="row">Routing accuracy<\/th>(.*)<\/tr>/)[1];
    expect(routing).toBe('<td>not tested</td>'.repeat(3));
  });

  it('states the method, links prices and terms, and ends in the CTA', () => {
    expect(page.content).toContain('No vendor paid for this test');
    expect(page.content).toContain('href="https://fake-c.example/pricing"');
    expect(page.content).toContain('Terms read on January 8, 2027.');
    expect(page.content.trimEnd()).toMatch(/cta=crm-capture-benchmark<\/aside>\s*<\/main>$/);
  });

  it('has Dataset JSON-LD by Dan, whose download exists', () => {
    expect(page.schemas[0]).toMatchObject({
      '@type': 'Dataset',
      creator: { '@id': `${site}/#dan-pearson` },
    });
    pages.writeDownloads(benchmark, dir);
    const path = page.schemas[0].distribution[0].contentUrl.slice(site.length);
    expect(JSON.parse(readFileSync(join(dir, path), 'utf8')).edition).toBe('2027-01-15');
  });

  it('is in the sitemap and llms.txt, and linked from the calculator', () => {
    const files = indexFiles([page]);
    expect(files.sitemap).toContain(`<loc>${site}/benchmarks/crm-capture</loc>`);
    expect(files.llms).toContain(`${site}/benchmarks/crm-capture`);
    expect(pages.benchmarkLink(benchmark)).toContain('href="/benchmarks/crm-capture"');
  });
});

describe('the files in docs/benchmarks', () => {
  it('match the kit (npm run benchmark -- docs)', async () => {
    const newest = Object.keys(lib.KITS).sort((a, b) => Number(b) - Number(a))[0];
    const docs = Object.entries(await benchmarkDocs(lib.KITS[newest]));
    expect(docs).toHaveLength(2);
    for (const [path, text] of docs) expect(readFileSync(path, 'utf8'), path).toBe(text);
  });

  it('include a template the validator accepts and will not publish', () => {
    const template = JSON.parse(
      readFileSync('docs/benchmarks/crm-capture-results-template.json', 'utf8')
    );
    const { errors, todo } = lib.checkEdition(template);
    expect(errors).toEqual([]);
    expect(todo.length).toBeGreaterThan(0);
  });
});
