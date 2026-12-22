import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SERIES_BODIES } from '@/content/series-bodies.generated';
import * as series from '@/lib/series';
import { seriesPrerenderKey } from '@/lib/prerenderData';
// @ts-expect-error - plain .mjs script, no types
import { COLLECTIONS, readCollection, readSeries } from '../lib/content.mjs';
// @ts-expect-error - plain .mjs script, no types
import { renderSeriesIndexModule, renderSeriesModule } from '../generate-article-fallback.mjs';
// @ts-expect-error - plain .mjs script, no types
import { buildLlmsTxt, buildSitemap } from '../lib/index-files.mjs';
// @ts-expect-error - plain .mjs script, no types
import { buildFeed } from '../lib/html.mjs';
// @ts-expect-error - plain .mjs script, no types
import { seriesFiles, seriesLinksHtml, seriesPages } from '../lib/series-pages.mjs';

/**
 * Two teardowns, one published and one not. The repository's own teardown is
 * unpublished, so this is what proves a published one reaches every surface.
 */
const FIXTURES = 'scripts/__tests__/fixtures/series/teardowns';
const SITE = 'https://danpearson.net';

const read = (dir: string) => readSeries({ dirs: { teardowns: dir } });

const pagesFor = (entries: unknown[]) =>
  seriesPages(entries, {
    series,
    dataKey: seriesPrerenderKey,
    shell: (_meta: unknown, html: string, { intro }: { intro: string }) => intro + html,
    render: (body: string) => body,
    breadcrumb: (trail: unknown) => ({ '@type': 'BreadcrumbList', trail }),
    person: { '@type': 'Person' },
    site: SITE,
    image: { url: `${SITE}/og-default.png` },
    author: 'Dan Pearson',
  });

/** Everything a crawler, a feed reader or a bundle gets from these entries. */
function surfaces(entries: unknown[]) {
  const pages = pagesFor(entries);
  return {
    index: renderSeriesIndexModule(entries),
    bodies: renderSeriesModule(entries),
    pages: JSON.stringify(pages),
    sitemap: buildSitemap(pages, { site: SITE }).xml,
    feed: buildFeed(pages, { site: SITE, title: '', description: '', author: '', limit: 50 }).xml,
    llms: buildLlmsTxt({
      site: SITE,
      author: '',
      positioning: '',
      thesis: '',
      crmArticles: [],
      dbArticles: [],
      newsCategory: '',
      pages,
      series: series.listedSeries(entries as { series: string }[]),
    }),
    topics: seriesLinksHtml(entries, { series }),
    files: JSON.stringify(seriesFiles(entries)),
  };
}

