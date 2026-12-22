/**
 * The prerendered pages of the content series (src/lib/series.ts), as the page
 * objects scripts/prerender.mjs writes. An empty series gets its index page
 * with `noIndex`, which keeps it out of the sitemap, the feed and llms.txt,
 * and nothing links to it.
 */

import { escapeHtml } from './html.mjs';

const isoNoon = (date) => `${date}T12:00:00Z`;

/** Links to every series with something to read, for the topic pages. */
export function seriesLinksHtml(entries, { series }) {
  return series
    .listedSeries(entries)
    .map(
      ({ config, entries: listed }) => `<h2><a href="${config.path}">${config.name}</a></h2>
      <ul>
        ${listed
          .slice(0, 5)
          .map(
            ({ meta }) =>
              `<li><h3><a href="${config.path}/${meta.slug}">${escapeHtml(meta.title)}</a></h3><p>${escapeHtml(meta.excerpt)}</p></li>`
          )
          .join('\n        ')}
      </ul>`
    )
    .join('\n      ');
}

/**
 * `entries` come from readSeries(). The rest is the site around them:
 *   series      src/lib/series.ts
 *   dataKey     seriesPrerenderKey from src/lib/prerenderData.ts
 *   shell       (meta, html, { parent, intro, related }) => the page body
 *   render      markdown to HTML
 *   breadcrumb  the BreadcrumbList builder
 *   person      the Person node; site, image, author
 */
export function seriesPages(entries, context) {
  const configs = Object.values(context.series.SERIES);
  return [
    ...configs.map((config) =>
      indexPage(
        config,
        entries.filter((entry) => entry.series === config.id),
        context
      )
    ),
    ...entries.map((entry) => entryPage(context.series.SERIES[entry.series], entry, context)),
  ];
}

function indexPage(config, entries, { site, person, breadcrumb }) {
  const url = `${site}${config.path}`;
  const sorted = [...entries].sort((a, b) =>
    b.meta.published_at.localeCompare(a.meta.published_at)
  );
  const list = sorted.length
    ? `<ul>
        ${sorted
          .map(
            ({ meta }) =>
              `<li><h2><a href="${config.path}/${meta.slug}">${escapeHtml(meta.title)}</a></h2><p>${escapeHtml(meta.excerpt)}</p></li>`
          )
          .join('\n        ')}
      </ul>`
    : `<p>${escapeHtml(config.empty)}</p>`;

  return {
    path: config.path,
    noIndex: sorted.length === 0,
    title: config.title,
    description: config.description,
    schemas: [
      {
        '@type': 'CollectionPage',
        '@id': `${url}#collection`,
        url,
        name: config.h1,
        description: config.description,
        isPartOf: { '@id': `${site}/#website` },
        about: { '@id': `${site}/#dan-pearson` },
        ...(sorted.length && {
          mainEntity: {
            '@type': 'ItemList',
            numberOfItems: sorted.length,
            itemListElement: sorted.map(({ meta }, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              url: `${url}/${meta.slug}`,
              name: meta.title,
            })),
          },
        }),
      },
      person,
      breadcrumb([
        { name: 'Home', path: '/' },
        { name: config.name, path: config.path },
      ]),
    ],
    content: `
    <main>
      <h1>${escapeHtml(config.h1)}</h1>
      <p>${escapeHtml(config.intro)}</p>
      ${list}
    </main>`,
    lastmod: sorted
      .map(({ meta }) => meta.updated_at || meta.published_at)
      .sort()
      .at(-1),
    sitemap: { priority: '0.7', changefreq: 'monthly' },
  };
}

function entryPage(config, { meta, body, facts, download }, context) {
  const { site, series, dataKey, shell, render, breadcrumb, person, image } = context;
  const path = `${config.path}/${meta.slug}`;
  const url = `${site}${path}`;
  const modified = meta.updated_at || meta.published_at;
  const F = series.SERIES_FACTS;

  const intro = [
    `<dl class="${F.list}">${facts
      .map(
        ({ label, value }) =>
          `<div class="${F.row}"><dt class="${F.label}">${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`
      )
      .join('')}</dl>`,
    download
      ? `<p><a href="${config.path}/exports/${download.name}" download="${download.name}">Download the workflow (${series.formatBytes(download.bytes)} JSON)</a></p>`
      : '',
  ].join('');

  return {
    path,
    title: `${meta.seo_title} | ${context.author}`,
    description: meta.seo_description,
    type: 'article',
    schemas: [
      {
        '@type': 'Article',
        '@id': `${url}#article`,
        headline: meta.title,
        description: meta.seo_description,
        url,
        mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        author: { '@id': `${site}/#dan-pearson` },
        publisher: { '@id': `${site}/#dan-pearson` },
        image: image.url,
        datePublished: isoNoon(meta.published_at),
        dateModified: isoNoon(modified),
        articleSection: config.section,
        keywords: meta.seo_keywords.join(', '),
        inLanguage: 'en',
        isAccessibleForFree: true,
      },
      person,
      breadcrumb([
        { name: 'Home', path: '/' },
        { name: config.name, path: config.path },
        { name: meta.title, path },
      ]),
    ],
    content: shell({ ...meta, category: config.section }, render(body), {
      parent: { label: config.name, path: config.path },
      intro,
      related: `<a href="${config.path}">${escapeHtml(config.back)}</a>
        <a href="/topics/ai-crm-automation">All AI CRM automation writing</a>`,
    }),
    lastmod: modified,
    feed: {
      title: meta.title,
      description: meta.excerpt,
      category: config.section,
      tags: meta.tags,
      author: meta.author,
      published_at: meta.published_at,
    },
    sitemap: { priority: '0.7', changefreq: 'monthly' },
    image,
    article: {
      published: isoNoon(meta.published_at),
      modified: isoNoon(modified),
      section: config.section,
      tags: meta.tags,
    },
    matched: true,
    // Stamped 0 like any other build-time copy; the page never refetches it.
    prerenderData: { key: dataKey(config.id, meta.slug), updatedAt: 0, data: body },
  };
}

/**
 * The downloads and screenshots of the published entries, as { from, to } with
 * `to` relative to the site root.
 */
export function seriesFiles(entries) {
  return entries.flatMap(({ series, download, images = [] }) => [
    ...(download ? [{ from: download.source, to: `${series}/exports/${download.name}` }] : []),
    ...images.map(({ name, source }) => ({ from: source, to: `${series}/images/${name}` })),
  ]);
}
