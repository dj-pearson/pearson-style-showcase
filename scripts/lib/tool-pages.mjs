/**
 * Page builders for /ai-tools and the pages of the tools on it. Rows go
 * through publicTool() in src/lib/ai-tools.ts, and the copy and the rules
 * (what is listed, what is indexed) come from there too, so this HTML and the
 * React pages agree.
 */

import { escapeHtml } from './html.mjs';
import { readPublicRows } from './proof-pages.mjs';

/** Live tools as views, or null when the build has no credentials to read them. */
export async function fetchTools({ publicTool, ...options }) {
  const rows = await readPublicRows({
    what: 'AI tools',
    // `*` because a build can run before migration 20261221001501.
    query: 'ai_tools?select=*&status=eq.Active&order=title.asc',
    ...options,
  });
  return rows && rows.map(publicTool);
}

const vendorLink = (tool, text) =>
  tool.link
    ? `<a href="${escapeHtml(tool.link)}" rel="${tool.referral ? 'sponsored ' : ''}noopener noreferrer">${escapeHtml(text)}</a>${tool.referral ? ' (referral link)' : ''}`
    : escapeHtml(text);

const webPage = (type, { url, name, description }, site) => ({
  '@type': type,
  '@id': `${url}#webpage`,
  url,
  name,
  description,
  isPartOf: { '@id': `${site}/#website` },
  about: { '@id': `${site}/#dan-pearson` },
  inLanguage: 'en',
});

/**
 * /ai-tools. ctx: { site, person, breadcrumb, lib, dataUpdatedAt }.
 * Without credentials there is no list to write, and React reads it on mount.
 */
export function toolListPage(tools, ctx) {
  const { lib, site } = ctx;
  const list = lib.toolList(tools ?? []);
  const copy = lib.toolListCopy(list);
  const url = `${site}${lib.AI_TOOLS_PATH}`;
  const shown = lib.shownTools(list);

  const directory = list.directory.map(
    (tool) => `<li>
          <h2>${lib.hasToolPage(tool) ? `<a href="${lib.toolPath(tool.slug)}">${escapeHtml(tool.title)}</a>` : vendorLink(tool, tool.title)}</h2>
          <p>${escapeHtml(tool.description)}</p>
          <p>${escapeHtml(lib.reviewSummary(tool.review))}. ${lib.crmNames(tool) ? `Connects to ${escapeHtml(lib.crmNames(tool))}. ` : ''}${escapeHtml(tool.category)}, ${lib.RELEVANCE_TEXT[tool.relevance].label.toLowerCase()}.</p>
        </li>`
  );
  const unsorted = list.unsorted.map(
    (tool) => `<li>${vendorLink(tool, tool.title)}, ${escapeHtml(tool.category)}</li>`
  );

  return {
    path: lib.AI_TOOLS_PATH,
    noIndex: shown.length === 0,
    title: copy.title,
    description: copy.description,
    schemas: [
      webPage('CollectionPage', { url, name: copy.title, description: copy.description }, site),
      {
        '@type': 'ItemList',
        '@id': `${url}#list`,
        name: copy.listName,
        description: copy.description,
        itemListOrder: 'https://schema.org/ItemListUnordered',
        numberOfItems: shown.length,
        itemListElement: lib
          .toolListItems(shown, site)
          .map((item, index) => ({ '@type': 'ListItem', position: index + 1, ...item })),
      },
      ctx.person,
      ctx.breadcrumb([
        { name: 'Home', path: '/' },
        { name: copy.heading, path: lib.AI_TOOLS_PATH },
      ]),
    ],
    content: `
    <main>
      <h1>${escapeHtml(copy.heading)}</h1>
      <p>${escapeHtml(copy.intro)}</p>
      ${directory.length ? `<ul>\n        ${directory.join('\n        ')}\n      </ul>` : ''}
      ${directory.length && unsorted.length ? '<h2>Older list of general AI tools</h2>\n      <p>Listed before this page was about CRM tools, and not reviewed.</p>' : ''}
      ${unsorted.length ? `<ul>\n        ${unsorted.join('\n        ')}\n      </ul>` : ''}
      <p><a href="${lib.SCORECARD_PATH}">Score your CRM on the same twelve checks, free</a></p>
      <p><a href="/book-audit?cta=ai-tools">Book an audit</a></p>
    </main>`,
    sitemap: { priority: '0.6', changefreq: 'weekly' },
    llms: { label: copy.heading, note: copy.llmsNote },
    ...(tools && {
      prerenderData: {
        key: lib.AI_TOOLS_PRERENDER_KEY,
        updatedAt: ctx.dataUpdatedAt,
        data: tools,
      },
    }),
  };
}

