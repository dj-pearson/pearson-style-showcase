/**
 * The files that tell crawlers which URLs exist: sitemap.xml, news-sitemap.xml
 * and llms.txt (rss.xml is buildFeed in html.mjs). String builders only, so
 * scripts/__tests__/index-files.test.ts can check them without a build.
 *
 * Each builder takes the page objects scripts/prerender.mjs writes and skips
 * any with `noIndex`, so that one flag takes a page out of every file.
 */

import { escapeXml, plainText } from './html.mjs';

const indexed = (pages) => pages.filter((page) => !page.noIndex);

/**
 * Category and tag archives with enough articles to be worth a crawl, at the
 * URLs CategoryArchive.tsx and TagArchive.tsx give as canonical: the category
 * as stored, and the tag lowercased with spaces turned into hyphens. A tag on
 * a single article is a one-link page, so tags need two. Only indexed articles
 * count, so an archive of nothing but noindexed ones is never listed.
 */
export function archiveEntries(pages, site) {
  const categories = new Map();
  const tags = new Map();
  const bump = (map, key, lastmod) => {
    const entry = map.get(key) || { count: 0, lastmod: '' };
    entry.count += 1;
    if (lastmod && lastmod > entry.lastmod) entry.lastmod = lastmod;
    map.set(key, entry);
  };
  for (const page of indexed(pages)) {
    if (!page.archive) continue;
    const lastmod = String(page.lastmod || '').slice(0, 10);
    if (page.archive.category) bump(categories, page.archive.category, lastmod);
    for (const tag of new Set(page.archive.tags.map((t) => t.toLowerCase().replace(/\s+/g, '-')))) {
      bump(tags, tag, lastmod);
    }
  }
  return [
    ...[...categories].map(([category, { lastmod }]) => ({
      loc: `${site}/news/category/${encodeURIComponent(category)}`,
      lastmod,
      changefreq: 'weekly',
      priority: '0.5',
    })),
    ...[...tags]
      .filter(([, { count }]) => count >= 2)
      .map(([tag, { lastmod }]) => ({
        loc: `${site}/news/tag/${encodeURIComponent(tag)}`,
        lastmod,
        changefreq: 'weekly',
        priority: '0.4',
      })),
  ];
}

/**
 * Rebuilds sitemap.xml from what this build serves: the indexed routes the
 * prerenderer wrote (static pages, topic hubs, articles) and the archives
 * those articles fill.
 *
 * It used to carry forward every URL already in public/sitemap.xml so database
 * articles survived a build without credentials. That also kept URLs alive
 * that matched nothing, and with dist/404.html in place an article the build
 * did not write is a 404 anyway. The production build reads the database, so
 * its articles are pages here and land in the sitemap on their own. Note that
 * the React route at src/pages/SitemapXML.tsx never serves /sitemap.xml in
 * production: the static file wins, so this is the sitemap crawlers fetch.
 */
export function buildSitemap(pages, { site, now = new Date() }) {
  const today = now.toISOString().split('T')[0];
  const entries = new Map();

  for (const page of indexed(pages)) {
    if (!page.sitemap) continue;
    const loc = page.path === '/' ? site : `${site}${page.path}`;
    entries.set(loc, {
      loc,
      lastmod: String(page.lastmod || today).slice(0, 10),
      changefreq: page.sitemap.changefreq,
      priority: page.sitemap.priority,
    });
  }

  for (const entry of archiveEntries(pages, site)) {
    if (!entries.has(entry.loc))
      entries.set(entry.loc, { ...entry, lastmod: entry.lastmod || today });
  }

  const urls = [...entries.values()]
    .sort((a, b) => Number(b.priority) - Number(a.priority) || a.loc.localeCompare(b.loc))
    .map(
      (url) => `  <url>
    <loc>${escapeXml(url.loc)}</loc>
    <lastmod>${url.lastmod}</lastmod>
    <changefreq>${url.changefreq}</changefreq>
    <priority>${url.priority}</priority>
  </url>`
    );

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;

  return { xml, count: urls.length };
}

/**
 * Google News sitemap. Google only reads entries from the last two days, so it
 * stays small. The daily brief is noindexed by src/lib/indexing.ts, which
 * leaves this file empty unless a brief's slug is allowlisted there. Written
 * even when empty so the URL in robots.txt never 404s.
 */
