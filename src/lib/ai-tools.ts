import { CRM_OPTIONS } from '@/lib/crm-automation';
import { SCORECARD_QUESTIONS, type ScorecardQuestion } from '@/lib/scorecard';
import { generateSlug } from '@/lib/seo';

/**
 * What /ai-tools and a tool's page may show. publicTool() is the only way from
 * an ai_tools row to either page, to the prerendered HTML and to the JSON-LD.
 *
 * Its rules:
 *   - a tool nobody reviewed has no checks at all, and the pages say
 *     "Not reviewed"; it is never shown as addressing zero
 *   - an id that is not one of the twelve checks is dropped
 *   - a row nobody sorted (crm_relevance is NULL, or the column is not there
 *     yet) is not part of the CRM directory
 *
 * scripts/prerender.mjs bundles this file: keep it free of browser code.
 */

export const CRM_RELEVANCE = ['core', 'adjacent', 'none'] as const;
export type CrmRelevance = (typeof CRM_RELEVANCE)[number];

/** How a tool is sorted. Shown on the page, so the owner and the reader use one rule. */
export const RELEVANCE_TEXT: Record<CrmRelevance, { label: string; rule: string }> = {
  core: { label: 'Core', rule: 'Its job is getting records into the CRM or keeping them right.' },
  adjacent: { label: 'Adjacent', rule: 'It does another sales job and connects to the CRM.' },
  none: { label: 'Not a CRM tool', rule: 'It has nothing to do with a CRM.' },
};

type Crm = (typeof CRM_OPTIONS)[number]['value'];

/** An ai_tools row as the API returns it. The columns from 20261221001501 may be absent. */
export interface AIToolRow {
  id: string;
  title: string;
  description: string;
  category: string;
  features?: string[] | null;
  pricing?: string | null;
  complexity?: string | null;
  link?: string | null;
  updated_at?: string | null;
  slug?: string | null;
  crm_relevance?: string | null;
  integrates_with?: string[] | null;
  capture_checks?: string[] | null;
  reviewed_at?: string | null;
  review_note?: string | null;
  source_url?: string | null;
  source_checked_on?: string | null;
}

export interface ToolReview {
  /** YYYY-MM-DD */
  on: string;
  note: string;
  /** SCORECARD_CHECKS ids. Empty means the tool addresses none of the twelve. */
  checks: string[];
}

export interface ToolView {
  id: string;
  /** Null when the tool has no page of its own. */
  slug: string | null;
  title: string;
  description: string;
  category: string;
  features: string[];
  pricing: string | null;
  level: string | null;
  link: string | null;
  /** The link carries the owner's referral code, so it is labelled. */
  referral: boolean;
  /** Null: nobody has sorted it yet. */
  relevance: CrmRelevance | null;
  crms: Crm[];
  /** Null: not reviewed. */
  review: ToolReview | null;
  source: { url: string; checkedOn: string } | null;
  updatedAt: string | null;
}

export const AI_TOOLS_PATH = '/ai-tools';
export const AI_TOOLS_PRERENDER_KEY = 'ai-tools';
export const toolPath = (slug: string) => `${AI_TOOLS_PATH}/${slug}`;
export const toolPrerenderKey = (slug: string) => `ai-tool:${slug}`;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}/;

