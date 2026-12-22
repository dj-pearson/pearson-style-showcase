import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as series from '@/lib/series';
import { seriesPrerenderKey } from '@/lib/prerenderData';
// @ts-expect-error - plain .mjs script, no types
import { COLLECTIONS, readSeries } from '../lib/content.mjs';
// @ts-expect-error - plain .mjs script, no types
import { mentions, nameListWarnings } from '../lib/private-names.mjs';
// @ts-expect-error - plain .mjs script, no types
import { renderSeriesIndexModule, renderSeriesModule } from '../generate-article-fallback.mjs';
// @ts-expect-error - plain .mjs script, no types
import { buildLlmsTxt, buildSitemap } from '../lib/index-files.mjs';
// @ts-expect-error - plain .mjs script, no types
import { buildFeed } from '../lib/html.mjs';
// @ts-expect-error - plain .mjs script, no types
import { seriesPages } from '../lib/series-pages.mjs';

const FIXTURES = 'scripts/__tests__/fixtures/series/field-notes';
const SITE = 'https://danpearson.net';
const DRAFT = 'otter-draft.md';
// Invented names.
const EMPLOYER = 'Quillfeather Gyms';
const CLIENT = 'Brambleworks';

let dir: string;
const compile = () => readSeries({ dirs: { teardowns: 'content/none', 'field-notes': dir } });
const edit = (from: string | RegExp, to: string) => {
  const before = readFileSync(join(dir, DRAFT), 'utf8');
  const after = before.replace(from, to);
  expect(after).not.toBe(before);
  writeFileSync(join(dir, DRAFT), after);
};
const failure = () => {
  try {
    compile();
  } catch (error) {
    return (error as Error).message;
  }
  return '';
};

beforeEach(() => {
  vi.stubEnv('VOICE_DENY_TERMS', `Someone Else, ${EMPLOYER}`);
  vi.stubEnv('FIELD_NOTE_CLIENT_NAMES', CLIENT);
  dir = mkdtempSync(join(tmpdir(), 'field-notes-'));
  cpSync(FIXTURES, dir, { recursive: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('a published field note', () => {
  it('is in every file, without its story or the draft', () => {
    const entries = compile();
    const pages = seriesPages(entries, {
      series,
      dataKey: seriesPrerenderKey,
      shell: (_meta: unknown, html: string, { intro }: { intro: string }) => intro + html,
      render: (body: string) => body,
      breadcrumb: () => ({ '@type': 'BreadcrumbList' }),
      person: { '@type': 'Person' },
      site: SITE,
      image: { url: '' },
      author: 'Dan Pearson',
    });
    const llms = buildLlmsTxt({
      site: SITE,
      author: '',
      positioning: '',
      thesis: '',
      crmArticles: [],
      dbArticles: [],
      newsCategory: '',
      pages,
      series: series.listedSeries(entries as { series: string }[]),
    });
    for (const text of [
      buildSitemap(pages, { site: SITE }).xml,
      buildFeed(pages, { site: SITE, title: '', description: '', author: '', limit: 9 }).xml,
      llms,
      renderSeriesIndexModule(entries),
      renderSeriesModule(entries),
      JSON.stringify(pages),
    ]) {
      expect(text).toContain('otter-published');
      expect(text).not.toMatch(/otter[- ]draft/i);
      expect(text).not.toContain('fixture-note');
    }
    const page = pages.find(
      ({ path }: { path: string }) => path === '/field-notes/otter-published'
    );
    expect(page.schemas[0]).toMatchObject({
      '@type': 'Article',
      author: { '@id': `${SITE}/#dan-pearson` },
    });
    expect(page.content).toContain('The workflow thicket');
  });
});

describe('the field note checks', () => {
  it.each(COLLECTIONS['field-notes'].required)('fails without %s', (field) => {
    edit(new RegExp(`^${field}:.*\n`, 'm'), '');
    expect(compile).toThrow(new RegExp(`missing.*${field}`));
  });

  it.each([
    ['rung: 0\n', '', /missing rung or failure_mode/],
    ['rung: 0', 'rung: 0\nfailure_mode: The workflow thicket', /name exactly one/],
    ['rung: 0', 'rung: 9', /must be a rung/],
    ['rung: 0', 'failure_mode: The thicket', /failure_mode must be one of/],
    ['vault:stories/fixture-note.md', 'from memory', /story must be/],
    ['client_named: false', 'client_named: maybe', /must be true or false/],
    ['client_named: false', 'client_named: true', /client_name must say who/],
    ['client_named: false', `client_named: false\nclient_name: ${CLIENT}`, /client_named is false/],
  ])('turning "%s" into "%s" fails', (from, to, message) => {
    edit(from, to);
    expect(compile).toThrow(message);
  });

  it.each([
    ['Body of', `At ${EMPLOYER}, body of`],
    ['Body of', 'At **Quillfeather** GYMS, body of'],
    ['Body of', 'See quillfeathergyms.example. Body of'],
    ['fixture-note', 'quillfeather-gyms-note'],
    ['tags: [Fixture]', `tags: [${EMPLOYER}]`],
  ])('refuses the employer, and does not repeat the name: %s', (from, to) => {
    edit(from, to);
    expect(failure()).toMatch(/VOICE_DENY_TERMS/);
    expect(failure()).not.toMatch(/quillfeather/i);
  });

  it('refuses a client unless the story allows the name', () => {
    edit('Body of', `${CLIENT} asked. Body of`);
    expect(failure()).toMatch(/names a client/);
    expect(failure()).not.toContain(CLIENT);
    edit('client_named: false', `client_named: true\nclient_name: ${CLIENT}`);
    expect(compile).not.toThrow();
  });

  it('refuses a company by its suffix, except his own', () => {
    edit('Body of', 'Pearson Media LLC. Body of');
    expect(compile).not.toThrow();
    edit('Body of', 'Fernhollow Inc. Body of');
    expect(failure()).toMatch(/1 company name/);
    expect(failure()).not.toContain('Fernhollow');
  });

  it('matches whole words only', () => {
    expect(mentions('The gymnasium', 'Gym')).toBe(false);
    expect(mentions('the gym.', 'Gym')).toBe(true);
  });

  // Skips the file fallback, which a developer's checkout may have.
  it.skipIf(existsSync('content/deny-terms.local'))('says so when a list is not set', () => {
    expect(nameListWarnings()).toEqual([]);
    vi.stubEnv('VOICE_DENY_TERMS', '');
    expect(nameListWarnings()).toEqual([expect.stringMatching(/^VOICE_DENY_TERMS is not set/)]);
  });
});
