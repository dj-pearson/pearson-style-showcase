/**
 * The decisions behind `npm run verify:production`, kept free of network and
 * file access so each one can be tested with a passing and a failing fixture.
 * scripts/verify-production.mjs gathers the inputs.
 *
 * Every check returns the same shape:
 *   findings     something is wrong in production; fails the run
 *   unavailable  something could not be measured; also fails the run, because
 *                a check that did not run is not a check that passed
 *   info         worth knowing, never fails the run; a check that can only
 *                inform is labelled INFO, not PASS
 *
 * A probe is what the runner's HTTP client returns: { status, headers, text },
 * or { error } when no response arrived.
 */

import { diffArticles } from '../verify-content.mjs';

/**
 * Tables the anon key is meant to read, each with the reason. Everything else
 * that returns a row is reported. A policy named "Anyone can read ..." is not
 * a reason by itself: that is how a config table ends up public.
 */
export const PUBLIC_TABLES = {
  articles: 'published articles, rendered at /news',
  article_categories: 'category names for the article archives',
  article_products: 'product picks printed inside published buying guides',
  amazon_products: 'Amazon catalogue data printed inside published buying guides',
  amazon_price_history: 'public Amazon prices over time, no customer data',
  amazon_price_stats: 'a view of averages over amazon_price_history',
  projects: 'portfolio entries on /projects',
  ai_tools: 'the /ai-tools directory',
  profile_settings: 'name, bio and photo on / and /about',
  ventures: 'Current Ventures on the homepage',
  testimonials: 'published testimonials on the homepage',
  case_studies: 'published case studies on the homepage',
  faqs: 'published questions on /faq',
  achievements: 'published achievements on /about',
  certifications: 'published certifications on /about',
  work_experience: 'published work history on /about',
  kb_articles: 'help articles; the policy exposes published rows only',
  analytics_settings: 'the GA4 measurement ID, which is in the page source anyway',
  traffic_rules: 'the visitor-side traffic check in TrafficGuard reads it before sign-in',
};

/** Homepage sections that show nothing useful without rows, with the filter the component uses. */
export const HOMEPAGE_SECTIONS = [
  { table: 'ventures', label: 'Current Ventures', filter: '' },
  { table: 'case_studies', label: 'Case Studies', filter: '&status=eq.published' },
  { table: 'testimonials', label: 'Testimonials', filter: '&status=eq.published' },
];

/** Printed with the crawler results: a spoofed user agent is weak evidence either way. */
export const BOT_CAVEAT =
  "These requests imitate each crawler's user agent from an unverified address. A 403 is a lead to confirm in Cloudflare (Security > Events), not proof the real crawler is blocked, and a 200 is not proof it gets in.";

/** Robots tokens that never appear as a user agent, so there is no request to imitate. */
const CONTROL_TOKENS = new Set(['google-extended', 'applebot-extended']);

export function makeCheck(id, title, parts = {}) {
  const { findings = [], unavailable = [], info = [], publicFindings, passes = 'pass' } = parts;
  const status = findings.length ? 'fail' : unavailable.length ? 'unavailable' : passes;
  return { id, title, status, findings, unavailable, info, publicFindings };
}

/**
 * Database text on its way into a Markdown report. The code span stops an
 * @mention or a link in a title from acting on the GitHub issue it lands in.
 */
export function quote(value) {
  const flat = String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/`/g, "'")
    .trim();
  if (!flat) return '(empty)';
  return `\`${flat.length > 120 ? `${flat.slice(0, 117)}...` : flat}\``;
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const daysBetween = (from, to) => Math.floor((to - from) / 86_400_000);
const isBlank = (value) => !String(value ?? '').trim();
const isBracketed = (value) => /^\s*(\[[^\]]*\]|\{\{[^}]*\}\})\s*$/.test(String(value ?? ''));

/** A 403 or 429 to this script's own user agent is about this script, not about visitors. */
function refusal(probe) {
  if (probe.error) return probe.error;
  if (probe.status === 403 || probe.status === 429) {
    return `HTTP ${probe.status} to this checker, so nothing is known about what visitors get`;
  }
  return null;
}

// --- Articles ---------------------------------------------------------------

