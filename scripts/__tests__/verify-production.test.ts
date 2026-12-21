import { describe, it, expect, vi } from 'vitest';
import {
  BOT_CAVEAT,
  FEEDS,
  PUBLIC_TABLES,
  affiliateTags,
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
  exitCode,
  isPlaceholderTag,
  parseRobots,
  quote,
  renderReport,
  tablesFromMigrations,
  tablesFromTypes,
  // @ts-expect-error - plain .mjs build script, no types
} from '../lib/production-checks.mjs';
// @ts-expect-error - plain .mjs build script, no types
import {
  createClient,
  fetchAllArticles,
  readRepository,
  runChecks,
} from '../verify-production.mjs';

const article = (over = {}) => ({
  id: 'id-1',
  slug: 'a-real-post',
  title: 'A real post',
  category: 'AI',
  excerpt: 'What it says.',
  content: 'A body with [a link](https://example.com).',
  published: true,
  created_at: '2026-12-01T12:00:00.123456',
  ...over,
});
const counted = (total: number) => ({
  status: 200,
  headers: { 'content-range': total ? `0-${total - 1}/${total}` : '*/0' },
  text: '',
});
const page = (status = 200, text = '<title>Page</title>') => ({ status, headers: {}, text });
const down = { error: 'no answer within 10s' };

describe('checkArticles', () => {
  it('passes finished articles', () => {
    const check = checkArticles({ rows: [article()] });
    expect(check.status).toBe('pass');
    expect(check.findings).toEqual([]);
  });

  it.each([
    ['empty title', { title: ' ' }],
    ['empty slug', { slug: '' }],
    ['empty category', { category: null }],
    ['empty body', { content: '' }],
    ['title is template text', { title: '[Will be based on your source topic]' }],
    ['category is template text', { category: '[Appropriate category]' }],
    ['slug is template text', { slug: '{{slug}}' }],
    ['body is template text', { content: '[Full original article in markdown]' }],
    ['body contains template text', { content: 'Intro.\n\n[Insert statistic here]\n\nMore.' }],
  ])('reports %s', (expected, over) => {
    const check = checkArticles({ rows: [article(), article(over)] });
    expect(check.status).toBe('fail');
    expect(check.findings).toHaveLength(1);
    expect(check.findings[0]).toContain(expected);
  });

  it('leaves template text inside code, links and ordinary brackets alone', () => {
    const content =
      'Use `[insert name here]`.\n```\n[insert body]\n```\n[Insert menu](https://x.test) and [Brand].';
    expect(checkArticles({ rows: [article({ content })] }).status).toBe('pass');
  });

  it('does not judge unpublished rows', () => {
    const check = checkArticles({ rows: [article(), article({ title: '', published: false })] });
    expect(check.status).toBe('pass');
  });

  it('is unavailable, not passing, when the read failed or returned nothing', () => {
    expect(checkArticles({ error: 'HTTP 500' }).status).toBe('unavailable');
    expect(checkArticles({ rows: [] }).status).toBe('unavailable');
  });
});

describe('checkAffiliateTags', () => {
  const link = (tag: string) => `<a href="https://www.amazon.com/dp/B0?th=1&amp;tag=${tag}">x</a>`;

  it('passes a real tag', () => {
    expect(checkAffiliateTags({ rows: [article({ content: link('store-20') })] }).status).toBe(
      'pass'
    );
  });

  it('reports the article and only its bad tags', () => {
    const content = link('store-20') + link('YOUR_AFFILIATE_TAG');
    const check = checkAffiliateTags({ rows: [article({ content })] });
    expect(check.status).toBe('fail');
    expect(check.findings).toEqual(['`/news/a-real-post`: tag `YOUR_AFFILIATE_TAG`']);
  });

  it.each(['yourtag', 'yourtag-20', 'YOUR_AMAZON_ASSOCIATE_ID', '', 'example-20'])(
    'treats %j as a placeholder',
    (tag) => expect(isPlaceholderTag(tag)).toBe(true)
  );

  it('ignores a tag parameter on other sites', () => {
    expect(affiliateTags('https://blog.test/?tag=news https://www.amazon.com/dp/B0')).toEqual([]);
  });

  it('is unavailable when the articles could not be read', () => {
    expect(checkAffiliateTags({ error: 'HTTP 500' }).status).toBe('unavailable');
  });
});

