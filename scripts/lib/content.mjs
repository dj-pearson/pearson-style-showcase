/**
 * Shared reader for the markdown in content/. Each folder is a collection, and
 * COLLECTIONS below says what its frontmatter must hold and what else is
 * checked. Add a rule there, not in the code that reads the files.
 *
 * Extracted from generate-article-seed.mjs so the seed generator and the
 * prerenderer parse the files identically. If these two ever disagreed, the
 * HTML crawlers see and the rows the database holds would drift apart, which is
 * the one failure mode this whole content pipeline exists to avoid.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { checkClientNames, checkDenyTerms } from './private-names.mjs';
import {
  checkExport,
  checkFailureOrRung,
  checkImages,
  checkStory,
  checkTimeSaved,
  fieldNoteFacts,
  teardownFacts,
} from './series-checks.mjs';
import {
  checkDraftLinks,
  checkNearDuplicate,
  checkSources,
  checkSubstance,
  checkVoice,
} from './grid-checks.mjs';

export const CONTENT_DIR = 'content/crm';
export const AS_OF_DIR = 'scripts/data/crm-articles-as-of';

/**
 * What an article offers when it ends. src/lib/article-cta.ts maps each kind
 * to a card; the generated index carries the list to it as a type.
 */
export const CTA_KINDS = ['scorecard', 'calculator', 'book-audit', 'newsletter'];

const REQUIRED_FIELDS = [
  'slug',
  'title',
  'excerpt',
  'category',
  'tags',
  'author',
  'read_time',
  'featured',
  'published',
  'published_at',
  'seo_title',
  'seo_description',
  'seo_keywords',
  'target_keyword',
  'ctaKind',
];

/** The page around an entry in a series needs these; category and featured are for /news. */
const SERIES_FIELDS = REQUIRED_FIELDS.filter(
  (field) => !['category', 'featured', 'target_keyword'].includes(field)
);

/**
 * What each collection requires, checked when the files are read, so the
 * generator, the prerenderer and the tests all fail on the same faults.
 *
 *   dir       the folder, relative to the repository root
 *   required  frontmatter fields that must be present
 *   values    fields limited to a list
 *   checks    functions (entry, { dir }) returning a list of problems. They
 *             may also set entry.file (a download) or rewrite entry.body
 *   facts     what a series page lists under its title: [{ label, value }]
 */
export const COLLECTIONS = {
  crm: {
    dir: CONTENT_DIR,
    required: REQUIRED_FIELDS,
    values: { ctaKind: CTA_KINDS },
    checks: [checkDraftLinks],
  },
  // One kind of company, or one failure mode, on one CRM. content/crm/grid.json
  // declares each page. They are articles like the ones above, at /news/<slug>,
  // except that no database row carries them: the static copy is what is served.
  grid: {
    dir: `${CONTENT_DIR}/grid`,
    required: REQUIRED_FIELDS,
    values: { ctaKind: CTA_KINDS },
    checks: [
      checkSlug,
      checkPublished,
      checkSubstance,
      checkNearDuplicate,
      checkSources,
      checkVoice,
      checkDraftLinks,
      checkDenyTerms,
    ],
  },
  teardowns: {
    dir: 'content/teardowns',
    required: [
      ...SERIES_FIELDS,
      'crm',
      'tool',
      'rung',
      'provenance',
      'time_saved',
      'time_saved_basis',
    ],
    values: {
      ctaKind: CTA_KINDS,
      tool: ['Zapier', 'Make', 'n8n', 'native'],
      rung: ['0', '1', '2', '3', '4'],
      provenance: ['reference-build', 'in-use'],
      time_saved_basis: ['measured', 'unmeasured'],
    },
    checks: [checkSlug, checkPublished, checkTimeSaved, checkExport, checkImages, checkDenyTerms],
    facts: teardownFacts,
  },
  'field-notes': {
    dir: 'content/field-notes',
    // `rung` or `failure_mode` is required as well: checkFailureOrRung.
    required: [...SERIES_FIELDS, 'story', 'client_named'],
    values: { ctaKind: CTA_KINDS },
    checks: [
      checkSlug,
      checkPublished,
      checkStory,
      checkFailureOrRung,
      checkImages,
      checkDenyTerms,
      checkClientNames,
    ],
    facts: fieldNoteFacts,
  },
};

