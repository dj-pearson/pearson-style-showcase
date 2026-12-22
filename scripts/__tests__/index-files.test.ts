import { describe, it, expect } from 'vitest';
import { isArticleIndexed } from '@/lib/indexing';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import { buildSitemap, buildNewsSitemap, buildLlmsTxt } from '../lib/index-files.mjs';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import { buildFeed } from '../lib/html.mjs';

const site = 'https://danpearson.net';
const now = new Date('2026-12-21T12:00:00Z');

interface Article {
  slug: string;
  title: string;
  excerpt: string;
  author: string;
  category: string;
  tags: string[];
}

const article = (slug: string, author: string, category: string, tags: string[]): Article => ({
  slug,
  title: `Title ${slug}`,
  excerpt: `Excerpt ${slug}`,
  author,
  category,
  tags,
});

const crm = [
  article('crm-one', 'Dan Pearson', 'CRM', ['RevOps', 'AI']),
  article('crm-two', 'Dan Pearson', 'CRM', ['RevOps']),
];
const other = [
  article('hype-one', 'AI Content Generator', 'Technology', ['AI', 'Hype']),
  article('hype-two', 'AI Content Generator', 'Technology', ['Hype']),
  article('brief', 'Dan Pearson', 'AI News', ['Hype']),
  article('guide', 'Dan Pearson', 'Product Reviews', ['Amazon']),
];

/** The page objects prerender.mjs builds, with the shared rule deciding noIndex. */
const articlePages = [...crm, ...other].map((a) => ({
  path: `/news/${a.slug}`,
  noIndex: !isArticleIndexed(a),
  lastmod: '2026-12-21',
  sitemap: { priority: '0.8', changefreq: 'monthly' },
  archive: { category: a.category, tags: a.tags },
  feed: { ...a, description: a.excerpt, published_iso: '2026-12-21T10:00:00Z' },
  news: a.category === 'AI News' ? { title: a.title, published_iso: '2026-12-21T10:00:00Z' } : null,
}));
const surface = (path: string, noIndex?: boolean) => ({
  path,
  noIndex,
  sitemap: { priority: '0.6', changefreq: 'weekly' },
});

const locs = (xml: string) =>
  [...xml.matchAll(/<(?:loc|link)>([^<]*)</g)].map(([, loc]) => loc.replace(site, '') || '/');
const llms = (pages: unknown[]) =>
  buildLlmsTxt({
    site,
    author: 'Dan Pearson',
    positioning: 'Position',
    thesis: 'Thesis',
    crmArticles: crm.map((meta) => ({ meta })),
    dbArticles: other.map((meta) => ({ meta })),
    newsCategory: 'AI News',
    pages,
  }) as string;

describe('crawler files', () => {
  it('sitemap.xml lists indexed pages and only the archives indexed articles fill', () => {
    const { xml, count } = buildSitemap([surface('/'), surface('/hidden', true), ...articlePages], {
      site,
      now,
    });
    // tag/ai has one indexed article and one noindexed, so it misses the
    // two-article floor; tag/hype holds only noindexed articles.
    expect(locs(xml).sort()).toEqual(
      ['/', '/news/category/CRM', '/news/crm-one', '/news/crm-two', '/news/tag/revops'].sort()
    );
    expect(count).toBe(5);
  });

  it('lists the same page once noIndex is off, so the flag is what removed it', () => {
    const { xml } = buildSitemap(
      articlePages.map((page) => ({ ...page, noIndex: false })),
      { site, now }
    );
    expect(locs(xml)).toEqual(
      expect.arrayContaining(['/news/hype-one', '/news/category/Technology', '/news/tag/hype'])
    );
  });

  it('news-sitemap.xml drops a noindexed brief and keeps an indexed one', () => {
    const options = { site, author: 'Dan Pearson', now };
    expect(buildNewsSitemap(articlePages, options).count).toBe(0);
    const { xml, count } = buildNewsSitemap(
      articlePages.map((page) => ({ ...page, noIndex: false })),
      options
    );
    expect(count).toBe(1);
    expect(xml).toContain('/news/brief');
  });

  it('rss.xml carries indexed articles only', () => {
    const { xml, count } = buildFeed(articlePages, {
      site,
      title: 't',
      description: 'd',
      image: 'i',
      author: 'Dan Pearson',
      limit: 50,
      now,
    });
    expect(count).toBe(2);
    expect(locs(xml).filter((loc) => loc.startsWith('/news/'))).toEqual([
      '/news/crm-one',
      '/news/crm-two',
    ]);
  });

  it('llms.txt drops noindexed articles, their sections, and noindexed surfaces', () => {
    const text = llms([surface('/projects', true), surface('/about'), ...articlePages]);
    expect(text).toContain('/news/crm-one');
    expect(text).toContain(`${site}/about`);
    expect(text).not.toContain(`${site}/projects`);
    expect(text).not.toMatch(/\/news\/(hype|brief|guide)/);
    expect(text).not.toContain('## Daily AI news');
    expect(text).not.toContain('## Optional');

    const open = llms(articlePages.map((page) => ({ ...page, noIndex: false })));
    expect(open).toContain(`${site}/projects`);
    expect(open).toMatch(/## Daily AI news[\s\S]*\/news\/brief/);
    expect(open).toMatch(/## Optional[\s\S]*\/news\/guide/);
  });
});
