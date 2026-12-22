import { describe, expect, it, vi } from 'vitest';
import * as driftReport from '@/lib/agent-drift-report';
import * as supervision from '@/lib/agent-supervision';
import * as automationStack from '@/lib/automation-stack';
import * as caseStudies from '@/lib/case-studies';
import * as crm from '@/lib/crm-automation';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import * as pages from '../lib/proof-pages.mjs';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import { buildLlmsTxt, buildSitemap } from '../lib/index-files.mjs';

const site = 'https://danpearson.net';
const lib = { ...caseStudies, ...automationStack, ...supervision, ...driftReport };
const ctx = {
  site,
  image: { url: `${site}/og-default.png` },
  person: { '@type': 'Person' },
  breadcrumb: (trail: unknown[]) => ({ '@type': 'BreadcrumbList', trail }),
  lib,
  dataUpdatedAt: 5,
};
const metric = {
  name: 'Calls logged',
  value: 40,
  unit: 'calls',
  period: 'March 2026',
  label: 'measured',
  provenance: 'CRM export <1 April>',
};
const row = {
  id: 'c1',
  slug: 'call-capture',
  title: 'Call capture',
  description: 'What was built',
  results: ['40% growth'],
  vertical: 'construction',
  client_named: false,
  client_name: 'Acme Heating',
  client_descriptor: 'a 30-person HVAC company',
  metrics: [
    metric,
    { ...metric, name: 'Hours saved', value: 0, label: 'unmeasured' },
    { ...metric, name: 'Win rate', value: 77, provenance: '' },
  ],
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-02T00:00:00Z',
};
const respond = (body: unknown, ok = true) =>
  vi.fn(async (_url: string) => ({ ok, status: ok ? 200 : 500, json: async () => body }));
const load = (fetchImpl: unknown, creds: object = { url: 'https://db.test/', key: 'k' }) =>
  pages.fetchCaseStudies({ publicCaseStudy: caseStudies.publicCaseStudy, fetchImpl, ...creds });

describe('fetchCaseStudies', () => {
  it('asks for published rows only and skips rows without a slug', async () => {
    const fetchImpl = respond([row, { ...row, id: 'c2', slug: null }]);
    const studies = await load(fetchImpl);
    expect(fetchImpl.mock.calls[0][0]).toContain('status=eq.published');
    expect(studies.map((study: { id: string }) => study.id)).toEqual(['c1']);
  });

  it('is empty without credentials and throws on a failed read with them', async () => {
    const fetchImpl = respond([]);
    expect(await load(fetchImpl, { url: '', key: '' })).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(load(respond({}, false))).rejects.toThrow('HTTP 500');
    await expect(load(respond({}))).rejects.toThrow('not an array');
  });
});

describe('caseStudyPage', () => {
  const page = pages.caseStudyPage(caseStudies.publicCaseStudy(row), ctx);

  it('writes the figures, their labels and their sources', () => {
    expect(page.path).toBe('/case-studies/call-capture');
    expect(page.content).toContain('40 calls (measured; March 2026)');
    expect(page.content).toContain('Source: CRM export &lt;1 April&gt;');
    expect(page.content).toContain('Unmeasured (unmeasured; March 2026)');
    expect(page.content).toContain('/news/crm-automation-for-construction-companies');
    expect(page.schemas[0]).toMatchObject({ '@type': 'Article', headline: 'Call capture' });
  });

  it('leaks nothing the rules hold back, embedded data included', () => {
    expect(JSON.stringify(page)).not.toMatch(/Acme|Win rate|40% growth/);
    expect(page.prerenderData.key).toBe('case-study:call-capture');
  });

  it('is linked from its vertical article only', () => {
    const views = [caseStudies.publicCaseStudy(row)];
    expect(pages.caseStudyLinks(views, 'crm-automation-for-construction-companies', lib)).toContain(
      'href="/case-studies/call-capture"'
    );
    expect(pages.caseStudyLinks(views, 'crm-automation-for-real-estate-teams', lib)).toBe('');
  });
});

describe('automationStackPage and the index files', () => {
  const files = (list: unknown[]) => {
    const llms = buildLlmsTxt({
      site,
      author: 'Dan Pearson',
      positioning: 'p',
      thesis: 't',
      crmArticles: [],
      dbArticles: [],
      newsCategory: 'AI News',
      pages: list,
    });
    return `${buildSitemap(list, { site }).xml}\n${llms}`;
  };

  it('keeps the draft noindexed and out of the sitemap', () => {
    const page = pages.automationStackPage(ctx);
    expect(page.noIndex).toBe(true);
    expect(page.content).toContain('Draft.');
    expect(files([page])).not.toContain('automation-stack');
  });

  it('indexes and lists it once published', () => {
    const page = pages.automationStackPage(ctx, true);
    expect(page.noIndex).toBe(false);
    expect(page.content).not.toContain('Draft.');
    expect(files([page])).toContain(`${site}/automation-stack`);
  });

  it('lists case studies only when there are some', () => {
    expect(files([])).not.toContain('Case studies');
    const listed = files([pages.caseStudyPage(caseStudies.publicCaseStudy(row), ctx)]);
    expect(listed).toContain('## Case studies');
    expect(listed.match(/\/case-studies\/call-capture/g)).toHaveLength(2);
  });
});

describe('agentSupervisionPages', () => {
  it('writes nothing while the offer is off', () => {
    expect(crm.AGENT_SUPERVISION_OFFERED).toBe(false);
    expect(pages.agentSupervisionPages(ctx, crm)).toEqual([]);
  });

  it('writes the page, its labelled sample and the intent link once offered', () => {
    const [page] = pages.agentSupervisionPages(ctx, crm, true);
    expect(page.path).toBe('/agent-supervision');
    expect(page.content).toContain('Every number and record in it is made up.');
    expect(page.content).toContain('5.0% (6 of 120)');
    expect(page.content).toContain('/book-audit?cta=agent-supervision&amp;intent=supervision');
  });
});
