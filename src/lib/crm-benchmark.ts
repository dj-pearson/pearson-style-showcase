import kit1 from '../../content/benchmarks/kits/crm-capture-kit-1.json';
import { SCORECARD_CHECKS } from '../../supabase/functions/_shared/scorecard.ts';
import { CRM_CAPTURE_PATH } from './crm-paths.ts';

/**
 * The CRM capture benchmark (LEAP-010): the edition file format, its validator
 * and the scoring. The page, scripts/lib/benchmark-page.mjs and
 * scripts/benchmark.mjs all use this file, so keep browser code out of it.
 *
 * An edition holds what the tester saw, item by item. Scores are never typed:
 * scoreCheck() counts them. An edition is published by putting it in
 * content/benchmarks/, and the build fails if it is not ready.
 */

export type Outcome = 'correct' | 'wrong' | 'missing';
/**
 * 'capture': the tool has to write something. 'leave-alone': it has to write
 * nothing. The second kind can only cost a tool, or one that does nothing at
 * all would score points for it.
 */
export type ItemKind = 'capture' | 'leave-alone';

export interface KitItem {
  id: string;
  /** An id from SCORECARD_CHECKS. */
  check: string;
  from: string;
  part: number;
  kind: ItemKind;
  expect: string;
}

export interface Kit {
  id: string;
  /** The calls name dates in the future, so the kit stops working around then. */
  useBefore: string;
  about: string;
  stages: { name: string; entry: string }[];
  contacts: { name: string; company: string; role: string; address: string }[];
  deals: {
    name: string;
    contact: string;
    stage: string;
    amount: string;
    closeDate: string;
    nextStep: string;
  }[];
  calls: { id: string; part: number; title: string; buyer: string; lines: string[][] }[];
  emails: {
    id: string;
    part: number;
    from: string;
    to: string[];
    cc?: string[];
    subject: string;
    body: string;
  }[];
  /** Check id to how this kit tests it. */
  checks: Record<string, string>;
  /** Check id to why this kit can't test it. */
  notTested: Record<string, string>;
  items: KitItem[];
}

export const KITS: Record<string, Kit> = { [kit1.id]: kit1 as unknown as Kit };

export const TERMS_FINDINGS = {
  'no-clause-found': 'No clause about benchmarks or publishing results was found',
  'permission-given': 'The vendor gave written permission',
  restricted: 'The terms restrict benchmarking or publishing results',
} as const;

export interface TestedCheck {
  testedOn: string | null;
  /** Anything done differently from the kit's method. */
  note?: string;
  /** Kit item id to what happened. null until somebody has looked. */
  observations: Record<string, Outcome | null>;
}
export interface UntestedCheck {
  notTested: string;
}

export interface BenchmarkTool {
  id: string;
  name: string;
  tier: string;
  /** What the tier costs, in words, as read on pricingUrl. */
  price: string;
  pricingUrl: string;
  pricingReadOn: string | null;
  /** Which of the tier's capture features were switched on. */
  setup: string;
  terms: {
    urls: string[];
    readOn: string | null;
    finding: keyof typeof TERMS_FINDINGS | null;
    note: string;
  };
  checks: Record<string, TestedCheck | UntestedCheck>;
}

export interface Edition {
  edition: string;
  kit: string;
  tester: string;
  /** True on the test fixture, which can't be published. */
  fixture?: boolean;
  disclosure: { vendorPaid: boolean; vendorReviewed: boolean; relationships: string };
  findings: string[];
  tools: BenchmarkTool[];
}

export const MIN_TOOLS = 3;

const isDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const has = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);
const isUrl = (value: unknown) => isText(value) && /^https:\/\/\S+$/.test(value);

export const isTested = (result: unknown): result is TestedCheck =>
  isObject(result) && 'observations' in result;

const CHECK_IDS = new Set(SCORECARD_CHECKS.map((check) => check.id));

export interface EditionReport {
  /** The file is wrong: a check, item or value that does not exist. */
  errors: string[];
  /** The file is fine as a draft, and these still have to be done. */
  todo: string[];
}

/**
 * Checks an edition file. A draft needs no errors; a published one needs no
 * errors and nothing left to do.
 */
