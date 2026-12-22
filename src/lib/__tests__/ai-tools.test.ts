import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  benchmarkEntry,
  crmFilters,
  directoryColumns,
  filterByCrm,
  hasToolPage,
  isCheckId,
  isReferralLink,
  isToolIndexed,
  publicTool,
  reviewSummary,
  shownTools,
  toolFacts,
  toolList,
  toolListCopy,
  toolListItems,
  type AIToolRow,
} from '@/lib/ai-tools';
import { AUDIT_CHECKS, CRM_OPTIONS } from '@/lib/crm-automation';
import { SCORECARD_CHECKS } from '@/lib/scorecard';

const row = (extra: Partial<AIToolRow> = {}): AIToolRow => ({
  id: 't1',
  title: 'Call Logger',
  description: 'Logs calls.',
  category: 'Meeting notes',
  link: 'https://logger.example',
  slug: 'call-logger',
  crm_relevance: 'core',
  integrates_with: ['salesforce', 'hubspot'],
  capture_checks: [],
  reviewed_at: null,
  review_note: null,
  ...extra,
});
const reviewed = { reviewed_at: '2026-12-01', review_note: 'Read the setup docs' };

const MIGRATIONS = 'supabase/migrations';
const sql = (file: string) => readFileSync(`${MIGRATIONS}/${file}`, 'utf8');
/** The quoted values of `<column> <@ ARRAY[...]` in the columns migration. */
const allowed = (column: string) => {
  const found = new RegExp(`${column} <@ ARRAY\\[([^\\]]*)\\]`).exec(
    sql('20261221001501_ai_tools_crm_directory.sql')
  );
  return [...(found?.[1] ?? '').matchAll(/'([^']+)'/g)].map(([, id]) => id);
};

describe('capture_checks ids', () => {
  it('are the ids of the twelve published audit checks, in the table too', () => {
    // SCORECARD_CHECKS gives AUDIT_CHECKS their ids, matched by name.
    expect(SCORECARD_CHECKS.map(({ name }) => name).sort()).toEqual(
      AUDIT_CHECKS.map(({ name }) => name).sort()
    );
    expect(allowed('capture_checks')).toEqual(SCORECARD_CHECKS.map(({ id }) => id));
  });

  it('fail when one is not an audit check id', () => {
    expect(isCheckId('call-logging')).toBe(true);
    expect(isCheckId('call-loging')).toBe(false);
    const save = (capture_checks: string[]) =>
      directoryColumns({ ...row(reviewed), capture_checks }, 'Call Logger');
    expect(save(['call-loging'])).toEqual({
      problem: 'Not one of the twelve checks: call-loging.',
    });
    expect(save(['call-logging'])).toMatchObject({ values: { capture_checks: ['call-logging'] } });
    expect(
      publicTool(
        row({ ...reviewed, capture_checks: ['call-loging', 'duplicates', 'call-logging'] })
      ).review?.checks
    ).toEqual(['call-logging', 'duplicates']);
  });
});

it('the table accepts the CRMs the site knows', () => {
  expect(allowed('integrates_with')).toEqual(
    expect.arrayContaining(CRM_OPTIONS.map(({ value }) => value))
  );
  expect(allowed('integrates_with')).toHaveLength(CRM_OPTIONS.length);
});

