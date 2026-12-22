#!/usr/bin/env node
/**
 * Checks danpearson.net itself, from outside, with read-only requests.
 *
 * Why: every fault found on 2026-12-21 (template articles, dead affiliate
 * tags, missing CRM articles, config readable by anyone, blocked crawlers) had
 * passed CI, because the unit tests mock the database and the build has none.
 *
 *   npm run verify:production
 *   npm run verify:production -- --report out.md   also write the report
 *   npm run verify:production -- --public          leave out exposed table names
 *
 * Exits 0 when everything passed, 1 when something is wrong, 2 when something
 * could not be checked. Only GET and HEAD are sent, with the public anon key.
 * Behind a proxy, Node 22 needs NODE_USE_ENV_PROXY=1.
 *
 * It uses no npm packages, so the nightly workflow skips the install.
 */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readArticles } from './lib/content.mjs';
import { STATIC_ROUTES } from './lib/static-routes.mjs';
import { readCredentials } from './verify-content.mjs';
import {
  FEEDS,
  HOMEPAGE_SECTIONS,
  allowedAgents,
  checkAffiliateTags,
  checkArticles,
  checkBots,
  checkCrmArticles,
  checkExposure,
  checkFeeds,
  checkFreshness,
  checkHomepageSections,
  checkLiveRobots,
  checkNotFound,
  checkRoutes,
  countFromProbe,
  exitCode,
  renderReport,
  sendsRequests,
  tablesFromMigrations,
  tablesFromTypes,
} from './lib/production-checks.mjs';

const SITE = 'https://danpearson.net';
const USER_AGENT = 'danpearson-verify-production/1.0';
const CONCURRENCY = 8;
const REQUEST_TIMEOUT_MS = 10_000;
const RUN_TIMEOUT_MS = 50_000;
const ARTICLES_PER_PAGE = 50;
const ARTICLE_COLUMNS = 'id,slug,title,category,excerpt,content,published,created_at';

/** Pages each allowed crawler is tried on: the front door and the one that sells. */
const CRAWLED_PATHS = ['/', '/ai-crm-automation'];
const UNKNOWN_PATHS = [
  '/verify-production-no-such-page',
  '/news/verify-production-no-such-article',
];

/**
 * A GET/HEAD client that never throws. A request with no answer comes back as
 * { error }, which every check reports as unavailable.
 */