export function checkEdition(raw: unknown, kits: Record<string, Kit> = KITS): EditionReport {
  const errors: string[] = [];
  const todo: string[] = [];
  const report = { errors, todo };
  if (!isObject(raw)) return { errors: ['The file is not a JSON object.'], todo };

  const edition = raw.edition;
  if (!isDate(edition)) todo.push('Set edition to the publication date, as YYYY-MM-DD.');
  const kit = isText(raw.kit) && has(kits, raw.kit) ? kits[raw.kit] : null;
  if (!kit) {
    errors.push(`There is no test kit ${JSON.stringify(raw.kit)}.`);
    return report;
  }
  if (raw.fixture) todo.push('This is a test fixture with made-up results. It can never go live.');
  if (!isText(raw.tester) || !raw.tester.trim()) todo.push('Name the tester.');

  const disclosure = isObject(raw.disclosure) ? raw.disclosure : {};
  // The page states both as facts, so nothing but an explicit false will do.
  if (disclosure.vendorPaid !== false) {
    todo.push('The page says no vendor paid. Set disclosure.vendorPaid to false if that is true.');
  }
  if (disclosure.vendorReviewed !== false) {
    todo.push(
      'The page says no vendor reviewed the results. Set disclosure.vendorReviewed to false if that is true.'
    );
  }
  if (!isText(disclosure.relationships) || !disclosure.relationships.trim()) {
    todo.push(
      'Fill in disclosure.relationships: any partner, affiliate, client or employer link to a tested vendor, or that there is none.'
    );
  }
  if (!Array.isArray(raw.findings) || !raw.findings.every(isText)) {
    errors.push('findings has to be a list of sentences. An empty list is fine.');
  }

  if (!Array.isArray(raw.tools) || !raw.tools.every(isObject)) {
    errors.push('tools has to be a list.');
    return report;
  }
  if (raw.tools.length < MIN_TOOLS) {
    todo.push(`An edition covers at least ${MIN_TOOLS} tools. This one has ${raw.tools.length}.`);
  }
  const seen = new Set<unknown>();
  raw.tools.forEach((tool, index) => {
    const label = isText(tool.name) && tool.name.trim() ? tool.name : `Tool ${index + 1}`;
    if (!isText(tool.id) || !/^[a-z0-9-]+$/.test(tool.id)) {
      errors.push(`${label}: id has to be lowercase letters, numbers and hyphens.`);
    } else if (seen.has(tool.id)) {
      errors.push(`${label}: the id ${tool.id} is used twice.`);
    }
    seen.add(tool.id);
    checkTool(tool, label, kit, isDate(edition) ? edition : null, report);
  });
  return report;
}

function checkTool(
  tool: Record<string, unknown>,
  label: string,
  kit: Kit,
  edition: string | null,
  { errors, todo }: EditionReport
) {
  const date = (value: unknown, what: string) => {
    if (value === null || value === undefined || value === '') todo.push(`${label}: ${what}.`);
    else if (!isDate(value)) errors.push(`${label}: ${value} is not a date like 2027-01-31.`);
    else if (edition && value > edition) {
      errors.push(`${label}: ${value} is after the edition date, ${edition}.`);
    }
  };
  for (const [field, what] of [
    ['name', 'add the name of the tool'],
    ['tier', 'say which tier was tested'],
    ['price', 'say what the tier costs'],
    ['setup', 'say which capture features were switched on'],
  ]) {
    const value = tool[field];
    if (!isText(value) || !value.trim()) todo.push(`${label}: ${what} (${field}).`);
  }
  if (!isUrl(tool.pricingUrl)) todo.push(`${label}: link its pricing page (pricingUrl).`);
  date(tool.pricingReadOn, 'say when the pricing page was read (pricingReadOn)');

  const terms = isObject(tool.terms) ? tool.terms : {};
  if (!Array.isArray(terms.urls) || !terms.urls.length || !terms.urls.every(isUrl)) {
    todo.push(`${label}: link the terms of service that were read (terms.urls).`);
  }
  date(terms.readOn, 'say when the terms were read (terms.readOn)');
  if (terms.finding === null || terms.finding === undefined) {
    todo.push(`${label}: record what the terms say about benchmarks (terms.finding).`);
  } else if (!isText(terms.finding) || !has(TERMS_FINDINGS, terms.finding)) {
    errors.push(`${label}: ${terms.finding} is not one of ${Object.keys(TERMS_FINDINGS)}.`);
  } else if (terms.finding === 'restricted') {
    todo.push(`${label}: its terms restrict benchmarks. Get written permission or take it out.`);
  }

  if (!isObject(tool.checks)) {
    errors.push(`${label}: checks has to be an object.`);
    return;
  }
  const checks = tool.checks;
  for (const [id, result] of Object.entries(checks)) {
    if (!CHECK_IDS.has(id)) {
      errors.push(`${label}: there is no check called ${id}.`);
    } else if (!isTested(result)) {
      const reason = isObject(result) ? result.notTested : undefined;
      if (!isText(reason) || !reason.trim()) {
        errors.push(`${label}, ${id}: needs observations, or notTested with the reason.`);
      }
    } else if (!has(kit.checks, id)) {
      errors.push(`${label}, ${id}: kit ${kit.id} can't test this, so it can't have a result.`);
    } else {
      checkObservations(result, `${label}, ${id}`, id, kit, { errors, todo });
      date(result.testedOn, `say when ${id} was scored (testedOn)`);
      if (isDate(result.testedOn) && result.testedOn >= kit.useBefore) {
        errors.push(`${label}, ${id}: kit ${kit.id} is out of date from ${kit.useBefore}.`);
      }
    }
  }
  for (const id of Object.keys(kit.checks)) {
    if (!has(checks, id)) {
      todo.push(`${label}, ${id}: add the result, or notTested with the reason.`);
    }
  }
  if (!Object.values(checks).some(isTested)) todo.push(`${label}: nothing was tested.`);
}