const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(clean).filter(Boolean) : [];
const https = (value: unknown) => (/^https:\/\//.test(clean(value)) ? clean(value) : null);

export const isCheckId = (id: string): boolean =>
  SCORECARD_QUESTIONS.some((check) => check.id === id);

/** "replit.com/refer/name", "lovable.dev/invite/id", "?ref=name". */
export const isReferralLink = (url: string): boolean =>
  /\/(?:refer|referral|invite)\/|[?&](?:ref|via|fpr|aff|affiliate)=/i.test(url);

export function publicTool(row: AIToolRow): ToolView {
  const slug = clean(row.slug);
  const link = https(row.link);
  const sourceUrl = https(row.source_url);
  const note = clean(row.review_note);
  const reviewed = DATE.exec(clean(row.reviewed_at));
  const sourceDate = DATE.exec(clean(row.source_checked_on));
  const crms = list(row.integrates_with);
  const checks = list(row.capture_checks);
  return {
    id: row.id,
    slug: SLUG.test(slug) ? slug : null,
    title: clean(row.title),
    description: clean(row.description),
    category: clean(row.category),
    features: list(row.features),
    pricing: clean(row.pricing) || null,
    level: clean(row.complexity) || null,
    link,
    referral: link !== null && isReferralLink(link),
    relevance: CRM_RELEVANCE.find((known) => known === row.crm_relevance) ?? null,
    crms: CRM_OPTIONS.map(({ value }) => value).filter((value) => crms.includes(value)),
    review:
      reviewed && note
        ? {
            on: reviewed[0],
            note,
            // In the published order of the checks, whatever order they were ticked in.
            checks: SCORECARD_QUESTIONS.map(({ id }) => id).filter((id) => checks.includes(id)),
          }
        : null,
    source: sourceUrl && sourceDate ? { url: sourceUrl, checkedOn: sourceDate[0] } : null,
    updatedAt: row.updated_at ?? null,
  };
}

export const reviewedChecks = (review: ToolReview): ScorecardQuestion[] =>
  SCORECARD_QUESTIONS.filter(({ id }) => review.checks.includes(id));

export const reviewSummary = (review: ToolReview | null): string =>
  review
    ? `Addresses ${review.checks.length} of the ${SCORECARD_QUESTIONS.length} checks`
    : 'Not reviewed';

/** "HubSpot, Salesforce, other CRMs", or null when no CRM is recorded. */
export const crmNames = (tool: Pick<ToolView, 'crms'>): string | null =>
  tool.crms
    .map((crm) =>
      crm === 'other' ? 'other CRMs' : CRM_OPTIONS.find(({ value }) => value === crm)!.label
    )
    .join(', ') || null;

/** 2026-12-22 as "December 22, 2026", the same in every time zone. */
export const longDate = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });

/**
 * The tool's entry in the capture benchmark (LEAP-010), or null when it has
 * none. The benchmark is not published yet, so nothing has. When
 * /benchmarks/crm-capture ships, look the slug up in its result file here:
 * the tool page and the prerendered page both read this and need no change.
 */
export function benchmarkEntry(_slug: string): { href: string; label: string } | null {
  return null;
}

// --- the list page ----------------------------------------------------------

export interface ToolList {
  /** False until one core or adjacent tool is live: the page is then the old general list. */
  isDirectory: boolean;
  /** The CRM directory, by name so the order favours nobody. */
  directory: ToolView[];
  /** Live tools nobody has sorted. Tools marked none are in neither list. */
  unsorted: ToolView[];
}

export function toolList(tools: readonly ToolView[]): ToolList {
  const byTitle = [...tools].sort((a, b) => a.title.localeCompare(b.title, 'en'));
  const directory = byTitle.filter(
    ({ relevance }) => relevance === 'core' || relevance === 'adjacent'
  );
  return {
    isDirectory: directory.length > 0,
    directory,
    unsorted: byTitle.filter(({ relevance }) => relevance === null),
  };
}

/** The CRMs worth a filter button: named ones that at least one tool connects to. */
export const crmFilters = (tools: readonly ToolView[]) =>
  CRM_OPTIONS.filter(
    ({ value }) => value !== 'other' && tools.some(({ crms }) => crms.includes(value))
  );

export const filterByCrm = (tools: readonly ToolView[], crm: string | null): ToolView[] =>
  crm ? tools.filter(({ crms }) => crms.some((value) => value === crm)) : [...tools];

const DIRECTORY_COPY = {
  title: 'CRM and Sales-Stack Tool Directory | Dan Pearson',
  description:
    'Tools that connect to HubSpot, Salesforce, Pipedrive and other CRMs. Each shows which of 12 CRM audit checks it addresses, or that it is not reviewed yet.',
  heading: 'CRM and sales-stack tools',
  intro:
    'Tools that connect to a CRM. Each one shows which of my twelve audit checks it addresses, or says that I have not reviewed it.',
  listName: 'CRM and sales-stack tools',
  llmsNote:
    'tools that connect to HubSpot, Salesforce, Pipedrive and other CRMs, with which of the 12 audit checks each reviewed tool addresses.',
};

const GENERAL_COPY: typeof DIRECTORY_COPY = {
  title: 'AI Tools List | Dan Pearson',
  description:
    'An older list of general AI tools for writing, development, image work and automation. None of them has been reviewed here.',
  heading: 'AI tools',
  intro:
    'An older list of general AI tools, in alphabetical order. None of them has been reviewed, so being listed is not a recommendation.',
  listName: 'General AI tools',
  llmsNote: 'an older list of general AI tools, none of them reviewed.',
};

export const toolListCopy = ({ isDirectory }: Pick<ToolList, 'isDirectory'>) =>
  isDirectory ? DIRECTORY_COPY : GENERAL_COPY;