describe('checkCrmArticles', () => {
  it('passes when every slug is published', () => {
    expect(checkCrmArticles(['a-real-post'], { rows: [article()] }).status).toBe('pass');
  });

  it('reports missing and unpublished slugs', () => {
    const rows = [article({ slug: 'draft', published: false })];
    const check = checkCrmArticles(['gone', 'draft'], { rows });
    expect(check.status).toBe('fail');
    expect(check.findings).toHaveLength(2);
  });

  it('is unavailable without a database answer or an expected list', () => {
    expect(checkCrmArticles(['a'], { error: 'HTTP 500' }).status).toBe('unavailable');
    expect(checkCrmArticles([], { rows: [article()] }).status).toBe('unavailable');
  });
});

describe('checkExposure', () => {
  const allow = { articles: 'public', faqs: 'public' };

  it('passes when only declared tables return rows', () => {
    const probes = {
      articles: counted(3),
      faqs: counted(2),
      secrets: { status: 401, headers: {} },
    };
    expect(checkExposure(probes, allow).status).toBe('pass');
  });

  it('reports an undeclared table with rows, and hides its name from the public report', () => {
    const check = checkExposure({ articles: counted(3), hidden_config: counted(2) }, allow);
    expect(check.status).toBe('fail');
    expect(check.findings).toEqual(['hidden_config: 2 rows readable without signing in']);

    const meta = { site: 'https://x.test', checkedAt: 'now' };
    expect(renderReport([check], meta)).toContain('hidden_config');
    const shared = renderReport([check], { ...meta, isPublic: true });
    expect(shared).not.toContain('hidden_config');
    expect(shared).toContain('1 undeclared table or view readable');
  });

  it('says an empty table is unproven instead of calling it protected', () => {
    const check = checkExposure({ articles: counted(3), secrets: counted(0) }, allow);
    expect(check.findings).toEqual([]);
    expect(check.info.join(' ')).toContain('does not show they are protected');
  });

  it('is unavailable when a table could not be counted', () => {
    const probes = { articles: counted(3), a: down, b: { status: 500, headers: {} } };
    const check = checkExposure(probes, allow);
    expect(check.status).toBe('unavailable');
    expect(check.unavailable).toHaveLength(2);
  });

  it('is unavailable when the key is rejected, because every table then looks refused', () => {
    const refused = { status: 401, headers: {} };
    expect(checkExposure({ articles: refused, secrets: refused }, allow).status).toBe(
      'unavailable'
    );
    expect(checkExposure({}, allow).status).toBe('unavailable');
  });

  it('gives a reason for every declared table', () => {
    for (const reason of Object.values(PUBLIC_TABLES))
      expect(String(reason).length).toBeGreaterThan(10);
  });
});

describe('table names', () => {
  it('reads tables and views from generated types, not their columns', () => {
    const source = [
      '  public: {',
      '    Tables: {',
      '      accounts: {',
      '        Row: {',
      '          id: string',
      '        }',
      '      }',
      '    }',
      '    Views: {',
      '      account_view: {',
      '        Row: {',
      '        }',
      '      }',
      '    }',
      '    Functions: {',
      '      do_thing: {',
    ].join('\n');
    expect(tablesFromTypes(source)).toEqual(['accounts', 'account_view']);
  });

  it('reads tables and views from migrations, in public only', () => {
    const sql = `CREATE TABLE IF NOT EXISTS public.one (id int);
      create table two(id int);
      CREATE OR REPLACE VIEW three AS SELECT 1;
      CREATE TABLE private.four (id int);`;
    expect(tablesFromMigrations(sql)).toEqual(['one', 'two', 'three']);
  });

  it('every declared public table exists in the repository', () => {
    expect(readRepository().tables).toEqual(expect.arrayContaining(Object.keys(PUBLIC_TABLES)));
  });
});