function checkObservations(
  result: TestedCheck,
  label: string,
  checkId: string,
  kit: Kit,
  { errors, todo }: EditionReport
) {
  if (!isObject(result.observations)) {
    errors.push(`${label}: observations has to be an object.`);
    return;
  }
  const items = kit.items.filter((item) => item.check === checkId);
  for (const id of Object.keys(result.observations)) {
    if (!items.some((item) => item.id === id)) errors.push(`${label}: there is no item ${id}.`);
  }
  // Every item or none, so nobody can leave out the ones a tool got wrong.
  const open = items.filter((item) => (result.observations[item.id] ?? null) === null);
  if (open.length) {
    todo.push(`${label}: nothing recorded yet for ${open.map((item) => item.id).join(', ')}.`);
  }
  for (const item of items) {
    const outcome = result.observations[item.id] ?? null;
    const allowed =
      item.kind === 'capture' ? ['correct', 'wrong', 'missing'] : ['correct', 'wrong'];
    if (outcome !== null && !allowed.includes(outcome)) {
      errors.push(`${label}: ${item.id} is ${JSON.stringify(outcome)}, not ${allowed.join(', ')}.`);
    }
  }
}

export interface CheckScore {
  /** Things the tool had to capture, and how many it got right. */
  expected: number;
  captured: number;
  missing: number;
  /** Things it wrote that were not true, including what it should have left alone. */
  wrong: number;
}

/** null until every item of the check has an outcome. */
export function scoreCheck(result: TestedCheck, checkId: string, kit: Kit): CheckScore | null {
  const score: CheckScore = { expected: 0, captured: 0, missing: 0, wrong: 0 };
  const items = kit.items.filter((item) => item.check === checkId);
  for (const item of items) {
    const outcome = result.observations[item.id] ?? null;
    if (outcome === null) return null;
    if (item.kind === 'capture') score.expected += 1;
    if (item.kind === 'capture' && outcome === 'correct') score.captured += 1;
    if (outcome === 'missing') score.missing += 1;
    if (outcome === 'wrong') score.wrong += 1;
  }
  return items.length ? score : null;
}

/** "9 of 12" and "2 wrong, 1 missing". */
export const scoreText = ({ captured, expected }: CheckScore) => `${captured} of ${expected}`;
export const scoreDetail = ({ wrong, missing }: CheckScore) => `${wrong} wrong, ${missing} missing`;

export interface CellView {
  toolId: string;
  score: CheckScore | null;
  testedOn: string | null;
  /** The method note of a tested check, or why it was not tested. */
  note: string;
}
export interface CheckView {
  id: string;
  name: string;
  group: string;
  cells: CellView[];
}
export interface BenchmarkView {
  edition: Edition;
  kit: Kit;
  checks: CheckView[];
}

/** Every check in the scorecard, each with a score or "not tested" for every tool. */
export function benchmarkView(edition: Edition, kits: Record<string, Kit> = KITS): BenchmarkView {
  const kit = kits[edition.kit];
  const checks = SCORECARD_CHECKS.map(({ id, name, group }) => ({
    id,
    name,
    group,
    cells: edition.tools.map((tool): CellView => {
      const result = tool.checks[id];
      const score = isTested(result) ? scoreCheck(result, id, kit) : null;
      if (!score || !isTested(result)) {
        const given = result && !isTested(result) ? result.notTested : '';
        const reason = given || kit.notTested[id] || 'No result was recorded.';
        return { toolId: tool.id, score: null, testedOn: null, note: reason };
      }
      return {
        toolId: tool.id,
        score,
        testedOn: result.testedOn,
        note: [kit.checks[id], result.note?.trim()].filter(Boolean).join(' '),
      };
    }),
  }));
  return { edition, kit, checks };
}

