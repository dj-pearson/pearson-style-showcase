/**
 * Page builders for the case studies, /automation-stack and /agent-supervision.
 *
 * Case studies come from the public API, so a draft is never seen here. Every
 * row goes through publicCaseStudy() in src/lib/case-studies.ts before it
 * reaches the HTML, the JSON-LD or the data embedded for React.
 */

import { escapeHtml } from './html.mjs';

/** Credentials were set but the rows could not be read. */
export class PublicRowsError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PublicRowsError';
  }
}

/**
 * Rows anyone may read, or null without credentials. With credentials a failed
 * read throws, because carrying on would turn live URLs into 404s.
 */
export async function readPublicRows({
  what,
  query,
  url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
  key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY,
  fetchImpl = globalThis.fetch,
  timeoutMs = 20_000,
}) {
  if (!url || !key) return null;
  try {
    const response = await fetchImpl(`${url.replace(/\/+$/, '')}/rest/v1/${query}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('the response was not an array');
    return rows;
  } catch (error) {
    const cause = error?.cause?.code || error?.cause?.message;
    throw new PublicRowsError(
      `${what} fetch failed: ${error?.message || error}${cause ? ` (${cause})` : ''}`
    );
  }
}

/**
 * Published case studies that have a page, as views. No credentials: none, as
 * for articles.
 *
 * `select=*` because a build can run before the columns from migration
 * 20261221001101 exist; without a slug a row has no page.
 */
export async function fetchCaseStudies({ publicCaseStudy, ...options }) {
  const rows = await readPublicRows({
    what: 'case studies',
    query: 'case_studies?select=*&status=eq.published&order=display_order.asc',
    ...options,
  });
  return (rows ?? []).map(publicCaseStudy).filter((study) => study.slug && study.title);
}

const articleNode = (data, { site, image }) => ({
  '@type': 'Article',
  '@id': `${data.url}#article`,
  ...data,
  author: { '@id': `${site}/#dan-pearson` },
  publisher: { '@id': `${site}/#dan-pearson` },
  image: image.url,
  inLanguage: 'en',
});

const paragraphs = (text) =>
  text
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join('\n      ');

const metricHtml = (metric) =>
  `<dt>${escapeHtml(metric.name)}</dt><dd>${escapeHtml(metric.display)} (${metric.label}${
    metric.period ? `; ${escapeHtml(metric.period)}` : ''
  }). ${metric.label === 'unmeasured' ? 'Why' : 'Source'}: ${escapeHtml(metric.provenance)}</dd>`;

/** /case-studies/<slug>, from a view. ctx: { site, image, person, breadcrumb, lib, dataUpdatedAt } */
export function caseStudyPage(study, ctx) {
  const { lib } = ctx;
  const path = lib.caseStudyPath(study.slug);
  const meta = lib.caseStudyMeta(study, ctx.site);
  const facts = [
    ['Client', study.client],
    ['Industry', study.vertical?.label],
    [
      'Ladder rung before',
      study.rungBefore && `${study.rungBefore.rung}: ${study.rungBefore.name}`,
    ],
    ['Ladder rung after', study.rungAfter && `${study.rungAfter.rung}: ${study.rungAfter.name}`],
    ['Built with', study.technologies.join(', ')],
  ].filter(([, value]) => value);
  const article = study.vertical?.article;

  const content = `
    <main>
      <h1>${escapeHtml(study.title)}</h1>
      <p>${escapeHtml(study.description)}</p>
      <dl>${facts.map(([term, value]) => `<dt>${term}</dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl>
      ${study.challenge ? `<h2>The problem</h2>\n      ${paragraphs(study.challenge)}` : ''}
      ${study.solution ? `<h2>What I built</h2>\n      ${paragraphs(study.solution)}` : ''}
      ${study.metrics.length ? `<h2>What changed</h2>\n      <dl>${study.metrics.map(metricHtml).join('')}</dl>` : ''}
      ${article ? `<p><a href="/news/${article.slug}">${escapeHtml(article.title)}</a></p>` : ''}
      <p><a href="/book-audit?cta=case-study-${study.slug}">Book an audit</a></p>
    </main>`;

  return {
    path,
    title: meta.title,
    description: meta.description,
    type: 'article',
    schemas: [
      articleNode(meta.article, ctx),
      ctx.person,
      ctx.breadcrumb([
        { name: 'Home', path: '/' },
        { name: study.title, path },
      ]),
    ],
    content,
    lastmod: study.updatedAt || study.createdAt || undefined,
    sitemap: { priority: '0.7', changefreq: 'monthly' },
    article: {
      published: study.createdAt || undefined,
      modified: study.updatedAt || undefined,
      section: 'Case studies',
      tags: [],
    },
    // The view, not the row: the row holds what the rules leave out.
    prerenderData: {
      key: lib.caseStudyPrerenderKey(study.slug),
      updatedAt: ctx.dataUpdatedAt,
      data: study,
    },
    caseStudy: { title: study.title, description: study.description },
  };
}

/** Links from a vertical article to its case studies; '' when it has none. */
export const caseStudyLinks = (studies, articleSlug, lib) =>
  lib
    .caseStudiesForArticle(studies, articleSlug)
    .map(
      (study) =>
        `<a href="${lib.caseStudyPath(study.slug)}">Case study: ${escapeHtml(study.title)}</a>`
    )
    .join('\n        ');

/** /automation-stack. A noindexed draft while `published` is false. */
export function automationStackPage(ctx, published = ctx.lib.AUTOMATION_STACK_PUBLISHED) {
  const { lib } = ctx;
  const meta = lib.AUTOMATION_STACK_META;
  const entries = lib.AUTOMATION_STACK.map(
    (entry) => `<h2>${escapeHtml(entry.name)}</h2>
      <p><strong>${escapeHtml(lib.STACK_STATUS[entry.status])}.</strong> ${escapeHtml(entry.statusNote)}</p>
      <p>${escapeHtml(entry.does)}</p>
      ${entry.replaced ? `<p>What it replaced: ${escapeHtml(entry.replaced)}</p>` : ''}
      ${entry.broke ? `<p>What broke: ${escapeHtml(entry.broke)}</p>` : ''}`
  ).join('\n      ');

  return {
    path: lib.AUTOMATION_STACK_PATH,
    noIndex: !published,
    title: meta.title,
    description: meta.description,
    type: 'article',
    schemas: [
      articleNode(lib.automationStackArticle(ctx.site), ctx),
      ctx.person,
      ctx.breadcrumb([
        { name: 'Home', path: '/' },
        { name: meta.heading, path: lib.AUTOMATION_STACK_PATH },
      ]),
    ],
    content: `
    <main>
      ${published ? '' : '<p>Draft. Not listed or indexed, and not yet checked by Dan.</p>'}
      <h1>${escapeHtml(meta.heading)}</h1>
      <p>${escapeHtml(meta.intro)}</p>
      ${entries}
      <p><a href="/book-audit?cta=automation-stack">Book an audit</a></p>
    </main>`,
    lastmod: meta.written,
    sitemap: { priority: '0.6', changefreq: 'monthly' },
  };
}

/** /agent-supervision, or nothing while the offer is off (the route is then a 404). */
export function agentSupervisionPages(ctx, crm, offered = crm.AGENT_SUPERVISION_OFFERED) {
  if (!offered) return [];
  const { lib } = ctx;
  const meta = lib.SUPERVISION_META;
  const path = crm.AGENT_SUPERVISION_PATH;
  const url = `${ctx.site}${path}`;
  const mode = crm.UNSUPERVISED_AGENT;
  const report = lib.SAMPLE_DRIFT_REPORT;
  return [
    {
      path,
      title: meta.title,
      description: meta.description,
      schemas: [
        {
          '@type': 'WebPage',
          '@id': `${url}#webpage`,
          url,
          name: meta.title,
          description: meta.description,
          isPartOf: { '@id': `${ctx.site}/#website` },
          about: { '@id': `${ctx.site}/#dan-pearson` },
          inLanguage: 'en',
        },
        ctx.person,
        ctx.breadcrumb([
          { name: 'Home', path: '/' },
          { name: 'Agent supervision', path },
        ]),
      ],
      content: `
    <main>
      <h1>${escapeHtml(meta.heading)}</h1>
      <p>${escapeHtml(meta.intro)}</p>
      <h2>The problem it answers</h2>
      <p>${escapeHtml(`${mode.symptom} ${mode.cause}`)}</p>
      <p><a href="/ai-crm-automation#${crm.failureModeId(mode.name)}">${escapeHtml(mode.name)}</a></p>
      <h2>What the work is</h2>
      <ol>${lib.SUPERVISION_STEPS.map((step) => `<li><h3>${escapeHtml(step.name)}</h3><p>${escapeHtml(step.text)}</p></li>`).join('')}</ol>
      <p>${escapeHtml(lib.SUPERVISION_LIMITS)}</p>
      <h2>What the report looks like</h2>
      <p>Sample report. Every number and record in it is made up.</p>
      <dl>${lib
        .driftMetrics(report)
        .map(({ label, display }) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(display)}</dd>`)
        .join('')}</dl>
      <p><a href="${escapeHtml(lib.SUPERVISION_BOOKING_PATH)}">Book an audit</a></p>
    </main>`,
      sitemap: { priority: '0.7', changefreq: 'monthly' },
    },
  ];
}