export function createClient({
  fetchImpl = globalThis.fetch,
  concurrency = CONCURRENCY,
  timeoutMs = REQUEST_TIMEOUT_MS,
  runTimeoutMs = RUN_TIMEOUT_MS,
} = {}) {
  const deadline = Date.now() + runTimeoutMs;
  const waiting = [];
  let active = 0;

  async function attempt(url, { method, headers, body }) {
    const budget = Math.min(timeoutMs, deadline - Date.now());
    if (budget <= 0) return { error: `the run hit its ${runTimeoutMs / 1000}s limit first` };
    try {
      const response = await fetchImpl(url, {
        method,
        headers: { 'user-agent': USER_AGENT, ...headers },
        // A redirect is an answer worth reporting, not something to follow.
        redirect: 'manual',
        signal: AbortSignal.timeout(budget),
      });
      const text = body && method !== 'HEAD' ? await response.text() : '';
      if (!body) await response.body?.cancel();
      return { status: response.status, headers: Object.fromEntries(response.headers), text };
    } catch (error) {
      if (error?.name === 'TimeoutError') {
        return { error: `no answer within ${Math.round(budget / 1000)}s` };
      }
      // Node reports every network failure as "fetch failed"; the cause says which.
      return {
        error: String(error?.cause?.code || error?.cause?.message || error?.message || error),
      };
    }
  }

  return async function request(url, { method = 'GET', headers = {}, body = true } = {}) {
    if (active >= concurrency) await new Promise((resolve) => waiting.push(resolve));
    else active += 1;
    try {
      const first = await attempt(url, { method, headers, body });
      // One retry, so a dropped connection does not become a nightly false alarm.
      if (!first.error && first.status < 500) return first;
      return await attempt(url, { method, headers, body });
    } finally {
      // Hand the slot straight to the next request, or free it.
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

/** Resolves an object of promises, keeping the keys. */
async function settle(entries) {
  return Object.fromEntries(
    await Promise.all(entries.map(async ([key, promise]) => [key, await promise]))
  );
}

/** Every article the anon key can see, or { error }. Never a partial list. */
export async function fetchAllArticles(request, rest, headers) {
  const page = async (offset) => {
    const probe = await request(
      `${rest}/articles?select=${ARTICLE_COLUMNS}&order=id&limit=${ARTICLES_PER_PAGE}&offset=${offset}`,
      { headers: { ...headers, Prefer: 'count=exact' } }
    );
    if (probe.error) return { error: `articles: ${probe.error}` };
    if (probe.status !== 200 && probe.status !== 206) {
      return { error: `articles: HTTP ${probe.status}` };
    }
    try {
      const rows = JSON.parse(probe.text);
      if (!Array.isArray(rows)) return { error: 'articles: the response was not a list' };
      return { rows, total: countFromProbe(probe) };
    } catch {
      return { error: 'articles: the response was not JSON' };
    }
  };

  const first = await page(0);
  if (first.error) return first;
  if (first.total === null) return { error: 'articles: no total row count' };
  const offsets = [];
  for (let offset = ARTICLES_PER_PAGE; offset < first.total; offset += ARTICLES_PER_PAGE) {
    offsets.push(offset);
  }
  const pages = [first, ...(await Promise.all(offsets.map(page)))];
  const failed = pages.find((result) => result.error);
  if (failed) return { error: failed.error };
  const rows = pages.flatMap((result) => result.rows);
  if (rows.length !== first.total) {
    return { error: `articles: read ${rows.length} of ${first.total} rows` };
  }
  return { rows };
}

/** Everything the checks need that lives in the repository. */
export function readRepository() {
  const dir = 'supabase/migrations';
  const migrations = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => readFileSync(join(dir, name), 'utf8'));
  const types = tablesFromTypes(readFileSync('src/integrations/supabase/types.ts', 'utf8'));
  // Without this, a change in the generated format would quietly shrink the list.
  if (!types.length) throw new Error('no tables found in src/integrations/supabase/types.ts');
  return {
    tables: [...new Set([...types, ...migrations.flatMap(tablesFromMigrations)])].sort(),
    crmSlugs: readArticles()
      .filter(({ meta }) => meta.published)
      .map(({ meta }) => meta.slug),
    agents: allowedAgents(readFileSync('public/robots.txt', 'utf8')),
    routes: ['/', '/ai-crm-automation', '/ai-tools', ...STATIC_ROUTES.map((route) => route.path)],
  };
}

export async function runChecks({ request, site = SITE, url, key, repository, now = new Date() }) {
  const { tables, crmSlugs, agents, routes } = repository;
  const rest = `${url?.replace(/\/+$/, '')}/rest/v1`;
  const auth = { apikey: key, Authorization: `Bearer ${key}` };
  const hasCredentials = Boolean(url && key);
  const noCredentials = {
    error: 'no Supabase URL and anon key in the environment or wrangler.toml',
  };

  // HEAD plus an exact count: how many rows are readable, without reading one.
  const countRows = (table, filter = '') =>
    hasCredentials
      ? request(`${rest}/${table}?select=*${filter}`, {
          method: 'HEAD',
          headers: { ...auth, Prefer: 'count=exact' },
        })
      : noCredentials;
  const get = (paths) => settle(paths.map((path) => [path, request(`${site}${path}`)]));
  const crawlers = agents.filter(sendsRequests).flatMap((agent) =>
    CRAWLED_PATHS.map(async (path) => ({
      agent,
      path,
      probe: await request(`${site}${path}`, {
        body: false,
        headers: {
          'user-agent': `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ${agent}/1.0)`,
        },
      }),
    }))
  );

  const [articles, exposure, sections, pages, feeds, unknown, robots, bots] = await Promise.all([
    hasCredentials ? fetchAllArticles(request, rest, auth) : noCredentials,
    settle(tables.map((table) => [table, countRows(table)])),
    settle(HOMEPAGE_SECTIONS.map(({ table, filter }) => [table, countRows(table, filter)])),
    get([...new Set([...routes, ...CRAWLED_PATHS])]),
    get(Object.keys(FEEDS)),
    get(UNKNOWN_PATHS),
    request(`${site}/robots.txt`),
    Promise.all(crawlers),
  ]);
  const controls = Object.fromEntries(CRAWLED_PATHS.map((path) => [path, pages[path]]));

  return [
    checkArticles(articles),
    checkAffiliateTags(articles),
    checkCrmArticles(crmSlugs, articles),
    checkExposure(exposure),
    checkRoutes(pages),
    checkFeeds(feeds),
    checkNotFound(unknown),
    checkBots(agents, bots, controls),
    checkLiveRobots(agents, robots),
    checkHomepageSections(sections),
    checkFreshness(articles, now),
  ];
}

async function main(args) {
  const reportPath = args.includes('--report') ? args[args.indexOf('--report') + 1] : undefined;
  if (args.includes('--report') && !reportPath) throw new Error('--report needs a file path');

  const checks = await runChecks({
    request: createClient(),
    ...readCredentials(),
    repository: readRepository(),
  });
  const report = renderReport(checks, {
    site: SITE,
    checkedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    isPublic: args.includes('--public'),
  });
  if (reportPath) writeFileSync(reportPath, report);
  console.log(report);
  return exitCode(checks);
}

// Running as a script rather than being imported by a test.
if (process.argv[1]?.endsWith('verify-production.mjs')) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`verify:production: Unavailable - ${error.message}`);
    process.exitCode = 2;
  }
}