describe('a published teardown', () => {
  const entries = read(FIXTURES);

  it.each(Object.entries(surfaces(entries)))('is in %s, and the draft is not', (_name, text) => {
    expect(text).toContain('zebra-published');
    expect(text).not.toMatch(/zebra[- ]draft/i);
  });

  it('states where it comes from and that the time saved is unmeasured', () => {
    const facts = Object.fromEntries(
      entries[0].facts.map(({ label, value }: Record<string, string>) => [label, value])
    );
    expect(facts).toMatchObject({
      CRM: 'HubSpot',
      'Built with': 'n8n',
      'Ladder rung': 'Rung 2, assisted capture',
      'Time saved': 'Unmeasured. No figure.',
    });
    expect(facts.Origin).toMatch(/^Reference build.*Not client work/);
  });

  it('has Article schema, its download, and a sized screenshot with alt text', () => {
    const page = pagesFor(entries).find(({ path }: { path: string }) =>
      path.endsWith('/zebra-published')
    );
    expect(page.noIndex).toBeFalsy();
    expect(page.schemas[0]).toMatchObject({
      '@type': 'Article',
      url: `${SITE}/teardowns/zebra-published`,
      author: { '@id': `${SITE}/#dan-pearson` },
    });
    expect(page.content).toContain('/teardowns/exports/zebra-published.json');
    expect(page.content).toMatch(
      /!\[The fixture canvas with two nodes\]\(\/teardowns\/images\/fixture-canvas\.webp#\d+x\d+\)/
    );
    expect(seriesFiles(entries).map(({ to }: { to: string }) => to)).toEqual([
      'teardowns/exports/zebra-published.json',
      'teardowns/images/fixture-canvas.webp',
    ]);
  });
});

describe('a series with nothing published', () => {
  it('has a noindexed index page and nothing else', () => {
    const { sitemap, feed, llms, topics } = surfaces([]);
    const pages = pagesFor([]);
    expect(pages.map(({ path }: { path: string }) => path)).toEqual(
      Object.values(series.SERIES).map(({ path }) => path)
    );
    for (const page of pages) expect(page.noIndex).toBe(true);
    for (const text of [sitemap, feed, llms, topics]) {
      expect(text).not.toMatch(/\/(teardowns|field-notes)/);
    }
  });
});

describe('the generated modules', () => {
  it('match content/', () => {
    const entries = readSeries();
    for (const [file, text] of [
      ['series-index', renderSeriesIndexModule(entries)],
      ['series-bodies', renderSeriesModule(entries)],
    ]) {
      expect(readFileSync(`src/content/${file}.generated.ts`, 'utf8')).toBe(text);
    }
  });

  it('hold no body of an unpublished entry', () => {
    const drafts = readCollection('teardowns').filter(
      ({ meta }: { meta: { published: boolean } }) => !meta.published
    );
    for (const { meta } of drafts) {
      expect(SERIES_BODIES).not.toHaveProperty(`teardowns/${meta.slug}`);
    }
  });
});

describe('the teardown checks', () => {
  let dir: string;
  const ENTRY = 'zebra-draft.md';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'teardowns-'));
    cpSync(FIXTURES, dir, { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** Changes the unpublished fixture: a draft is held to the same rules. */
  const edit = (from: string | RegExp, to: string) => {
    const before = readFileSync(join(dir, ENTRY), 'utf8');
    const after = before.replace(from, to);
    expect(after).not.toBe(before);
    writeFileSync(join(dir, ENTRY), after);
  };
  const compile = () => read(dir);

  it.each(COLLECTIONS.teardowns.required)('fails without %s', (field) => {
    edit(new RegExp(`^${field}:.*\n`, 'm'), '');
    expect(compile).toThrow(new RegExp(`missing.*${field}`));
  });

  it.each([
    ['tool: n8n', 'tool: Excel', /tool must be one of/],
    ['rung: 2', 'rung: 5', /rung must be one of/],
    ['time_saved_basis: unmeasured', 'time_saved_basis: guessed', /time_saved_basis must be/],
    ['time_saved_basis: unmeasured', 'time_saved_basis: measured', /time_saved_method/],
    ['provenance: reference-build', 'provenance: client', /provenance must be one of/],
    ['published: false', 'published: yes', /published must be true or false/],
    ['slug: zebra-draft', 'slug: other', /must match the file name/],
    ['export: zebra-draft.json', 'export: ../../package.json', /must be a .json file name/],
    ['export: zebra-draft.json', 'export: gone.json', /not found/],
    ['tool: n8n', 'tool: Make', /not a Make export/],
    ['tool: n8n', 'tool: Zapier', /no workflow export format/],
    ['[The fixture canvas with two nodes]', '[]', /needs alt text/],
    ['images/fixture-canvas.webp', 'images/gone.webp', /was not found/],
    ['images/fixture-canvas.webp', 'https://example.com/a.png', /must be images/],
    ['Body of', '<img src="x"> Body of', /not <img>/],
  ])('turning "%s" into "%s" fails', (from, to, message) => {
    edit(from, to);
    expect(compile).toThrow(message);
  });

  it('fails on a secret in an export, without printing it', () => {
    const secret = ['sk_', 'live_', 'aB3dE5gH7jK9mN1pQ3'].join('');
    const nested = Buffer.from(JSON.stringify({ header: secret })).toString('base64');
    writeFileSync(
      join(dir, 'exports/zebra-draft.json'),
      JSON.stringify({ nodes: [{ parameters: { jsonBody: nested } }], connections: {} })
    );
    let message = '';
    try {
      compile();
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('Stripe key at nodes[0].parameters.jsonBody');
    expect(message).not.toContain(secret);
    expect(message).not.toContain(nested);
  });

  it('fails on a secret in the text of the page', () => {
    edit('Body of', `Use ${['whsec', '_aB3dE5gH7jK9'].join('')}. Body of`);
    expect(compile).toThrow(/webhook signing secret/);
  });

  it('fails on a slug that an article already has', () => {
    const slug = 'ai-crm-automation-complete-guide';
    const text = readFileSync(join(dir, 'zebra-published.md'), 'utf8');
    writeFileSync(join(dir, `${slug}.md`), text.replace('slug: zebra-published', `slug: ${slug}`));
    expect(compile).toThrow(/already used in crm/);
  });
});

/** The script in the first teardown's Code node, run as n8n runs it. */
describe('the call notes workflow', () => {
  const workflow = JSON.parse(
    readFileSync('content/teardowns/exports/call-notes-to-hubspot.n8n.json', 'utf8')
  );
  const { jsCode } = workflow.nodes.find(
    ({ type }: { type: string }) => type === 'n8n-nodes-base.code'
  ).parameters;
  const NOTES =
    'I\u2019ll send the pack Thursday. Budget is around $12.5k. They sign on March 3rd. Rollout by end of Q1.';
  const NONE = {
    next_step_quote: '',
    amount: '',
    amount_quote: '',
    close_date: '',
    close_date_quote: '',
  };

  function run(
    output: Partial<typeof NONE>,
    deal: Record<string, string | null> = {},
    { notes = NOTES, today = '2026-12-22' } = {}
  ) {
    const nodes: Record<string, unknown> = {
      'Call notes arrive': { body: { dealId: '1', notes } },
      'Read the deal': { properties: deal },
    };
    const $ = (name: string) => ({ first: () => ({ json: nodes[name] }) });
    const $input = { first: () => ({ json: { output: { ...NONE, ...output } } }) };
    const [{ json }] = new Function('$', '$input', '$now', jsCode)($, $input, {
      toISODate: () => today,
    });
    return {
      written: json.dealRequest.properties,
      asked: json.taskRequest.properties.hs_task_body.split('<br>').filter(Boolean),
      json,
    };
  }

  it('writes what the notes say', () => {
    const { written, asked } = run({
      next_step_quote: "I'll send the pack Thursday",
      amount: '12500',
      amount_quote: 'around $12.5k',
      close_date: '2027-03-03',
      close_date_quote: 'sign on March 3rd',
    });
    expect(written).toEqual({
      hs_next_step: "I'll send the pack Thursday",
      amount: '12500',
      closedate: '2027-03-03T12:00:00.000Z',
    });
    expect(asked).toEqual([]);
  });

  it('leaves everything blank and asks when the model found nothing', () => {
    const { written, asked, json } = run({});
    expect(written).toEqual({});
    expect(asked).toHaveLength(3);
    expect([json.writes, json.questions]).toEqual([0, 3]);
  });

  it.each([
    ['an invented quote', { amount: '9000', amount_quote: 'nine thousand, 9000' }],
    ['a number the quote does not hold', { amount: '15000', amount_quote: 'around $12.5k' }],
    ['a vague date', { close_date: '2027-03-31', close_date_quote: 'end of Q1' }],
    ['a date the quote does not name', { close_date: '2027-03-04', close_date_quote: 'March 3rd' }],
    ['a date that is not one', { close_date: 'March', close_date_quote: 'March 3rd' }],
  ])('does not write %s', (_name, output) => {
    expect(run(output).written).toEqual({});
  });

  it('never overwrites: it asks when the deal differs and stays quiet when it agrees', () => {
    const output = { amount: '12500', amount_quote: 'around $12.5k' };
    const deal = { hs_next_step: 'Call', closedate: '2027-01-31T00:00:00Z' };
    const differs = run(output, { ...deal, amount: '9000' });
    expect(differs.written).toEqual({});
    expect(differs.asked).toEqual([expect.stringContaining('Which is right?')]);
    expect(run(output, { ...deal, amount: '12500.00' }).asked).toEqual([]);
    expect(run(output, { ...deal, amount: '125000' }).asked).toHaveLength(1);
  });

  const date = (notes: string, close_date: string, quote = '', today = '2026-12-22') =>
    run(
      { close_date, close_date_quote: quote || notes },
      { hs_next_step: 'x', amount: '1' },
      { notes, today }
    );
  const amount = (notes: string, value = '12500', quote = '$12,500') =>
    run({ amount: value, amount_quote: quote }, { hs_next_step: 'x', closedate: 'x' }, { notes });

  it.each([
    ['January 29th', '2027-01-29', '2026-12-22'],
    ['29 January', '2027-01-29', '2026-12-22'],
    ['the 29th of January', '2027-01-29', '2026-12-22'],
    ['Jan. 29th', '2027-01-29', '2026-12-22'],
    ['December 30th', '2026-12-30', '2026-12-22'],
    ['January 29th, 2028', '2028-01-29', '2026-12-22'],
    ["January 29th '27", '2027-01-29', '2026-12-22'],
    ['May 3rd', '2027-05-03', '2026-12-22'],
  ])('writes the date in "They will sign on %s."', (said, iso, today) => {
    const { written, asked } = date(`They will sign on ${said}.`, iso, said, today);
    expect(written).toEqual({ closedate: `${iso}T12:00:00.000Z` });
    expect(asked).toEqual([]);
  });

  it.each([
    ['January 29th', '2024-01-29', '2026-12-22', 'a past year'],
    ['January 29th', '2028-01-29', '2026-12-22', 'not the next one'],
    ['January 29th', '2027-01-29', '2027-01-29', 'today, so either year'],
    ['December 1st', '2026-12-01', '2026-12-22', 'already past this year'],
    ['January 29th, 2028', '2027-01-29', '2026-12-22', 'the notes name another year'],
    ['January 29th, 2024', '2024-01-29', '2026-12-22', 'a named year in the past'],
    ['January 29th next year', '2027-01-29', '2027-01-05', 'the year after'],
    ['February 29th', '2027-02-29', '2026-12-22', 'no such day'],
    ['the 3rd, they decide', '2026-12-03', '2026-11-22', 'no month named'],
    ['March 30th', '2027-03-03', '2026-12-22', 'another day'],
  ])('does not write "They will sign on %s." as %s on %s: %s', (said, iso, today) => {
    const { written, asked } = date(`They will sign on ${said}.`, iso, said, today);
    expect(written).toEqual({});
    expect(asked).toHaveLength(1);
  });

  it('accepts a year that is in the sentence but not in the quote', () => {
    const notes = 'They will sign on January 29th, 2028.';
    expect(date(notes, '2028-01-29', 'sign on January 29th').written).not.toEqual({});
    expect(date(notes, '2027-01-29', 'sign on January 29th').written).toEqual({});
  });

  it.each([
    "They won't sign on January 29th.",
    'They won\u2019t sign on January 29th.',
    'They will not sign on January 29th.',
    'If the lawyer is happy, we sign January 29th.',
    'We sign January 29th if the lawyer is happy.',
    'Subject to legal review, they sign January 29th.',
    'They may sign on January 29th.',
    'Do they sign January 29th?',
    "They won't sign on\nJanuary 29th.",
    "They won't sign before approx. January 29th.",
    'Ruled out:\n- sign January 29th',
    'They signed the last one on January 29th.',
    "They sign January 29th. Legal says January 29th won't work.",
    'They sign after January 29th.',
    'They sign the week of January 29th.',
  ])('asks instead of writing the date in: %s', (notes) => {
    const { written, asked } = date(notes, '2027-01-29', 'January 29th');
    expect(written).toEqual({});
    expect(asked).toEqual([expect.stringMatching(/^Close date: the notes leave this open/)]);
  });

  it.each([
    'We did not agree $12,500.',
    'If they take both seats, it is $12,500.',
    'They said yes to $12,500. Finance then rejected $12,500.',
    'Not agreed yet:\n- $12,500 for year one',
    'It is $12,500 or $15,000.',
    'Budget is $10,000 to $12,500.',
    'Budget is $12,500-$15,000.',
    'Cut from $12,500 down to $9,000.',
    'It is $12,500 a month.',
    'It is $12,500/mo.',
    'It is $12,500 per site.',
    'They pay $12,500 for one site, $9,000 for the other.',
    'They can go up to $12,500.',
  ])('asks instead of writing the amount in: %s', (notes) => {
    const { written, asked } = amount(notes);
    expect(written).toEqual({});
    expect(asked).toEqual([expect.stringMatching(/^Amount: the notes leave this open/)]);
  });

  it('asks about a range written as "$10-15k"', () => {
    expect(amount('Budget is $10-15k.', '15000', '$10-15k').written).toEqual({});
  });

  it('still writes a plain amount beside other numbers', () => {
    expect(amount('They have 40 seats and the budget is $12,500.').written).toEqual({
      amount: '12500',
    });
  });

  it('judges one sentence at a time, and keeps $12.5k whole', () => {
    const notes = "They won't take the add-on. Budget is $12.5k. No date yet.";
    expect(amount(notes, '12500', '$12.5k').written).toEqual({ amount: '12500' });
    // Cut at the decimal point, these would pass as quotes.
    expect(amount(notes, '12', 'is $12').written).toEqual({});
    expect(amount("We didn't agree $12.5k.", '12500', '$12.5k').written).toEqual({});
  });

  it('asks about a next step that is denied', () => {
    const quote = 'send the pack Thursday';
    const { written } = run({ next_step_quote: quote }, {}, { notes: `I will not ${quote}.` });
    expect(written).toEqual({});
  });

  it('misses what the page says it misses', () => {
    expect(amount('Budget is $12,500. That fell through on Friday.').written).not.toEqual({});
    const notes = 'Sign January 29th, pigs permitting.';
    expect(date(notes, '2027-01-29', 'January 29th').written).not.toEqual({});
  });

  it("gives the model the same date, in the workflow's time zone", () => {
    const { options } = workflow.nodes.find(({ name }: { name: string }) =>
      name.startsWith('Pull fields')
    ).parameters;
    expect(options.systemPromptTemplate).toMatch(/^=.*Today is \{\{ \$now\.toISODate\(\) \}\}/);
    expect(jsCode).toContain('$now.toISODate()');
  });

  it('escapes what goes into the task', () => {
    const { asked } = run(
      { amount: '12500', amount_quote: 'around $12.5k' },
      { hs_next_step: 'x', closedate: 'x', amount: '<img src=x>' }
    );
    expect(asked[0]).toContain('&lt;img src=x&gt;');
  });
});

it('does not read a folder that is not there as an error', () => {
  expect(readCollection('teardowns', { dir: 'content/none' })).toEqual([]);
});