/** The collections with pages of their own, by name. The rest is under /news. */
export const SERIES_COLLECTIONS = Object.keys(COLLECTIONS).filter(
  (name) => !['crm', 'grid'].includes(name)
);

/** The file is named after its slug, and the slug is a plain URL segment. */
function checkSlug({ meta, file }) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(meta.slug)) {
    return [`slug must be lowercase words joined by hyphens, got "${meta.slug}"`];
  }
  return `${meta.slug}.md` === file ? [] : [`slug "${meta.slug}" must match the file name`];
}

/** "yes" or a typo must not read as unpublished, or as published. */
function checkPublished({ meta }) {
  return typeof meta.published === 'boolean' ? [] : ['published must be true or false'];
}

/**
 * Splits a frontmatter block into logical entries, keeping bracketed arrays
 * together when they span multiple lines.
 *
 * This matters because Prettier runs over content/ on commit and reflows any
 * array longer than the print width onto separate lines. A naive line-by-line
 * parser silently stops seeing those fields after the first format pass.
 */
function splitEntries(block) {
  const entries = [];
  let current = '';
  let depth = 0;

  for (const line of block.split('\n')) {
    current = current ? `${current} ${line.trim()}` : line;
    depth += (line.match(/\[/g) || []).length - (line.match(/\]/g) || []).length;

    // A line ending in ":" is a key whose value Prettier pushed onto the next
    // line, so keep accumulating even though no bracket is open yet.
    if (depth === 0 && !current.trim().endsWith(':')) {
      entries.push(current);
      current = '';
    }
  }
  if (current) entries.push(current);

  return entries;
}

