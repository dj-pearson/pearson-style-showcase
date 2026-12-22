import { describe, expect, it, vi } from 'vitest';
import * as aiTools from '@/lib/ai-tools';
import { SCORECARD_PATH } from '@/lib/crm-paths';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import { fetchTools, toolPages } from '../lib/tool-pages.mjs';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import { buildLlmsTxt, buildSitemap } from '../lib/index-files.mjs';

const site = 'https://danpearson.net';
const ctx = {
  site,
  person: { '@type': 'Person' },
  breadcrumb: (trail: unknown[]) => ({ '@type': 'BreadcrumbList', trail }),
  lib: { ...aiTools, SCORECARD_PATH },
  dataUpdatedAt: 5,
};
const row = (slug: string, extra: object = {}) => ({
  id: slug,
  slug,
  title: `Tool <${slug}>`,
  description: `What ${slug} does`,
  category: 'Meeting notes',
  link: `https://${slug}.example`,
  crm_relevance: 'core',
  integrates_with: ['hubspot'],
  capture_checks: [],
  ...extra,
});
const build = (rows: object[] | null) =>
  toolPages(rows && rows.map((r) => aiTools.publicTool(r as aiTools.AIToolRow)), ctx) as {
    path: string;
    noIndex: boolean;
    title: string;
    content: string;
    schemas: Record<string, unknown>[];
    prerenderData?: { key: string };
  }[];
const crawlerFiles = (pages: unknown[]) => ({
  sitemap: buildSitemap(pages, { site }).xml as string,
  llms: buildLlmsTxt({
    site,
    author: 'Dan Pearson',
    positioning: 'P',
    thesis: 'T',
    crmArticles: [],
    dbArticles: [],
    newsCategory: 'AI News',
    pages,
  }) as string,
});

describe('fetchTools', () => {
  it('reads live tools only, throws on a failed read, and is null without credentials', async () => {
    const ok = vi.fn(async (_url: string) => ({ ok: true, json: async () => [row('a')] }));
    const options = { publicTool: aiTools.publicTool, url: 'https://db.test/', key: 'k' };
    expect(await fetchTools({ ...options, fetchImpl: ok })).toHaveLength(1);
    expect(ok.mock.calls[0][0]).toContain('status=eq.Active');
    await expect(
      fetchTools({ ...options, fetchImpl: async () => ({ ok: false, status: 500 }) })
    ).rejects.toThrow('AI tools fetch failed: HTTP 500');
    expect(await fetchTools({ ...options, url: '', key: '' })).toBeNull();
  });
});

describe('the directory', () => {
  const pages = build([
    row('core', {
      reviewed_at: '2026-12-01',
      review_note: 'Read the docs',
      capture_checks: ['call-logging'],
    }),
    row('fresh', { crm_relevance: 'adjacent' }),
    row('painter', { crm_relevance: 'none' }),
    row('old', { crm_relevance: null }),
  ]);
  const page = (path: string) => pages.find((entry) => entry.path === path)!;

  it('lists the CRM tools in the HTML and the ItemList', () => {
    const { content, schemas } = page('/ai-tools');
    expect(content).toContain('Tool &lt;core&gt;');
    expect(content).toContain('Addresses 1 of the 12 checks');
    expect(content).toContain('Not reviewed');
    expect(content).not.toMatch(/painter|What old does/);
    const list = schemas.find((schema) => schema['@type'] === 'ItemList')!;
    expect(list.numberOfItems).toBe(2);
    expect(JSON.stringify(list)).toContain(`${site}/ai-tools/core`);
  });

  it('gives every sorted tool a page and indexes the reviewed one', () => {
    expect(pages.map(({ path, noIndex }) => [path, noIndex])).toEqual([
      ['/ai-tools', false],
      ['/ai-tools/core', false],
      ['/ai-tools/fresh', true],
      ['/ai-tools/painter', true],
    ]);
    expect(page('/ai-tools/fresh').content).toContain('there is no verdict here');
    expect(page('/ai-tools/core').content).toContain('Capture: Call and meeting logging');
  });

  it('puts the list and the reviewed tool in sitemap.xml and llms.txt', () => {
    const { sitemap, llms } = crawlerFiles(pages);
    for (const text of [sitemap, llms]) {
      expect(text).toContain(`${site}/ai-tools/core`);
      expect(text).toMatch(/\/ai-tools[)<]/);
      expect(text).not.toMatch(/fresh|painter/);
    }
  });
});

describe('before anything is sorted', () => {
  it('is the general list, still in sitemap.xml and llms.txt', () => {
    const pages = build([row('old', { crm_relevance: null, slug: null })]);
    expect(pages).toHaveLength(1);
    expect(pages[0].title).not.toMatch(/CRM/);
    expect(pages[0].content).toContain('href="https://old.example"');
    expect(pages[0].content).toContain('None of them has been reviewed');
    const { sitemap, llms } = crawlerFiles(pages);
    expect(sitemap).toContain('/ai-tools<');
    expect(llms).toContain('/ai-tools): an older list of general AI tools');
  });

  it('is not indexed when there is nothing to list', () => {
    expect(build([])[0].noIndex).toBe(true);
    const unread = build(null)[0];
    expect(unread.noIndex).toBe(true);
    // React then reads the list itself instead of trusting an empty one.
    expect(unread.prerenderData).toBeUndefined();
  });
});