/** Every way one article row looks unfinished. */
export function articleProblems(row) {
  const problems = [];
  for (const field of ['title', 'slug', 'category']) {
    if (isBlank(row[field])) problems.push(`empty ${field}`);
    else if (isBracketed(row[field]))
      problems.push(`${field} is template text ${quote(row[field])}`);
  }
  if (isBracketed(row.excerpt)) problems.push(`excerpt is template text ${quote(row.excerpt)}`);

  if (isBlank(row.content)) {
    problems.push('empty body');
  } else if (isBracketed(row.content)) {
    problems.push(`body is template text ${quote(row.content)}`);
  } else {
    // Code samples are dropped first: an article about prompts can quote one.
    const prose = row.content.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    const leftover = prose.match(
      /lorem ipsum|\[(?:insert|full original|will be)\b[^\]\n]*\](?!\()/i
    );
    if (leftover) problems.push(`body contains template text ${quote(leftover[0])}`);
  }
  return problems;
}

const articlePath = (slug) => quote(`/news/${slug}`);
const articleName = (row) =>
  isBlank(row.slug) ? `article id ${quote(row.id)} (no slug)` : articlePath(row.slug);

const ARTICLES_TITLE = 'Published articles are finished';
/** `source` is { rows } or { error }. */
export function checkArticles(source) {
  const rows = publishedRows(source);
  if (rows.error) return makeCheck('articles', ARTICLES_TITLE, { unavailable: [rows.error] });
  const findings = rows.flatMap((row) => {
    const problems = articleProblems(row);
    return problems.length ? [`${articleName(row)}: ${problems.join('; ')}`] : [];
  });
  return makeCheck('articles', ARTICLES_TITLE, {
    findings,
    info: [`${plural(rows.length, 'published article')} read`],
  });
}

/** Published rows, or an { error } when there is nothing to judge. */
function publishedRows(source) {
  if (source.error) return { error: source.error };
  const rows = source.rows.filter((row) => row.published !== false);
  // Zero rows is what a broken policy looks like, so it is not "no faults".
  if (!rows.length) return { error: 'the articles table returned no published rows' };
  return rows;
}