/** Strips one layer of matching single or double quotes. */
const unquote = (value) => value.trim().replace(/^(['"])([\s\S]*)\1$/, '$2');

/**
 * Parses an inline array. Written by hand rather than with JSON.parse because
 * Prettier normalises the quotes to single, which is not valid JSON, and adds
 * trailing commas.
 */
function parseArray(value) {
  const inner = value.trim().replace(/^\[/, '').replace(/\]$/, '');
  const items = [];
  let current = '';
  let quote = null;

  for (const char of inner) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === ',') {
      items.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) items.push(current.trim());

  return items.filter(Boolean);
}

/**
 * Minimal frontmatter parser. Deliberately not a YAML dependency: the format
 * here is `key: value` with inline arrays, and a real parser would be more
 * surface area than the job needs.
 */
export function parseFrontmatter(raw, file, rules = COLLECTIONS.crm) {
  // Git checks these files out with CRLF on Windows, so match on normalized
  // input. Without this the parser reports every file as missing frontmatter,
  // and the generated SQL would carry \r into the article bodies.
  const match = raw.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error(`${file}: missing frontmatter`);

  const [, block, body] = match;
  const meta = {};

  for (const entry of splitEntries(block)) {
    const kv = entry.match(/^(\w+):\s*([\s\S]*)$/);
    if (!kv) continue;
    const [, key, rawValue] = kv;
    const value = rawValue.trim();

    if (value.startsWith('[')) {
      meta[key] = parseArray(value);
    } else if (value === 'true' || value === 'false') {
      meta[key] = value === 'true';
    } else {
      meta[key] = unquote(value);
    }
  }

  const missing = rules.required.filter((field) => meta[field] === undefined || meta[field] === '');
  if (missing.length) {
    throw new Error(`${file}: missing frontmatter fields: ${missing.join(', ')}`);
  }
  if (!body.trim()) {
    throw new Error(`${file}: empty body`);
  }
  for (const [field, allowed] of Object.entries(rules.values)) {
    if (!allowed.includes(meta[field])) {
      throw new Error(
        `${file}: ${field} must be one of ${allowed.join(', ')}, got "${meta[field]}"`
      );
    }
  }
  // published_at feeds datePublished in the Article schema, <lastmod> in the
  // sitemap and <pubDate> in the RSS feed, all of which are date-typed. A
  // free-form string there would ship a malformed feed rather than fail here.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.published_at)) {
    throw new Error(`${file}: published_at must be YYYY-MM-DD, got "${meta.published_at}"`);
  }
  if (meta.updated_at !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(meta.updated_at)) {
    throw new Error(`${file}: updated_at must be YYYY-MM-DD, got "${meta.updated_at}"`);
  }

  return { meta, body: body.trim() };
}

/**
 * Every entry of a collection, parsed, checked and sorted by file name for
 * stable output. Unpublished entries are included and checked like the rest;
 * callers filter on meta.published. `dir` is for tests. A folder that does not
 * exist yet is an empty collection.
 */
export function readCollection(name, { dir = COLLECTIONS[name].dir } = {}) {
  const rules = COLLECTIONS[name];
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.md'))
    .sort()
    .map((file) => {
      const parsed = parseFrontmatter(readFileSync(join(dir, file), 'utf8'), file, rules);
      const entry = { ...parsed, file: basename(file) };
      const problems = rules.checks.flatMap((check) => check(entry, { dir }) ?? []);
      if (problems.length) throw new Error(`${join(dir, file)}:\n  ${problems.join('\n  ')}`);
      return entry;
    });
}

/**
 * The articles directly in content/crm, which migrations also carry into the
 * database.
 *
 * A shipped migration must not change, so when an article is edited after one,
 * the text that migration carries is kept in AS_OF_DIR/<migration number>/.
 * Pass that number to read the articles as they were then: an article not in
 * that folder had the text of the next folder that holds it, or today's.
 */
export function readPillars(asOf) {
  const later = asOf ? readdirSync(AS_OF_DIR).filter((number) => number >= asOf) : [];
  return readCollection('crm').map(({ meta, body, file }) => {
    const copy = later
      .sort()
      .map((number) => join(AS_OF_DIR, number, file))
      .find((path) => existsSync(path));
    return copy
      ? parseFrontmatter(readFileSync(copy, 'utf8'), file, COLLECTIONS.crm)
      : { meta, body };
  });
}

/**
 * Every article at /news/<slug> that starts as markdown: content/crm and
 * content/crm/grid. Drafts are included; callers filter on meta.published.
 */
export function readArticles() {
  const pillars = readPillars();
  const taken = new Set(pillars.map(({ meta }) => meta.slug));
  const grid = readCollection('grid').map(({ meta, body }) => ({ meta, body }));
  for (const { meta } of grid) {
    if (taken.has(meta.slug)) throw new Error(`grid: slug "${meta.slug}" is already used`);
  }
  return [...pillars, ...grid];
}

/**
 * The published entries of every series, as [{ series, meta, body, download }].
 * Slugs are unique across the whole site: the call to action and the funnel
 * events both look an entry up by slug alone.
 */
export function readSeries({ dirs = {} } = {}) {
  const taken = new Map(readArticles().map(({ meta }) => [meta.slug, 'crm']));
  return SERIES_COLLECTIONS.flatMap((series) =>
    readCollection(series, { dir: dirs[series] })
      .filter(({ meta, file }) => {
        if (taken.has(meta.slug)) {
          throw new Error(`${series}/${file}: slug is already used in ${taken.get(meta.slug)}`);
        }
        taken.set(meta.slug, series);
        return meta.published;
      })
      .map((entry) => ({ series, ...entry, facts: COLLECTIONS[series].facts(entry) }))
  );
}

/**
 * Pulls the "Frequently asked questions" section out of an article body as
 * question/answer pairs, for FAQPage schema.
 *
 * The house convention is a bolded question line followed by the answer
 * paragraph, under an h2 whose text starts with "Frequently asked". Articles
 * without that section simply yield no pairs.
 */
export function extractFaqs(body) {
  // No `m` flag anywhere below: with multiline enabled `$` matches the end of
  // every line, so the lazy captures would stop at the first newline and every
  // article would silently yield zero FAQs. Line anchoring is done with an
  // explicit (?:^|\n) instead.
  const section = body.match(
    /(?:^|\n)##\s+Frequently asked[^\n]*\n([\s\S]*?)(?=\n##\s|\n---\s*\n|$)/i
  );
  if (!section) return [];

  const faqs = [];
  // A question is a whole line wrapped in **, and the answer is everything up
  // to the next such line.
  const pattern = /(?:^|\n)\*\*(.+?)\*\*\s*\n([\s\S]*?)(?=\n\*\*|$)/g;
  let match;

  while ((match = pattern.exec(section[1])) !== null) {
    const question = match[1].trim();
    const answer = match[2].replace(/\s+/g, ' ').trim();
    if (question && answer) faqs.push({ question, answer });
  }

  return faqs;
}