describe('checkRoutes', () => {
  it('passes a 200 with a title', () => {
    expect(checkRoutes({ '/about': page() }).status).toBe('pass');
  });

  it('reports an error, a redirect and an empty page', () => {
    const check = checkRoutes({ '/a': page(500), '/b': page(301), '/c': page(200, '') });
    expect(check.status).toBe('fail');
    expect(check.findings).toHaveLength(3);
  });

  it('is unavailable when unanswered or when the checker itself is refused', () => {
    expect(checkRoutes({ '/a': down }).status).toBe('unavailable');
    expect(checkRoutes({ '/a': page(403) }).status).toBe('unavailable');
    expect(checkRoutes({}).status).toBe('unavailable');
  });
});

describe('checkFeeds', () => {
  const good = {
    '/sitemap.xml': page(200, '<urlset><url><loc>https://x.test/</loc></url></urlset>'),
    '/rss.xml': page(200, '<rss><channel><item></item></channel></rss>'),
    '/llms.txt': page(200, '# Dan Pearson\n'),
  };

  it('passes three real files', () => {
    expect(checkFeeds(good).status).toBe('pass');
  });

  it.each(Object.keys(FEEDS))('reports %s when it is the HTML fallback', (path) => {
    const check = checkFeeds({ ...good, [path]: page(200, '<!doctype html><title>Home</title>') });
    expect(check.status).toBe('fail');
    expect(check.findings[0]).toContain(path);
  });

  it('is unavailable when a file was not answered', () => {
    expect(checkFeeds({ ...good, '/rss.xml': down }).status).toBe('unavailable');
  });
});

describe('checkNotFound', () => {
  it('passes a 404 and reports a soft 404', () => {
    expect(checkNotFound({ '/nope': page(404) }).status).toBe('pass');
    expect(checkNotFound({ '/nope': page(200) }).status).toBe('fail');
    expect(checkNotFound({ '/nope': down }).status).toBe('unavailable');
  });
});

const ROBOTS = `User-agent: *
Allow: /

User-agent: GoodBot # comment
User-agent: OtherBot
Allow: /
Disallow: /admin/

User-agent: Google-Extended
Allow: /

User-agent: BadBot
Disallow: /
`;

describe('crawlers', () => {
  it('takes the allowed crawlers from robots.txt', () => {
    expect(parseRobots(ROBOTS)).toHaveLength(4);
    expect(allowedAgents(ROBOTS)).toEqual(['GoodBot', 'OtherBot', 'Google-Extended']);
  });

  const controls = { '/': page() };

  it('passes a 200 and still carries the caveat', () => {
    const check = checkBots(
      ['GoodBot'],
      [{ agent: 'GoodBot', path: '/', probe: page() }],
      controls
    );
    expect(check.status).toBe('pass');
    expect(check.info).toContain(BOT_CAVEAT);
  });

  it('reports a 403 with the caveat that the address is unverified', () => {
    const probes = [{ agent: 'GoodBot', path: '/', probe: page(403) }];
    const check = checkBots(['GoodBot'], probes, controls);
    expect(check.status).toBe('fail');
    expect(check.findings).toEqual(['GoodBot: HTTP 403 on /']);
    expect(check.info[0]).toMatch(/unverified address.*confirm in Cloudflare/);
  });

  it('is unavailable when an ordinary user agent is refused too', () => {
    const probes = [{ agent: 'GoodBot', path: '/', probe: page(403) }];
    const check = checkBots(['GoodBot'], probes, { '/': page(403) });
    expect(check.status).toBe('unavailable');
    expect(check.findings).toEqual([]);
  });

  it('is unavailable when robots.txt names nobody or a crawler request died', () => {
    expect(checkBots([], [], controls).status).toBe('unavailable');
    const probes = [{ agent: 'GoodBot', path: '/', probe: down }];
    expect(checkBots(['GoodBot'], probes, controls).status).toBe('unavailable');
  });

  it('compares the live robots.txt with the allowed list', () => {
    expect(checkLiveRobots(['GoodBot'], page(200, ROBOTS)).status).toBe('pass');
    const managed = `# BEGIN Cloudflare Managed content\nUser-agent: goodbot\nDisallow: /\n${ROBOTS}`;
    const check = checkLiveRobots(['GoodBot', 'OtherBot'], page(200, managed));
    expect(check.status).toBe('fail');
    expect(check.findings).toHaveLength(1);
    expect(check.findings[0]).toContain('GoodBot');
    expect(checkLiveRobots(['GoodBot'], page(200, '<html>')).status).toBe('fail');
    expect(checkLiveRobots(['GoodBot'], down).status).toBe('unavailable');
  });
});