/** The distinct tag= values on Amazon links in an article body. */
export function affiliateTags(content) {
  const links = String(content ?? '')
    .replace(/&amp;/g, '&')
    .match(/https?:\/\/(?:[a-z-]+\.)?amazon\.[a-z.]{2,6}\/[^\s"'<>)\]]*/gi);
  const tags = (links ?? []).flatMap((link) => {
    const tag = link.match(/[?&]tag=([^&#]*)/i);
    return tag ? [tag[1]] : [];
  });
  return [...new Set(tags)];
}

/** Amazon issues tags as name-NN. Anything else, or a name out of a template, earns nothing. */
export function isPlaceholderTag(tag) {
  return !/^[a-z0-9][a-z0-9_-]*-\d{2}$/i.test(tag) || /your|example|placeholder/i.test(tag);
}

const AFFILIATE_TITLE = 'Amazon links carry a real affiliate tag';
export function checkAffiliateTags(source) {
  const rows = publishedRows(source);
  if (rows.error) return makeCheck('affiliate', AFFILIATE_TITLE, { unavailable: [rows.error] });
  let tagged = 0;
  const findings = [];
  for (const row of rows) {
    const tags = affiliateTags(row.content);
    if (tags.length) tagged += 1;
    const bad = tags.filter(isPlaceholderTag);
    if (bad.length) findings.push(`${articleName(row)}: tag ${bad.map(quote).join(', ')}`);
  }
  return makeCheck('affiliate', AFFILIATE_TITLE, {
    findings,
    info: [`${plural(tagged, 'article')} with tagged Amazon links read`],
  });
}

const CRM_TITLE = 'Every content/crm article is in the database';
export function checkCrmArticles(expectedSlugs, source) {
  if (source.error) return makeCheck('crm', CRM_TITLE, { unavailable: [source.error] });
  if (!expectedSlugs.length) {
    return makeCheck('crm', CRM_TITLE, { unavailable: ['content/crm has no published articles'] });
  }
  const { missing, unpublished } = diffArticles(expectedSlugs, source.rows);
  return makeCheck('crm', CRM_TITLE, {
    findings: [
      // Row Level Security hides unpublished rows, so these two look the same.
      ...missing.map((slug) => `${articlePath(slug)}: missing, or present but unpublished`),
      ...unpublished.map((slug) => `${articlePath(slug)}: present but unpublished`),
    ],
    info: [`${plural(expectedSlugs.length, 'article')} expected`],
  });
}

// --- Anonymous table access -------------------------------------------------

/** Table and view names from the generated Supabase types. */
export function tablesFromTypes(source) {
  const block = source.match(/\n {4}Tables: \{\n([\s\S]*?)\n {4}Functions: \{/)?.[1] ?? '';
  return [...block.matchAll(/^ {6}(\w+): \{$/gm)].map((match) => match[1]);
}

/**
 * Tables and views the migrations create in public. The generated types lag
 * the schema (case_studies and faqs are not in them), and a table missing from
 * the list is a table nobody checks.
 */
export function tablesFromMigrations(sql) {
  const pattern =
    /CREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?(\w+)"?(?=\s*\(|\s+AS\b|\s+WITH\b)/gi;
  return [...sql.matchAll(pattern)].map((match) => match[1]);
}

/** Row count out of a PostgREST content-range header such as 0-2/3 or *\/0. */
export function countFromProbe(probe) {
  const total = probe.headers?.['content-range']?.match(/\/(\d+)$/)?.[1];
  return total === undefined ? null : Number(total);
}

const EXPOSURE_TITLE = 'Only declared tables return rows to the anon key';
/** `probes` maps table name to the answer to an anonymous HEAD count request. */
export function checkExposure(probes, allowlist = PUBLIC_TABLES, control = 'articles') {
  const names = Object.keys(probes);
  if (!names.length) {
    return makeCheck('exposure', EXPOSURE_TITLE, {
      unavailable: ['no table names were found to check'],
    });
  }
  // A rejected key gets 401 everywhere, which would read as "all protected".
  if (!(countFromProbe(probes[control] ?? {}) > 0)) {
    const reason = probes[control]?.error ?? `HTTP ${probes[control]?.status ?? 'none'}`;
    return makeCheck('exposure', EXPOSURE_TITLE, {
      unavailable: [
        `the anon key could not read ${control}, which is public (${reason}), so a refusal elsewhere proves nothing`,
      ],
    });
  }

  const findings = [];
  const unavailable = [];
  const info = [];
  let empty = 0;
  let denied = 0;
  let absent = 0;

  for (const name of names) {
    const probe = probes[name];
    const declared = Object.hasOwn(allowlist, name);
    const count = countFromProbe(probe);

    if (probe.error) {
      unavailable.push(`${name}: ${probe.error}`);
    } else if (probe.status === 401 || probe.status === 403) {
      denied += 1;
      if (declared) info.push(`${name} is declared public but the anon key is refused`);
    } else if (probe.status === 404) {
      absent += 1;
    } else if ((probe.status === 200 || probe.status === 206) && count !== null) {
      if (count === 0) {
        if (!declared) empty += 1;
      } else if (!declared) {
        findings.push(`${name}: ${plural(count, 'row')} readable without signing in`);
      }
    } else {
      unavailable.push(`${name}: HTTP ${probe.status} without a row count`);
    }
  }

  if (empty) {
    info.push(
      `${plural(empty, 'undeclared table')} answered with zero rows. Row Level Security answers the same way as an empty table, so this does not show they are protected`
    );
  }
  info.push(
    `${names.length} names checked: ${denied} refused outright, ${absent} not in the production API`
  );

  return makeCheck('exposure', EXPOSURE_TITLE, {
    findings,
    unavailable,
    info,
    // The repository is public, and so are its issues and job summaries.
    publicFindings: findings.length
      ? [
          `${plural(findings.length, 'undeclared table or view', 'undeclared tables or views')} readable without signing in. Names are left out because this report is public; run \`npm run verify:production\` locally to see them`,
        ]
      : [],
  });
}

// --- Public site ------------------------------------------------------------

const ROUTES_TITLE = 'Key routes answer 200 with their own page';
/** `probes` maps path to a GET answer. */
export function checkRoutes(probes) {
  const findings = [];
  const unavailable = [];
  for (const [path, probe] of Object.entries(probes)) {
    const blocked = refusal(probe);
    if (blocked) unavailable.push(`${path}: ${blocked}`);
    else if (probe.status !== 200) findings.push(`${path}: HTTP ${probe.status}`);
    else if (!/<title[^>]*>\s*[^<\s]/i.test(probe.text ?? '')) {
      findings.push(`${path}: 200 without a page title`);
    }
  }
  const count = Object.keys(probes).length;
  if (!count) unavailable.push('no routes to check');
  return makeCheck('routes', ROUTES_TITLE, {
    findings,
    unavailable,
    info: [`${plural(count, 'route')} requested`],
  });
}

/** What each machine-readable file must contain to count as itself and not an HTML fallback. */
export const FEEDS = {
  '/sitemap.xml': {
    pattern: /<urlset[\s\S]*<loc>/i,
    expected: 'a <urlset> with at least one <loc>',
  },
  '/rss.xml': { pattern: /<rss[\s\S]*<item>/i, expected: 'an <rss> feed with at least one <item>' },
  '/llms.txt': { pattern: /^\s*# \S/, expected: 'a Markdown heading on its first line' },
};

const FEEDS_TITLE = 'sitemap.xml, rss.xml and llms.txt are real files';
export function checkFeeds(probes) {
  const findings = [];
  const unavailable = [];
  for (const [path, { pattern, expected }] of Object.entries(FEEDS)) {
    const probe = probes[path] ?? { error: 'not requested' };
    const blocked = refusal(probe);
    if (blocked) unavailable.push(`${path}: ${blocked}`);
    else if (probe.status !== 200) findings.push(`${path}: HTTP ${probe.status}`);
    else if (!pattern.test(probe.text ?? '')) findings.push(`${path}: 200, but not ${expected}`);
  }
  return makeCheck('feeds', FEEDS_TITLE, { findings, unavailable });
}

const NOT_FOUND_TITLE = 'An unknown URL answers 404';
export function checkNotFound(probes) {
  const findings = [];
  const unavailable = [];
  for (const [path, probe] of Object.entries(probes)) {
    const blocked = refusal(probe);
    if (blocked) unavailable.push(`${path}: ${blocked}`);
    else if (probe.status !== 404) findings.push(`${path}: HTTP ${probe.status}, expected 404`);
  }
  if (!Object.keys(probes).length) unavailable.push('no unknown URL was requested');
  return makeCheck('not-found', NOT_FOUND_TITLE, { findings, unavailable });
}

// --- Crawlers ---------------------------------------------------------------

/** robots.txt as groups of { agents, allow, disallow }. */
export function parseRobots(text) {
  const groups = [];
  let current = null;
  let readingAgents = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const match = line.match(/^([\w-]+)\s*:\s*(.*)$/);
    if (!match) continue;
    const field = match[1].toLowerCase();
    if (field === 'user-agent') {
      // Consecutive User-agent lines share the rules that follow them.
      if (!readingAgents) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(match[2]);
      readingAgents = true;
    } else {
      readingAgents = false;
      if (current && (field === 'allow' || field === 'disallow')) current[field].push(match[2]);
    }
  }
  return groups;
}

/** Named crawlers that robots.txt lets read the site. */
export function allowedAgents(text) {
  return parseRobots(text)
    .filter((group) => group.allow.includes('/') && !group.disallow.includes('/'))
    .flatMap((group) => group.agents)
    .filter((agent) => agent !== '*');
}

export const sendsRequests = (agent) => !CONTROL_TOKENS.has(agent.toLowerCase());

const BOTS_TITLE = 'Crawlers that public/robots.txt allows get a 200';
/**
 * `probes` is a list of { agent, path, probe }, `controls` maps path to the
 * same request made with this script's own user agent.
 */
export function checkBots(agents, probes, controls) {
  const findings = [];
  const unavailable = [];
  if (!agents.length) unavailable.push('public/robots.txt allows no named crawler');

  for (const [path, control] of Object.entries(controls)) {
    if (control.status !== 200) {
      unavailable.push(
        `${path}: the same request with an ordinary user agent got ${control.error ?? `HTTP ${control.status}`}, so the crawler results for it prove nothing`
      );
    }
  }

  const failures = new Map();
  for (const { agent, path, probe } of probes) {
    if (controls[path]?.status !== 200) continue;
    if (probe.error) {
      unavailable.push(`${agent} on ${path}: ${probe.error}`);
    } else if (probe.status !== 200) {
      const key = `${agent}: HTTP ${probe.status}`;
      failures.set(key, [...(failures.get(key) ?? []), path]);
    }
  }
  for (const [key, paths] of failures) findings.push(`${key} on ${paths.join(', ')}`);

  const info = [BOT_CAVEAT];
  const tokens = agents.filter((agent) => !sendsRequests(agent));
  if (tokens.length) {
    info.push(
      `${tokens.join(', ')}: a robots.txt token with no user agent of its own, not requested`
    );
  }
  return makeCheck('bots', BOTS_TITLE, { findings, unavailable, info });
}

const ROBOTS_TITLE = 'The live robots.txt does not block them either';
export function checkLiveRobots(agents, probe) {
  const blocked = refusal(probe);
  if (blocked) return makeCheck('robots', ROBOTS_TITLE, { unavailable: [blocked] });
  if (probe.status !== 200) {
    return makeCheck('robots', ROBOTS_TITLE, { findings: [`/robots.txt: HTTP ${probe.status}`] });
  }
  const groups = parseRobots(probe.text ?? '');
  if (!groups.length) {
    return makeCheck('robots', ROBOTS_TITLE, {
      findings: ['/robots.txt: 200, but it has no rules'],
    });
  }
  const refused = agents.filter((agent) =>
    groups.some(
      (group) =>
        group.disallow.includes('/') &&
        group.agents.some((name) => name.toLowerCase() === agent.toLowerCase())
    )
  );
  const managed = /Cloudflare Managed content/i.test(probe.text);
  return makeCheck('robots', ROBOTS_TITLE, {
    findings: refused.map(
      (agent) =>
        `${agent}: "Disallow: /" on the live site, allowed in public/robots.txt${managed ? ' (Cloudflare prepends its managed rules)' : ''}`
    ),
  });
}

// --- Information ------------------------------------------------------------

const SECTIONS_TITLE = 'Homepage sections with content';
/** Empty is information. Not being able to count is still unavailable. */
export function checkHomepageSections(probes, sections = HOMEPAGE_SECTIONS) {
  const info = [];
  const unavailable = [];
  for (const { table, label } of sections) {
    const probe = probes[table] ?? { error: 'not requested' };
    const count = countFromProbe(probe);
    if (probe.error || count === null) {
      unavailable.push(
        `${label} (${table}): ${probe.error ?? `HTTP ${probe.status} without a row count`}`
      );
    } else {
      info.push(
        `${label} (${table}): ${count ? plural(count, 'row') : 'no rows visible, so nothing to show'}`
      );
    }
  }
  return makeCheck('sections', SECTIONS_TITLE, { unavailable, info, passes: 'info' });
}

const FRESHNESS_TITLE = 'Last published article';
export function checkFreshness(source, now = new Date()) {
  const rows = publishedRows(source);
  if (rows.error) return makeCheck('freshness', FRESHNESS_TITLE, { unavailable: [rows.error] });
  const newest = rows
    // created_at has no offset; the database clock is UTC.
    .map((row) =>
      Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(row.created_at) ? row.created_at : `${row.created_at}Z`)
    )
    .filter((time) => !Number.isNaN(time))
    .reduce((latest, time) => Math.max(latest, time), -Infinity);
  if (newest === -Infinity) {
    return makeCheck('freshness', FRESHNESS_TITLE, {
      unavailable: ['no article has a readable created_at'],
    });
  }
  return makeCheck('freshness', FRESHNESS_TITLE, {
    passes: 'info',
    info: [
      `${plural(daysBetween(newest, now.getTime()), 'day')} ago (${new Date(newest).toISOString().slice(0, 10)})`,
    ],
  });
}

// --- Report -----------------------------------------------------------------

/** 0 clean, 1 something is wrong, 2 nothing found wrong but something was not measured. */
export function exitCode(checks) {
  if (checks.some((check) => check.findings.length)) return 1;
  if (!checks.length || checks.some((check) => check.unavailable.length)) return 2;
  return 0;
}

const LABEL = { pass: 'PASS', fail: 'FAIL', unavailable: 'UNAVAILABLE', info: 'INFO' };

/** Markdown, readable in a terminal, a job summary and an issue. */
export function renderReport(checks, { site, checkedAt, isPublic = false }) {
  const tally = (status) => checks.filter((check) => check.status === status).length;
  const lines = [
    `Checked ${site} at ${checkedAt}: ${tally('fail')} failed, ${tally('unavailable')} unavailable, ${tally('pass')} passed.`,
  ];
  for (const check of checks) {
    const findings = isPublic && check.publicFindings ? check.publicFindings : check.findings;
    const count = check.findings.length ? ` (${check.findings.length})` : '';
    lines.push('', `### ${LABEL[check.status]}: ${check.title}${count}`);
    const items = [
      ...findings.map((text) => `- ${text}`),
      ...check.unavailable.map((text) => `- Unavailable - ${text}`),
      ...check.info.map((text) => `- Info: ${text}`),
    ];
    if (items.length) lines.push('', ...items);
  }
  return `${lines.join('\n')}\n`;
}