describe('the seeded drafts', () => {
  const seed = sql('20261221001502_ai_tools_crm_drafts.sql');

  it('are unpublished, sourced, and carry no review', () => {
    const rows = seed
      .split('\nVALUES\n')[1]
      .split(/^ {2}\(/m)
      .slice(1);
    expect(rows).toHaveLength(11);
    for (const text of rows) {
      expect(text).toContain("'Draft', 0,");
      expect(text).toMatch(/'https:\/\/[^']+', '2026-12-22'\)/);
    }
    const columns = seed.split('INSERT INTO public.ai_tools')[1].split('VALUES')[0];
    expect(columns).not.toMatch(/capture_checks|reviewed_at|review_note/);
  });

  it('are the only migration rows that could set checks', () => {
    const writers = readdirSync(MIGRATIONS)
      .filter((file) => file.endsWith('.sql'))
      .filter((file) => /capture_checks\s*=\s*(ARRAY|'\{[^}])/.test(sql(file)));
    expect(writers).toEqual([]);
  });
});

describe('publicTool', () => {
  it('has no checks without a review, whatever the row holds', () => {
    const tool = publicTool(row({ capture_checks: ['call-logging'] }));
    expect(tool.review).toBeNull();
    expect(reviewSummary(tool.review)).toBe('Not reviewed');
  });

  it('tells a review that found nothing from no review', () => {
    expect(reviewSummary(publicTool(row(reviewed)).review)).toBe('Addresses 0 of the 12 checks');
  });

  it('reads a row from before the migration as unsorted, with no page', () => {
    const { id, title, description, category } = row();
    const tool = publicTool({ id, title, description, category });
    expect(tool).toMatchObject({ relevance: null, slug: null, crms: [], review: null });
    expect(hasToolPage(tool)).toBe(false);
  });

  it('drops a link that is not https and marks referral links', () => {
    expect(publicTool(row({ link: 'javascript:alert(1)' })).link).toBeNull();
    expect(isReferralLink('https://replit.com/refer/someone')).toBe(true);
    expect(isReferralLink('https://lovable.dev/invite/abc')).toBe(true);
    expect(isReferralLink('https://clay.com')).toBe(false);
    expect(isReferralLink('https://x.example/preferences?view=1')).toBe(false);
  });

  it('leaves out facts nobody recorded', () => {
    const terms = toolFacts(publicTool(row({ pricing: null, integrates_with: [] })));
    expect(terms.map(({ term }) => term)).toEqual(['Category']);
  });
});

describe('toolList', () => {
  const core = publicTool(row({ id: 'b', title: 'Bravo' }));
  const adjacent = publicTool(
    row({ id: 'a', title: 'Alpha', crm_relevance: 'adjacent', integrates_with: ['pipedrive'] })
  );
  const none = publicTool(row({ id: 'n', title: 'Painter', crm_relevance: 'none' }));
  const unsorted = publicTool(row({ id: 'u', title: 'Old', crm_relevance: null }));

  it('lists core and adjacent tools, keeps unsorted apart and none out', () => {
    const list = toolList([core, none, unsorted, adjacent]);
    expect(list.directory.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(list.unsorted.map(({ id }) => id)).toEqual(['u']);
    expect(shownTools(list, 'hubspot').map(({ id }) => id)).toEqual(['b']);
  });

  it('stays the general list, and says so, until a CRM tool is live', () => {
    const list = toolList([unsorted, none]);
    expect(list.isDirectory).toBe(false);
    expect(shownTools(list)).toEqual([unsorted]);
    expect(toolListCopy(list).title).not.toMatch(/CRM/);
    expect(toolListCopy(toolList([core])).title).toMatch(/CRM/);
  });

  it('offers a filter for the CRMs in use', () => {
    expect(crmFilters([core, adjacent]).map(({ value }) => value)).toEqual([
      'hubspot',
      'salesforce',
      'pipedrive',
    ]);
    expect(filterByCrm([core, adjacent], null)).toHaveLength(2);
  });

  it('names an unsorted tool in the ItemList without repeating its old blurb', () => {
    expect(toolListItems([unsorted])).toEqual([{ name: 'Old' }]);
    expect(toolListItems([core])[0]).toMatchObject({
      url: 'https://danpearson.net/ai-tools/call-logger',
      description: 'Logs calls.',
    });
  });

  it('indexes the page of a reviewed CRM tool only', () => {
    expect(isToolIndexed(publicTool(row(reviewed)))).toBe(true);
    expect(isToolIndexed(core)).toBe(false);
    expect(isToolIndexed(publicTool(row({ ...reviewed, crm_relevance: 'none' })))).toBe(false);
  });
});

describe('directoryColumns', () => {
  it('makes the page address from the name once the tool is sorted', () => {
    const save = (crm_relevance: string | null) =>
      directoryColumns({ crm_relevance }, 'tl;dv Notes');
    expect(save('core')).toMatchObject({ values: { slug: 'tldv-notes', reviewed_at: null } });
    expect(save(null)).toMatchObject({ values: { slug: null, crm_relevance: null } });
  });

  it.each([
    ['checks without a review', { capture_checks: ['duplicates'] }],
    ['a review date without how', { reviewed_at: '2026-12-01' }],
    ['a review of an unsorted tool', { ...reviewed, crm_relevance: null }],
    ['a source without a date', { source_url: 'https://x.example' }],
    [
      'a source that is not https',
      { source_url: 'http://x.example', source_checked_on: '2026-12-01' },
    ],
    ['a malformed page address', { slug: 'Call Logger' }],
  ])('refuses %s', (_case, extra) => {
    expect(directoryColumns(row(extra), 'Call Logger')).toHaveProperty('problem');
  });
});

it('has no benchmark entry until the benchmark is published', () => {
  expect(benchmarkEntry('call-logger')).toBeNull();
});
