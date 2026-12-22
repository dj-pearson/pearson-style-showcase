import { PIPELINE_AUTOMATION_LADDER } from '@/lib/crm-automation';

/**
 * What a case study may show. publicCaseStudy() is the only way from a
 * database row to a page: the case study page, the homepage section, the
 * prerendered HTML and the JSON-LD all take its output and never the row.
 *
 * Its rules:
 *   - a metric without provenance is dropped
 *   - a metric with no value reads "Unmeasured", never 0
 *   - the client's name is used only when client_named is true
 *   - the old free-text `results` lines have no source, so they are not read
 *
 * scripts/prerender.mjs bundles this file: keep it free of browser code.
 */

export const METRIC_LABELS = ['measured', 'floor', 'unmeasured'] as const;
export type MetricLabel = (typeof METRIC_LABELS)[number];

/** One entry of case_studies.metrics. */
export interface CaseStudyMetric {
  name: string;
  value: number | null;
  unit: string;
  period: string;
  label: MetricLabel;
  provenance: string;
}

/** A case_studies row as the API returns it. Columns added by 20261221001101 may be absent. */
export interface CaseStudyRow {
  id: string;
  title: string;
  category?: string | null;
  description: string;
  challenge?: string | null;
  solution?: string | null;
  technologies?: string[] | null;
  link?: string | null;
  slug?: string | null;
  vertical?: string | null;
  ladder_rung_before?: number | null;
  ladder_rung_after?: number | null;
  client_named?: boolean | null;
  client_name?: string | null;
  client_descriptor?: string | null;
  metrics?: unknown;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface Vertical {
  id: string;
  label: string;
  /** The article about this vertical, linked from the case study and back. */
  article?: { slug: string; title: string };
}

export const VERTICALS: readonly Vertical[] = [
  {
    id: 'construction',
    label: 'Construction and contracting',
    article: {
      slug: 'crm-automation-for-construction-companies',
      title: 'CRM Automation for Construction Companies',
    },
  },
  {
    id: 'real-estate',
    label: 'Real estate',
    article: {
      slug: 'crm-automation-for-real-estate-teams',
      title: 'CRM Automation for Real Estate Teams',
    },
  },
  { id: 'other', label: 'Another industry' },
];

export interface MetricView {
  name: string;
  /** The figure as text: "14 hours", "At least 40 calls" or "Unmeasured". */
  display: string;
  label: MetricLabel;
  period: string;
  provenance: string;
}

export interface RungView {
  rung: number;
  name: string;
}

export interface CaseStudyView {
  id: string;
  slug: string | null;
  title: string;
  category: string;
  description: string;
  challenge: string | null;
  solution: string | null;
  technologies: string[];
  link: string | null;
  /** The client's name if they agreed to it, otherwise the description of them. */
  client: string | null;
  vertical: Vertical | null;
  rungBefore: RungView | null;
  rungAfter: RungView | null;
  metrics: MetricView[];
  createdAt: string | null;
  updatedAt: string | null;
}

const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const caseStudyPath = (slug: string) => `/case-studies/${slug}`;
export const caseStudyPrerenderKey = (slug: string) => `case-study:${slug}`;

function withUnit(value: number, unit: string): string {
  const figure = value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (unit === '$') return `$${figure}`;
  return unit === '%' ? `${figure}%` : `${figure} ${unit}`;
}

/** A metric as it may be shown, or null when it may not be. */
export function publicMetric(raw: unknown): MetricView | null {
  if (!raw || typeof raw !== 'object') return null;
  const metric = raw as Record<string, unknown>;
  const name = clean(metric.name);
  const provenance = clean(metric.provenance);
  const unit = clean(metric.unit);
  const period = clean(metric.period);
  const label = METRIC_LABELS.find((known) => known === metric.label);
  if (!name || !provenance || !label) return null;

  if (label === 'unmeasured' || metric.value === null || metric.value === undefined) {
    return { name, display: 'Unmeasured', label: 'unmeasured', period, provenance };
  }
  // A figure nobody can read (no unit, no period) is not evidence either.
  if (typeof metric.value !== 'number' || !Number.isFinite(metric.value) || !unit || !period) {
    return null;
  }
  const figure = withUnit(metric.value, unit);
  return {
    name,
    display: label === 'floor' ? `At least ${figure}` : figure,
    label,
    period,
    provenance,
  };
}

function rungView(value: unknown): RungView | null {
  const rung = PIPELINE_AUTOMATION_LADDER.find((entry) => entry.rung === value);
  return rung ? { rung: rung.rung, name: rung.name } : null;
}

export function publicCaseStudy(row: CaseStudyRow): CaseStudyView {
  const named = row.client_named === true && clean(row.client_name) !== '';
  const slug = clean(row.slug);
  const link = clean(row.link);
  return {
    id: row.id,
    slug: SLUG.test(slug) ? slug : null,
    title: clean(row.title),
    category: clean(row.category),
    description: clean(row.description),
    challenge: clean(row.challenge) || null,
    solution: clean(row.solution) || null,
    technologies: Array.isArray(row.technologies)
      ? row.technologies.map(clean).filter(Boolean)
      : [],
    // A link to the client's own site names them.
    link: named && /^https:\/\//.test(link) ? link : null,
    client: (named ? clean(row.client_name) : clean(row.client_descriptor)) || null,
    vertical: VERTICALS.find((entry) => entry.id === row.vertical) ?? null,
    rungBefore: rungView(row.ladder_rung_before),
    rungAfter: rungView(row.ladder_rung_after),
    metrics: (Array.isArray(row.metrics) ? row.metrics : [])
      .map(publicMetric)
      .filter((metric): metric is MetricView => metric !== null),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

/** The published case studies that have a page about this article's vertical. */
export const caseStudiesForArticle = (studies: readonly CaseStudyView[], articleSlug: string) =>
  studies.filter((study) => study.slug && study.vertical?.article?.slug === articleSlug);

export const isVerticalArticle = (articleSlug: string): boolean =>
  VERTICALS.some((vertical) => vertical.article?.slug === articleSlug);

/** Title, description and Article JSON-LD fields, shared by the page and the prerenderer. */
export function caseStudyMeta(study: CaseStudyView, site = 'https://danpearson.net') {
  const url = `${site}${caseStudyPath(study.slug ?? '')}`;
  return {
    title: `${study.title} | Case study | Dan Pearson`,
    description: study.description,
    url,
    article: {
      headline: study.title,
      description: study.description,
      url,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
      datePublished: study.createdAt ?? undefined,
      dateModified: study.updatedAt ?? study.createdAt ?? undefined,
      articleSection: 'Case studies',
      ...(study.technologies.length ? { keywords: study.technologies.join(', ') } : {}),
    },
  };
}

// --- what the admin form checks before publishing ---------------------------

const CLAIM = /\$\s?\d[\d,.]*\s?[kmb]?\b\+?|\d[\d,.]*\s?(?:%|percent\b|x\b|[km]?\+)/gi;

const claimUnit = (text: string) => (/%|percent/i.test(text) ? '%' : text.includes('$') ? '$' : '');

/** Outcome-style figures in prose ("40%", "$50k+", "3x") that no sourced metric carries. */
export function unsourcedFigures(prose: string, metrics: readonly unknown[]): string[] {
  const sourced = metrics.filter((metric) => {
    const view = publicMetric(metric);
    return view !== null && view.label !== 'unmeasured';
  }) as CaseStudyMetric[];
  const found = (prose.match(CLAIM) ?? []).map((text) => text.trim());
  return [...new Set(found)].filter((text) => {
    const suffix = /\d\s?([kmb])/i.exec(text)?.[1].toLowerCase() ?? '';
    const scale = { k: 1e3, m: 1e6, b: 1e9 }[suffix] ?? 1;
    const value = parseFloat(text.replace(/[^\d.]/g, '')) * scale;
    const unit = claimUnit(text);
    // 40 calls does not back a claim of 40%.
    return !sourced.some(
      (metric) => metric.value === value && (unit === '' || metric.unit.trim() === unit)
    );
  });
}

/**
 * Why this row can't be published yet, in words for the admin form.
 * `privateName` is the client's name as typed into the form; it is compared
 * with the prose and not stored unless the client agreed to be named.
 */
export function publishProblems(row: CaseStudyRow, privateName = ''): string[] {
  const problems: string[] = [];
  const view = publicCaseStudy(row);
  const metrics = Array.isArray(row.metrics) ? row.metrics : [];
  const prose = [
    row.title,
    row.description,
    row.challenge,
    row.solution,
    row.client_named ? '' : row.client_descriptor,
  ]
    .map(clean)
    .join('\n');

  if (!view.slug) problems.push('Add a URL slug: lowercase letters, numbers and hyphens.');
  if (!view.vertical) problems.push('Pick a vertical.');
  if (!view.client) {
    problems.push(
      row.client_named
        ? "Add the client's name."
        : "Describe the client without naming them, like 'a 30-person HVAC company'."
    );
  }
  metrics.forEach((metric, index) => {
    if (!publicMetric(metric)) {
      const name = clean((metric as CaseStudyMetric)?.name) || `Metric ${index + 1}`;
      problems.push(
        `${name} would not show. It needs a name and provenance, and a figure needs a unit and a period.`
      );
    }
  });
  const name = clean(privateName);
  if (!row.client_named && name && prose.toLowerCase().includes(name.toLowerCase())) {
    problems.push(`The text names ${name}, who has not agreed to be named.`);
  }
  const figures = unsourcedFigures(prose, metrics);
  if (figures.length) {
    problems.push(
      `The text claims ${figures.join(', ')} with no metric behind it. Add a sourced metric or take it out.`
    );
  }
  return problems;
}
