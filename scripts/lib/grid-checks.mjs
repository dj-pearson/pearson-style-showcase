/**
 * The substance gate for content/crm/grid, the pages that each take one kind of
 * company, or one failure mode, on one CRM. content/crm/grid.json declares what
 * a page is about, and these checks fail the build when the page does not
 * discuss it, when it repeats another page, or when a claim has no source.
 *
 * A check takes (entry, { dir }) and returns a list of problems. The checks
 * read prose. They cannot tell whether a sentence is true, so a person still
 * reads a page before `published` is set to true.
 *
 * To publish one: set `published: true` and `published_at` in its frontmatter,
 * then run `npm run generate:fallback`. No migration is needed.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadTsModule } from './ts-module.mjs';

const ladder = () => loadTsModule('src/lib/crm-automation.ts');
const scorecard = () => loadTsModule('supabase/functions/_shared/scorecard.ts');
const voice = () => loadTsModule('supabase/functions/_shared/voice-bans.ts');
const voiceList = () => JSON.parse(readFileSync('src/lib/voice-bans.json', 'utf8'));

export const MIN_WORDS = 700;
/** A section that carries a declared concept is at least this long. */
export const MIN_SECTION_WORDS = 80;
/** And uses at least this many of the words that define the concept. */
export const MIN_SHARED_WORDS = 4;

/**
 * Near-duplicate measure: the share of a page's runs of SHINGLE consecutive
 * words that another page also has. Links, tables, headings, sources and
 * frontmatter are left out.
 *
 * The limit sits between two measurements, which crm-grid.test.ts repeats:
 * the closest pair of real pages, and a page copied with the company type and
 * the CRM swapped by find and replace.
 */
export const SHINGLE = 5;
export const MAX_OVERLAP = 0.1;

// --- reading a page --------------------------------------------------------