/** /ai-tools/<slug>. */
export function toolPage(tool, ctx) {
  const { lib, site } = ctx;
  const meta = lib.toolMeta(tool, site);
  const path = lib.toolPath(tool.slug);
  const benchmark = lib.benchmarkEntry(tool.slug);
  const { review, source } = tool;
  const verdict = review
    ? `<p>Reviewed ${lib.longDate(review.on)}. How: ${escapeHtml(review.note)}</p>
      <dl>${lib
        .reviewedChecks(review)
        .map(
          (check) =>
            `<dt>${check.group}: ${escapeHtml(check.name)}</dt><dd>${escapeHtml(check.question)}</dd>`
        )
        .join('')}</dl>`
    : `<p>I haven't checked this tool against the <a href="/ai-crm-automation">twelve audit checks</a>, so there is no verdict here, good or bad.</p>`;

  return {
    path,
    noIndex: !lib.isToolIndexed(tool),
    title: meta.title,
    description: meta.description,
    schemas: [
      {
        ...webPage(
          'WebPage',
          { url: meta.url, name: meta.title, description: meta.description },
          site
        ),
        about: {
          '@type': 'SoftwareApplication',
          name: tool.title,
          applicationCategory: tool.category,
          ...(tool.link && !tool.referral ? { url: tool.link } : {}),
        },
      },
      ctx.person,
      ctx.breadcrumb([
        { name: 'Home', path: '/' },
        { name: 'CRM tools', path: lib.AI_TOOLS_PATH },
        { name: tool.title, path },
      ]),
    ],
    content: `
    <main>
      <p><a href="${lib.AI_TOOLS_PATH}">All tools</a></p>
      <h1>${escapeHtml(tool.title)}</h1>
      <p>${escapeHtml(tool.description)}</p>
      <h2>${escapeHtml(lib.reviewSummary(review))}</h2>
      ${verdict}
      ${benchmark ? `<p><a href="${escapeHtml(benchmark.href)}">${escapeHtml(benchmark.label)}</a></p>` : ''}
      <h2>Facts</h2>
      <dl>${lib
        .toolFacts(tool)
        .map(({ term, value }) => `<dt>${term}</dt><dd>${escapeHtml(value)}</dd>`)
        .join('')}</dl>
      <p>${
        source
          ? `The description and the CRM list come from <a href="${escapeHtml(source.url)}">the vendor's own page</a>, read ${lib.longDate(source.checkedOn)}.`
          : 'No source is recorded for the description and the CRM list.'
      }</p>
      ${tool.link ? `<p>${vendorLink(tool, `Visit ${tool.title}`)}</p>` : ''}
      <p><a href="${lib.SCORECARD_PATH}">Score your CRM</a></p>
      <p><a href="/book-audit?cta=ai-tools-${tool.slug}">Book an audit</a></p>
    </main>`,
    lastmod: tool.updatedAt || undefined,
    sitemap: { priority: '0.5', changefreq: 'monthly' },
    prerenderData: {
      key: lib.toolPrerenderKey(tool.slug),
      updatedAt: ctx.dataUpdatedAt,
      data: tool,
    },
    toolReview: { title: tool.title, description: meta.description },
  };
}

export const toolPages = (tools, ctx) => [
  toolListPage(tools, ctx),
  ...(tools ?? []).filter(ctx.lib.hasToolPage).map((tool) => toolPage(tool, ctx)),
];