const isReady = (raw: unknown): raw is Edition => {
  const { errors, todo } = checkEdition(raw);
  return errors.length + todo.length === 0;
};

/** The editions that may be shown, newest first. */
export const readyEditions = (files: readonly unknown[]): Edition[] =>
  files.filter(isReady).sort((a, b) => b.edition.localeCompare(a.edition));

export const benchmarkDataPath = (edition: string) => `${CRM_CAPTURE_PATH}-${edition}.json`;

/** What the download holds: the raw observations, the kit, and the counted scores. */
export function benchmarkDownload(edition: Edition) {
  const { kit, checks } = benchmarkView(edition);
  return {
    ...edition,
    scores: checks.flatMap((check) =>
      check.cells.map(({ toolId, score, testedOn, note }) => ({
        tool: toolId,
        check: check.id,
        ...(score ? { testedOn, method: note, ...score } : { notTested: note }),
      }))
    ),
    testKit: kit,
  };
}

// --- copy, shared by the page and the prerendered HTML -----------------------

/** The CTA id on the audit link, so a lead from this page can be counted. */
export const BENCHMARK_CTA = { id: 'crm-capture-benchmark', category: 'AI CRM Automation' };

export const longDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });

const list = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

export function benchmarkMeta({ edition }: BenchmarkView) {
  const names = list(edition.tools.map((tool) => tool.name));
  return {
    title: 'CRM Capture Benchmark: What AI CRMs Get Right | Dan Pearson',
    heading: 'What AI CRMs log correctly, and what they get wrong',
    description: `${names} were given the same made-up calls and emails. See how much each one logged correctly, how much it got wrong, and what was not tested.`,
    intro: `${names} were given the same made-up sales calls and emails. This counts what each one put in the CRM correctly, what it left out and what it got wrong.`,
  };
}

/** The methodology, as headed paragraphs. Every statement about an edition comes from its file. */
export function methodology({ edition, kit }: BenchmarkView) {
  const captures = kit.items.filter((item) => item.kind === 'capture').length;
  return [
    {
      heading: 'Who paid for it',
      text: `No vendor paid for this test, and no vendor reviewed the results before they were published. ${edition.disclosure.relationships}`,
    },
    {
      heading: 'What was tested',
      text: `${kit.calls.length} scripted calls and ${kit.emails.length} emails about four made-up deals, the same for every tool. ${captures} things should have been captured, and ${kit.items.length - captures} should have been left alone. The tools ran with the capture features their tier includes and no custom workflows or scripts.`,
    },
    {
      heading: 'How a score is counted',
      text: '"9 of 12" means there were twelve things to capture and nine were right. Missing means nothing was written. Wrong means something untrue was written, including a change to a record that should have been left alone. A tool gets no credit for leaving things alone, so doing nothing scores nothing. There is no overall score, because the checks measure different things.',
    },
    {
      heading: 'What this can and cannot tell you',
      text: `One person, ${edition.tester}, ran it once and scored it by hand. A gap of one or two items means little, and a second run could differ. The calls were short, clear and in English. "Not tested" means there is no result; it is not a low score.`,
    },
  ];
}

const testDates = ({ checks }: BenchmarkView) =>
  checks
    .flatMap((check) => check.cells.map((cell) => cell.testedOn))
    .filter((date): date is string => date !== null)
    .sort();

/** schema.org Dataset, without the creator, which each caller links its own way. */
export function benchmarkDataset(view: BenchmarkView, site = 'https://danpearson.net') {
  const { edition } = view;
  const url = `${site}${CRM_CAPTURE_PATH}`;
  const dates = testDates(view);
  return {
    '@id': `${url}#dataset`,
    name: `CRM capture benchmark, ${edition.edition} edition`,
    description: benchmarkMeta(view).description,
    url,
    version: edition.edition,
    datePublished: edition.edition,
    temporalCoverage: `${dates[0]}/${dates[dates.length - 1]}`,
    isAccessibleForFree: true,
    inLanguage: 'en',
    keywords: ['AI CRM', 'CRM data capture', 'call logging', 'email sync'],
    measurementTechnique:
      'Scripted calls and emails with a known correct CRM record, scored by hand item by item',
    variableMeasured: view.checks
      .filter((check) => check.cells.some((cell) => cell.score))
      .map((check) => ({
        '@type': 'PropertyValue',
        propertyID: check.id,
        name: check.name,
        description: view.kit.checks[check.id],
      })),
    distribution: [
      {
        '@type': 'DataDownload',
        encodingFormat: 'application/json',
        contentUrl: `${site}${benchmarkDataPath(edition.edition)}`,
      },
    ],
  };
}