describe('information', () => {
  const sections = [{ table: 'ventures', label: 'Current Ventures', filter: '' }];

  it('reports an empty homepage section without failing', () => {
    expect(checkHomepageSections({ ventures: counted(2) }, sections).info[0]).toContain('2 rows');
    const empty = checkHomepageSections({ ventures: counted(0) }, sections);
    expect(empty.status).toBe('info');
    expect(empty.info[0]).toContain('no rows');
    expect(exitCode([empty])).toBe(0);
  });

  it('is unavailable when a section could not be counted', () => {
    expect(checkHomepageSections({ ventures: down }, sections).status).toBe('unavailable');
  });

  it('counts days since the newest article, reading created_at as UTC', () => {
    const rows = [article(), article({ created_at: '2026-11-01T00:00:00' })];
    const check = checkFreshness({ rows }, new Date('2026-12-11T12:30:00Z'));
    expect(check.status).toBe('info');
    expect(check.info[0]).toBe('10 days ago (2026-12-01)');
    expect(checkFreshness({ rows: [article({ created_at: null })] }).status).toBe('unavailable');
  });
});

describe('report', () => {
  const meta = { site: 'https://x.test', checkedAt: 'now' };
  const good = checkRoutes({ '/': page() });
  const bad = checkRoutes({ '/': page(500) });
  const unknown = checkRoutes({ '/': down });

  it('exits 0 only when everything ran and passed', () => {
    expect(exitCode([good])).toBe(0);
    expect(exitCode([good, bad, unknown])).toBe(1);
    expect(exitCode([good, unknown])).toBe(2);
    expect(exitCode([])).toBe(2);
  });

  it('labels an unrun check with its reason', () => {
    const report = renderReport([good, unknown], meta);
    expect(report).toContain('UNAVAILABLE: Key routes');
    expect(report).toContain('- Unavailable - /: no answer within 10s');
    expect(report).toContain('0 failed, 1 unavailable, 1 passed');
  });

  it('keeps database text from mentioning anyone or breaking the list', () => {
    expect(quote('`@someone`\n# x')).toBe("`'@someone' # x`");
  });
});

