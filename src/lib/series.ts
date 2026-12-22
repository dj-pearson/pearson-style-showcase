/**
 * The content series that have their own section of the site. The React pages
 * and scripts/lib/series-pages.mjs both read this, so the head and heading a
 * crawler gets are the ones React draws.
 *
 * An empty series still has an index page, but it is noindexed and nothing
 * links to it: see listedSeries.
 *
 * Keep this file free of imports: the build scripts load it on its own.
 */

export interface SeriesConfig {
  /** Also the path segment and the folder under content/. */
  id: string;
  path: string;
  /** Breadcrumb and link text. */
  name: string;
  /** articleSection in the schema, and the badge over the title. */
  section: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  empty: string;
  /** The link under an entry, back to the index. */
  back: string;
}

export const SERIES = {
  teardowns: {
    id: 'teardowns',
    path: '/teardowns',
    name: 'Teardowns',
    section: 'CRM Teardown',
    title: 'CRM Workflow Teardowns You Can Import | Dan Pearson',
    description:
      'One CRM workflow at a time, automated from trigger to write-back, with the reasoning behind each step and the export to load into your own account.',
    h1: 'CRM workflow teardowns',
    intro:
      'One workflow at a time, from trigger to write-back, with the reasoning behind each step and the export to load into your own account.',
    empty: 'The first teardown is not published yet.',
    back: 'All teardowns',
  },
  'field-notes': {
    id: 'field-notes',
    path: '/field-notes',
    name: 'Field notes',
    section: 'Field Note',
    title: 'Sales Field Notes from a Quota Carrier | Dan Pearson',
    description:
      'Short accounts from fifteen years of carrying a quota, each tied to the CRM automation problem it explains: what reps will do in a CRM, and what they will not.',
    h1: 'Field notes',
    intro:
      'Short accounts from fifteen years of carrying a quota, each tied to the CRM automation problem it explains.',
    empty: 'No field notes are published yet.',
    back: 'All field notes',
  },
} as const satisfies Record<string, SeriesConfig>;

export type SeriesId = keyof typeof SERIES;

export const seriesEntryPath = (series: SeriesId, slug: string): string =>
  `${SERIES[series].path}/${slug}`;

/** The series with something to read. Only these are linked or indexed. */
export function listedSeries<T extends { series: string }>(
  entries: readonly T[]
): Array<{ config: SeriesConfig; entries: T[] }> {
  return Object.values(SERIES)
    .map((config: SeriesConfig) => ({
      config,
      entries: entries.filter((entry) => entry.series === config.id),
    }))
    .filter((group) => group.entries.length > 0);
}

/** The fact list under an entry's title, shared with the prerendered copy. */
export const SERIES_FACTS = {
  list: 'divide-y divide-border border-y border-border text-base',
  row: 'grid gap-1 py-3 sm:grid-cols-[10rem_1fr] sm:gap-6',
  label: 'font-semibold',
} as const;

/** "9 KB". A download says how big it is before it starts. */
export const formatBytes = (bytes: number): string =>
  bytes < 1024 ? `${bytes} bytes` : `${Math.round(bytes / 1024)} KB`;