/** The tools the page shows without opening anything, which is what the ItemList names. */
export const shownTools = (tools: ToolList, crm: string | null = null): ToolView[] =>
  tools.isDirectory ? filterByCrm(tools.directory, crm) : tools.unsorted;

/** ItemList entries. A tool without a page is named and not linked. */
export const toolListItems = (tools: readonly ToolView[], site = 'https://danpearson.net') =>
  tools.map((tool) => ({
    name: tool.title,
    ...(tool.relevance ? { description: tool.description } : {}),
    ...(tool.slug && tool.relevance ? { url: `${site}${toolPath(tool.slug)}` } : {}),
  }));

// --- a tool's page ----------------------------------------------------------

/**
 * A sorted tool with a slug has a page. Only a reviewed CRM tool's page is
 * indexed: without a review it repeats what the vendor says.
 */
export const hasToolPage = (tool: ToolView): tool is ToolView & { slug: string } =>
  tool.slug !== null && tool.relevance !== null;

export const isToolIndexed = (tool: ToolView): boolean =>
  hasToolPage(tool) && tool.relevance !== 'none' && tool.review !== null;

export function toolMeta(tool: ToolView, site = 'https://danpearson.net') {
  return {
    title: `${tool.title}${tool.review ? ' Against 12 CRM Checks' : ''} | CRM Tools | Dan Pearson`,
    description: `${reviewSummary(tool.review)}. ${tool.description}`,
    url: `${site}${toolPath(tool.slug ?? '')}`,
  };
}

/** The facts list, without the ones nobody recorded. */
export const toolFacts = (tool: ToolView): { term: string; value: string }[] =>
  [
    { term: 'Connects to', value: crmNames(tool) },
    { term: 'Category', value: tool.category },
    { term: 'Pricing', value: tool.pricing },
    { term: 'Skill level', value: tool.level },
    { term: 'Features', value: tool.features.join(', ') || null },
  ].filter((fact): fact is { term: string; value: string } => Boolean(fact.value));

// --- what the admin form stores ---------------------------------------------

/** The columns from migration 20261221001501, as the form holds them. */
export type DirectoryColumns = Pick<
  AIToolRow,
  | 'slug'
  | 'crm_relevance'
  | 'integrates_with'
  | 'capture_checks'
  | 'reviewed_at'
  | 'review_note'
  | 'source_url'
  | 'source_checked_on'
>;

/** The columns to store, or what to fix first. The table's CHECKs refuse the same rows. */
export function directoryColumns(
  form: DirectoryColumns,
  title: string
): { values: DirectoryColumns } | { problem: string } {
  const relevance = CRM_RELEVANCE.find((known) => known === form.crm_relevance) ?? null;
  const slug = clean(form.slug) || (relevance ? generateSlug(title) : '');
  const checks = list(form.capture_checks);
  const reviewedAt = clean(form.reviewed_at);
  const note = clean(form.review_note);
  const sourceUrl = clean(form.source_url);
  const sourceDate = clean(form.source_checked_on);

  if (slug && !SLUG.test(slug)) {
    return { problem: 'The page address can only hold lowercase letters, numbers and hyphens.' };
  }
  const unknown = checks.filter((id) => !isCheckId(id));
  if (unknown.length) return { problem: `Not one of the twelve checks: ${unknown.join(', ')}.` };
  if (Boolean(reviewedAt) !== Boolean(note)) {
    return { problem: 'A review needs both its date and how you reviewed the tool.' };
  }
  if (checks.length && !reviewedAt) {
    return { problem: 'Add the review date and how you reviewed it before ticking checks.' };
  }
  if (reviewedAt && relevance !== 'core' && relevance !== 'adjacent') {
    return { problem: 'Mark the tool core or adjacent before recording a review.' };
  }
  if (Boolean(sourceUrl) !== Boolean(sourceDate)) {
    return { problem: 'A source needs both the page and the date you read it.' };
  }
  if (sourceUrl && !https(sourceUrl)) {
    return { problem: 'The source page must start with https://.' };
  }
  return {
    values: {
      slug: slug || null,
      crm_relevance: relevance,
      integrates_with: CRM_OPTIONS.map(({ value }) => value as string).filter((value) =>
        list(form.integrates_with).includes(value)
      ),
      capture_checks: checks,
      reviewed_at: reviewedAt || null,
      review_note: note || null,
      source_url: sourceUrl || null,
      source_checked_on: sourceDate || null,
    },
  };
}