describe('createClient', () => {
  it('sends the request without following redirects and returns the answer', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('hi', { status: 200, headers: { 'content-range': '0-0/1' } })
    );
    const answer = await createClient({ fetchImpl })('https://x.test/');
    expect(answer).toMatchObject({
      status: 200,
      text: 'hi',
      headers: { 'content-range': '0-0/1' },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://x.test/',
      expect.objectContaining({ method: 'GET', redirect: 'manual' })
    );
  });

  it('retries once, then reports the cause instead of throwing', async () => {
    const fetchImpl = vi.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    });
    expect(await createClient({ fetchImpl })('https://x.test/')).toEqual({ error: 'ECONNREFUSED' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('stops asking once the run is out of time', async () => {
    const fetchImpl = vi.fn();
    const answer = await createClient({ fetchImpl, runTimeoutMs: 0 })('https://x.test/');
    expect(answer.error).toContain('limit');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('never has more than the limit in flight', async () => {
    let active = 0;
    let peak = 0;
    const fetchImpl = async () => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return new Response('');
    };
    const request = createClient({ fetchImpl, concurrency: 3 });
    await Promise.all(Array.from({ length: 20 }, () => request('https://x.test/')));
    expect(peak).toBe(3);
  });
});

describe('fetchAllArticles', () => {
  const rows = Array.from({ length: 120 }, (_, id) => article({ id }));
  const answer = (url: string, total: number) => {
    const offset = Number(new URL(url).searchParams.get('offset'));
    const slice = rows.slice(offset, offset + 50);
    return {
      status: 206,
      headers: { 'content-range': `${offset}-${offset + slice.length - 1}/${total}` },
      text: JSON.stringify(slice),
    };
  };

  it('reads every page', async () => {
    const result = await fetchAllArticles(
      async (url: string) => answer(url, 120),
      'https://x.test',
      {}
    );
    expect(result.rows).toHaveLength(120);
  });

  it('refuses a partial read', async () => {
    const short = await fetchAllArticles(
      async (url: string) => answer(url, 130),
      'https://x.test',
      {}
    );
    expect(short).toEqual({ error: 'articles: read 120 of 130 rows' });
    const failed = await fetchAllArticles(
      async (url: string) => (url.includes('offset=50') ? down : answer(url, 120)),
      'https://x.test',
      {}
    );
    expect(failed.error).toContain('no answer');
  });
});

describe('runChecks', () => {
  const repository = {
    tables: ['articles', 'hidden_config'],
    crmSlugs: ['a-real-post'],
    agents: ['GoodBot', 'Google-Extended'],
    routes: ['/about'],
  };
  const config = { site: 'https://x.test', url: 'https://db.test', key: 'k', repository };

  it('sends only GET and HEAD, and never reads rows for the exposure check', async () => {
    const seen: string[] = [];
    const request = async (url: string, { method = 'GET' } = {}) => {
      seen.push(`${method} ${url}`);
      if (url.includes('/rest/v1/articles?select=id')) {
        return { ...counted(1), text: JSON.stringify([article()]) };
      }
      if (url.startsWith('https://db.test')) return counted(url.includes('hidden') ? 0 : 1);
      if (url.includes('no-such')) return page(404);
      if (url.endsWith('/sitemap.xml')) return page(200, '<urlset><loc>x</loc></urlset>');
      if (url.endsWith('/rss.xml')) return page(200, '<rss><item></item></rss>');
      if (url.endsWith('/llms.txt')) return page(200, '# Dan');
      if (url.endsWith('/robots.txt')) return page(200, ROBOTS);
      return page();
    };
    const checks = await runChecks({ ...config, request });
    expect(checks.map((check: { status: string }) => check.status)).not.toContain('fail');
    expect(exitCode(checks)).toBe(0);
    expect(seen.every((line) => /^(GET|HEAD) /.test(line))).toBe(true);
    expect(seen).toContain('HEAD https://db.test/rest/v1/hidden_config?select=*');
  });

  it('reports every check as unavailable when nothing answers', async () => {
    const checks = await runChecks({ ...config, request: async () => down });
    expect(checks.map((check: { status: string }) => check.status)).toEqual(
      checks.map(() => 'unavailable')
    );
    expect(exitCode(checks)).toBe(2);
  });

  it('does not pass the database checks without credentials', async () => {
    const checks = await runChecks({ ...config, url: undefined, request: async () => page() });
    const exposure = checks.find((check: { id: string }) => check.id === 'exposure');
    expect(exposure.status).toBe('unavailable');
    expect(exposure.unavailable[0]).toContain('no Supabase URL');
  });
});