export function buildNewsSitemap(pages, { site, author, now = new Date() }) {
  const cutoff = now.getTime() - 48 * 3600_000;
  const entries = indexed(pages)
    .filter((page) => page.news && new Date(page.news.published_iso).getTime() >= cutoff)
    .map(
      (page) => `  <url>
    <loc>${site}${page.path}</loc>
    <news:news>
      <news:publication>
        <news:name>${escapeXml(author)}</news:name>
        <news:language>en</news:language>
      </news:publication>
      <news:publication_date>${new Date(page.news.published_iso).toISOString()}</news:publication_date>
      <news:title>${escapeXml(page.news.title)}</news:title>
    </news:news>
  </url>`
    );

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${entries.join('\n')}
</urlset>
`;

  return { xml, count: entries.length };
}

/**
 * llms.txt (llmstxt.org): a plain-text map of the site for language models
 * and the agents that browse on their behalf. Cheap to produce, and the one
 * file an assistant can read to learn what this site is authoritative on.
 * Lines whose page is noindexed are left out, and so are sections they empty.
 */
export function buildLlmsTxt({
  site,
  author,
  positioning,
  thesis,
  crmArticles,
  dbArticles,
  newsCategory,
  pages,
  series = [],
}) {
  const hidden = new Set(pages.filter((page) => page.noIndex).map((page) => page.path));
  const visible = (articles) => articles.filter(({ meta }) => !hidden.has(`/news/${meta.slug}`));
  const section = (heading, lines) => (lines.length ? `## ${heading}\n\n${lines.join('\n')}` : '');
  const links = (entries) =>
    entries
      .filter(([, path]) => !hidden.has(path))
      .map(([label, path, note]) => `- [${label}](${site}${path})${note ? `: ${note}` : ''}`);
  const articleLinks = (articles) =>
    links(articles.map(({ meta }) => [meta.title, `/news/${meta.slug}`, plainText(meta.excerpt)]));

  const others = visible(dbArticles);
  const news = others.filter(({ meta }) => meta.category === newsCategory).slice(0, 20);
  const guides = others.filter(({ meta }) => meta.category === 'Product Reviews').slice(0, 10);

  const sections = [
    `# ${author}`,
    `> ${plainText(positioning)}`,
    plainText(thesis),
    section(
      'About',
      links([
        [
          'About Dan Pearson',
          '/about',
          'fifteen years in sales and business development, then seven SaaS platforms, then AI CRM automation.',
        ],
        [
          'Projects',
          '/projects',
          'the SaaS platforms and the CRM automation case studies behind them.',
        ],
        ['News and insights', '/news', 'every article, newest first.'],
        [
          'AI CRM automation topic hub',
          '/topics/ai-crm-automation',
          'all the CRM automation writing in one place.',
        ],
      ])
    ),
    section(
      'Services',
      links([
        [
          'AI CRM automation consulting',
          '/ai-crm-automation',
          'the Pipeline Automation Ladder, the 12-point audit and published pricing.',
        ],
        [
          'CRM Automation Scorecard',
          '/tools/crm-automation-scorecard',
          'twelve questions that place a team on the Ladder and name its first three fixes. Free, no email.',
        ],
        [
          'Cost of manual CRM entry calculator',
          '/tools/crm-automation-roi-calculator',
          'seats x hours x 46 weeks x hourly cost, next to dated, sourced vendor AI-tier prices. Free, no email.',
        ],
        ['Contact', '/connect'],
      ])
    ),
    section(
      'Benchmarks',
      links(
        pages
          .filter((page) => page.benchmark)
          .map((page) => [page.benchmark.title, page.path, plainText(page.benchmark.description)])
      )
    ),
    section(
      'Tools',
      links([
        ...pages
          .filter((page) => page.llms)
          .map((page) => [page.llms.label, page.path, page.llms.note]),
        ...pages
          .filter((page) => page.toolReview)
          .map((page) => [
            page.toolReview.title,
            page.path,
            plainText(page.toolReview.description),
          ]),
      ])
    ),
    section(
      'Case studies',
      links(
        pages
          .filter((page) => page.caseStudy)
          .map((page) => [page.caseStudy.title, page.path, plainText(page.caseStudy.description)])
      )
    ),
    section('AI CRM automation', articleLinks(crmArticles)),
    ...series.map(({ config, entries }) =>
      section(
        config.name,
        links([
          [config.h1, config.path, plainText(config.description)],
          ...entries.map(({ meta }) => [
            meta.title,
            `${config.path}/${meta.slug}`,
            plainText(meta.excerpt),
          ]),
        ])
      )
    ),
    section('Daily AI news briefs (most recent)', articleLinks(news)),
    section('Optional', articleLinks(guides)),
  ];

  return `${sections.filter(Boolean).join('\n\n')}\n`;
}