const words = (text) => text.toLowerCase().match(/[a-z0-9$%]+(?:['.,][a-z0-9]+)*/g) ?? [];

/** The body up to its sources and footer. */
const article = (body) => body.split(/\n## Sources\b|\n---\s*\n/)[0];

/** Prose only: no headings, tables or images, and links reduced to their text. */
const prose = (markdown) =>
  markdown
    .split('\n')
    .filter((line) => !/^\s*(#|\||!\[)/.test(line))
    .join('\n')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');

/** The prose under each h2, the opening included. */
const sections = (body) =>
  article(body)
    .split(/\n(?=## )/)
    .map(prose);

export const countWords = (body) => words(prose(article(body))).length;

function shingles(body) {
  const list = words(prose(article(body)));
  const found = new Set();
  for (let i = 0; i + SHINGLE <= list.length; i += 1) {
    found.add(list.slice(i, i + SHINGLE).join(' '));
  }
  return found;
}

/** The share of `body` that also stands in `other`, 0 to 1. */
export function overlap(body, other) {
  const mine = shingles(body);
  const theirs = shingles(other);
  if (!mine.size) return 0;
  return [...mine].filter((run) => theirs.has(run)).length / mine.size;
}

// --- the declaration -------------------------------------------------------

/** content/crm/grid.json for content/crm/grid. */
export const readDeclarations = (dir) => {
  const file = `${dir}.json`;
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
};

/** The declaration of an entry with its ids looked up, or the problems with it. */
function resolve({ meta }, dir) {
  const cell = readDeclarations(dir).find(({ slug }) => slug === meta.slug);
  if (!cell) return { problems: [`not declared in ${dir}.json`] };

  const { CRM_OPTIONS, FAILURE_MODES, PIPELINE_AUTOMATION_LADDER, AUDIT_CHECKS } = ladder();
  const { SCORECARD_CHECKS } = scorecard();
  const problems = [];

  const crm = CRM_OPTIONS.find(({ value }) => value === cell.crm && value !== 'other');
  if (!crm) problems.push(`unknown crm "${cell.crm}"`);
  if (Boolean(cell.vertical) !== (cell.kind === 'vertical')) {
    problems.push('a page has kind "vertical" and a vertical, or kind "failure-mode" and neither');
  }
  if (!['vertical', 'failure-mode'].includes(cell.kind)) {
    problems.push(`kind must be vertical or failure-mode, got "${cell.kind}"`);
  }
  const checks = (cell.checks ?? []).map((id) => {
    const check = SCORECARD_CHECKS.find((candidate) => candidate.id === id);
    if (!check) problems.push(`unknown check id "${id}"`);
    return check;
  });
  if (!checks.length) problems.push('at least one check id must be declared');
  const mode = FAILURE_MODES.find(({ name }) => name === cell.failureMode);
  if (!mode) problems.push(`unknown failure mode "${cell.failureMode}"`);
  const rung = PIPELINE_AUTOMATION_LADDER.find((candidate) => candidate.rung === cell.rung);
  if (!rung) problems.push(`unknown rung "${cell.rung}"`);
  if (problems.length) return { problems };

  return {
    problems,
    subjects: [crm.label, cell.vertical].filter(Boolean),
    concepts: [
      ...checks.map((check) => ({
        what: `check "${check.name}"`,
        names: [check.name],
        definition: [
          AUDIT_CHECKS.find(({ name }) => name === check.name)?.question,
          check.fix.title,
          check.fix.text,
        ].join(' '),
      })),
      {
        what: `failure mode "${mode.name}"`,
        names: [mode.name],
        definition: `${mode.symptom} ${mode.cause}`,
      },
      {
        what: `rung ${rung.rung} "${rung.name}"`,
        names: [`rung ${rung.rung}`, rung.name],
        definition: `${rung.reality} ${rung.failure}`,
      },
    ],
  };
}

// --- checks ----------------------------------------------------------------

const COMMON = new Set(
  `about after again against already always another because before being between could deals every
  first having their there these thing things those through under until where which while whose
  with without would`.split(/\s+/)
);

/** Words of five letters or more, cut to five so that "stalled" meets "stalls". */
const stems = (text) =>
  new Set(
    words(text)
      .filter((word) => word.length >= 5 && !COMMON.has(word))
      .map((word) => word.slice(0, 5))
  );

const has = (text, phrase) => text.toLowerCase().includes(phrase.toLowerCase());

/**
 * The page discusses its check, its failure mode and its rung. Each needs a
 * section that names it, runs to MIN_SECTION_WORDS, talks about what it means
 * and says so of this CRM or this kind of company. Naming all of them in one
 * paragraph is not a discussion, so they need two sections between them.
 */
export function checkSubstance(entry, { dir }) {
  const { problems, subjects, concepts } = resolve(entry, dir);
  if (problems.length) return problems;

  const parts = sections(entry.body);
  const used = new Set();
  for (const { what, names, definition } of concepts) {
    const naming = parts.filter((text) => names.every((name) => has(text, name)));
    if (!naming.length) {
      problems.push(`the text never names its ${what}`);
      continue;
    }
    const meaning = stems(names.reduce((text, name) => text.replaceAll(name, ''), definition));
    const discussing = naming.filter((text) => {
      const shared = [...stems(text)].filter((stem) => meaning.has(stem));
      return (
        words(text).length >= MIN_SECTION_WORDS &&
        shared.length >= MIN_SHARED_WORDS &&
        subjects.some((subject) => has(text, subject))
      );
    });
    if (discussing.length) discussing.forEach((text) => used.add(text));
    else {
      problems.push(
        `the text names its ${what} but does not discuss it: no section naming it has ` +
          `${MIN_SECTION_WORDS} words, ${MIN_SHARED_WORDS} words from its definition and ` +
          `${subjects.join(' or ')}`
      );
    }
  }
  if (!problems.length && used.size < 2) {
    problems.push('the check, the failure mode and the rung are all in one section');
  }
  const length = countWords(entry.body);
  if (length < MIN_WORDS) problems.push(`${length} words of prose, and the least is ${MIN_WORDS}`);
  return problems;
}

/** Against every other grid page, drafts included, and the articles in the folder above. */
export function checkNearDuplicate({ meta, body }, { dir }) {
  const folder = (path) =>
    readdirSync(path)
      .filter((file) => file.endsWith('.md'))
      .map((file) => join(path, file));
  return [...folder(dir), ...folder(dirname(dir))].flatMap((path) => {
    const other = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    if (path === join(dir, `${meta.slug}.md`)) return [];
    const share = overlap(body, other.replace(/^---\n[\s\S]*?\n---\n/, ''));
    return share > MAX_OVERLAP
      ? [
          `${Math.round(share * 100)}% of the text is also in ${path}; the limit is ${MAX_OVERLAP * 100}%`,
        ]
      : [];
  });
}

/** Sources with the date each was read, and no price that stands without one. */
export function checkSources({ body }) {
  const problems = [];
  const list = body.match(/\n## Sources\n([\s\S]*?)(?=\n## |\n---\s*\n|$)/)?.[1] ?? '';
  const items = list.split('\n').filter((line) => line.startsWith('- '));
  if (items.length < 2) problems.push('a "## Sources" section with two or more links is required');
  const today = new Date().toISOString().slice(0, 10);
  for (const item of items) {
    const read = item.match(/\]\(https:\/\/[^)]+\)[\s\S]*read (\d{4}-\d{2}-\d{2})/)?.[1];
    if (!read || read > today)
      problems.push(`a source needs a link and "read YYYY-MM-DD": ${item}`);
  }
  for (const paragraph of article(body).split(/\n\s*\n/)) {
    // A table is covered by the sentence before it.
    if (/^\s*\|/.test(paragraph)) continue;
    if (/\$\d/.test(paragraph) && !/\]\(https:|\billustrative\b/i.test(paragraph)) {
      problems.push(`a price needs a link or the word "illustrative": ${paragraph.slice(0, 80)}`);
    }
  }
  return problems;
}

/** The enforced and pending terms of src/lib/voice-bans.json. */
export function checkVoice({ meta, body }) {
  const text = [meta.title, meta.excerpt, meta.seo_title, meta.seo_description, body].join('\n');
  const hits = voice()
    .findVoiceBans(text)
    .filter(({ blocks }) => blocks)
    .map(({ term }) => term);
  const pending = voiceList().pending.filter((term) => has(text, term));
  return [...new Set([...hits, ...pending])].map((term) => `banned term "${term}"`);
}

/**
 * No link to a grid page that is still a draft: it would be a 404. It holds for
 * drafts too, so that publishing one never waits on another.
 */
export function checkDraftLinks({ body }, { dir }) {
  const grid = existsSync(`${dir}.json`) ? dir : join(dir, 'grid');
  const linked = [...body.matchAll(/\/news\/([a-z0-9-]+)/g)].map(([, slug]) => slug);
  return [...new Set(linked)]
    .filter((slug) => {
      const file = join(grid, `${slug}.md`);
      return existsSync(file) && !/^published: true$/m.test(readFileSync(file, 'utf8'));
    })
    .map((slug) => `links to /news/${slug}, which is not published`);
}
