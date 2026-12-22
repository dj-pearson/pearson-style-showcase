import { describe, expect, it } from 'vitest';
import {
  benchmarkDataset,
  benchmarkDownload,
  benchmarkView,
  checkEdition,
  KITS,
  methodology,
  readyEditions,
  scoreCheck,
  type Edition,
  type TestedCheck,
} from '@/lib/crm-benchmark';
import { AUDIT_CHECKS } from '@/lib/crm-automation';
import { FAKE_EDITION, PUBLISHABLE_FAKE } from '@/test/fixtures/benchmark-edition';
import { SCORECARD_CHECKS } from '../../../supabase/functions/_shared/scorecard.ts';

/** The publishable fixture with one change made to a deep copy. */
const changed = (change: (edition: Edition) => void): Edition => {
  const copy = structuredClone(PUBLISHABLE_FAKE);
  change(copy);
  return copy;
};
const result = (edition: Edition, tool: number, check: string) =>
  edition.tools[tool].checks[check] as TestedCheck;

// Real edition files are read through the same glob the page uses.
const files = Object.entries(
  import.meta.glob('/content/benchmarks/crm-capture-*.json', { eager: true, import: 'default' })
);

describe('the files in content/benchmarks', () => {
  it('are all ready to publish', () => {
    for (const [name, data] of files) {
      expect(checkEdition(data), name).toEqual({ errors: [], todo: [] });
      expect((data as Edition).fixture ?? false, name).toBe(false);
    }
  });
});

describe('the test kit', () => {
  const kit = KITS['1'];
  const ids = SCORECARD_CHECKS.map((check) => check.id).sort();

  it('covers every audit check once, with a method or a reason', () => {
    expect([...Object.keys(kit.checks), ...Object.keys(kit.notTested)].sort()).toEqual(ids);
    expect(ids).toHaveLength(AUDIT_CHECKS.length);
  });

  it('has something to capture for each check it tests', () => {
    for (const check of Object.keys(kit.checks)) {
      const items = kit.items.filter((item) => item.check === check);
      expect(
        items.some((item) => item.kind === 'capture'),
        check
      ).toBe(true);
    }
  });

  it('has unique items that belong to a real call or email in the same part', () => {
    expect(new Set(kit.items.map((item) => item.id)).size).toBe(kit.items.length);
    for (const item of kit.items) {
      expect(Object.keys(kit.checks), item.id).toContain(item.check);
      if (item.from === 'all') continue;
      const source = [...kit.calls, ...kit.emails].find((entry) => entry.id === item.from);
      expect(source?.part, item.id).toBe(item.part);
    }
  });
});

describe('checkEdition', () => {
  it('passes a finished edition and nothing marked as a fixture', () => {
    expect(checkEdition(PUBLISHABLE_FAKE)).toEqual({ errors: [], todo: [] });
    expect(checkEdition(FAKE_EDITION).todo).toEqual([expect.stringContaining('test fixture')]);
    expect(readyEditions([FAKE_EDITION])).toEqual([]);
    expect(readyEditions([PUBLISHABLE_FAKE])).toHaveLength(1);
  });

  it('refuses a check that is not in the audit', () => {
    const edition = changed((copy) => {
      copy.tools[0].checks['vibes'] = { notTested: 'x' };
      copy.tools[1].checks['constructor'] = { notTested: 'x' };
    });
    expect(checkEdition(edition).errors).toEqual([
      expect.stringContaining('no check called vibes'),
      expect.stringContaining('no check called constructor'),
    ]);
  });

  it('refuses a result for a check the kit cannot test', () => {
    const edition = changed((copy) => {
      copy.tools[0].checks['routing'] = { testedOn: '2027-01-10', observations: {} };
    });
    expect(checkEdition(edition).errors[0]).toContain("can't test this");
  });

  it('refuses unknown items and outcomes, a typed score, and "missing" for leave-alone items', () => {
    const edition = changed((copy) => {
      const observations = result(copy, 0, 'field-decay').observations as Record<string, unknown>;
      observations['c9-amount'] = 'correct';
      observations['c1-amount'] = 5;
      observations['c2-amount'] = 'missing';
    });
    const { errors } = checkEdition(edition);
    expect(errors).toHaveLength(3);
    expect(readyEditions([edition])).toEqual([]);
  });

  it('holds back a check with an item nobody recorded', () => {
    const edition = changed((copy) => {
      delete result(copy, 0, 'email-sync').observations['e4-deal'];
    });
    expect(checkEdition(edition)).toEqual({
      errors: [],
      todo: [expect.stringContaining('e4-deal')],
    });
  });

  it('holds back fewer than three tools, restricted terms, and terms nobody read', () => {
    expect(checkEdition(changed((copy) => copy.tools.pop())).todo[0]).toContain('at least 3');
    const terms = (finding: Edition['tools'][number]['terms']['finding']) =>
      checkEdition(changed((copy) => (copy.tools[0].terms.finding = finding))).todo;
    expect(terms('restricted')[0]).toContain('restrict benchmarks');
    expect(terms(null)[0]).toContain('terms.finding');
    expect(terms('permission-given')).toEqual([]);
  });

  it('refuses terms read after publication and a kit past its date', () => {
    const late = changed((copy) => (copy.tools[0].terms.readOn = '2027-01-16'));
    expect(checkEdition(late).errors[0]).toContain('after the edition date');
    const stale = changed((copy) => {
      copy.edition = '2027-07-02';
      result(copy, 0, 'staleness').testedOn = '2027-07-01';
    });
    expect(checkEdition(stale).errors[0]).toContain('out of date');
  });

  it('will not let the page say no vendor paid unless the file does', () => {
    const edition = changed((copy) => (copy.disclosure.vendorPaid = true));
    expect(checkEdition(edition).todo[0]).toContain('no vendor paid');
  });

  it('survives values that are not an edition', () => {
    for (const value of [null, [], 'x', {}, { kit: 'toString' }, { kit: '1', tools: [null] }]) {
      expect(checkEdition(value).errors.length).toBeGreaterThan(0);
    }
  });
});

describe('scoring', () => {
  const kit = KITS['1'];
  const score = (tool: number, check: string) =>
    scoreCheck(result(PUBLISHABLE_FAKE, tool, check), check, kit);

  it('counts captures, and wrong and missing items apart', () => {
    expect(score(0, 'call-logging')).toEqual({ expected: 12, captured: 12, wrong: 0, missing: 0 });
    expect(score(1, 'call-logging')).toEqual({ expected: 12, captured: 9, wrong: 2, missing: 1 });
  });

  it('gives a tool that did nothing no credit for leaving things alone', () => {
    expect(score(2, 'field-decay')).toEqual({ expected: 5, captured: 0, wrong: 0, missing: 5 });
  });

  it('counts a changed leave-alone item as wrong', () => {
    const edition = changed((copy) => {
      result(copy, 0, 'email-sync').observations['e8-none'] = 'wrong';
    });
    expect(scoreCheck(result(edition, 0, 'email-sync'), 'email-sync', kit)).toEqual({
      expected: 7,
      captured: 7,
      wrong: 1,
      missing: 0,
    });
  });

  it('has no score while an item is open', () => {
    const open = { testedOn: null, observations: { 'c1-amount': null } };
    expect(scoreCheck(open, 'field-decay', kit)).toBeNull();
  });
});

describe('what is shown', () => {
  const view = benchmarkView(PUBLISHABLE_FAKE);
  const cell = (check: string, tool: number) =>
    view.checks.find(({ id }) => id === check)!.cells[tool];

  it('has all twelve checks for every tool, and a reason instead of a zero', () => {
    expect(view.checks).toHaveLength(12);
    expect(cell('routing', 0)).toMatchObject({ score: null, note: KITS['1'].notTested.routing });
    expect(cell('stage-provenance', 1)).toMatchObject({
      score: null,
      note: 'This made-up tier has no stage suggestions.',
    });
  });

  it('gives each score a date and a method note', () => {
    expect(cell('call-logging', 1).testedOn).toBe('2027-01-10');
    expect(cell('call-logging', 1).note).toBe(
      `${KITS['1'].checks['call-logging']} A made-up note.`
    );
  });

  it('says who paid', () => {
    expect(methodology(view)[0].text).toBe(
      'No vendor paid for this test, and no vendor reviewed the results before they were published. The tester has no link to any of the made-up vendors.'
    );
  });

  it('describes only the tested checks in the Dataset and links the download', () => {
    const dataset = benchmarkDataset(view);
    expect(dataset.variableMeasured.map(({ propertyID }) => propertyID)).toEqual(
      SCORECARD_CHECKS.map(({ id }) => id).filter((id) => id in KITS['1'].checks)
    );
    expect(dataset.temporalCoverage).toBe('2027-01-10/2027-01-10');
    expect(dataset.distribution[0].contentUrl).toBe(
      'https://danpearson.net/benchmarks/crm-capture-2027-01-15.json'
    );
  });

  it('puts no number on an untested check in the download', () => {
    const { scores } = benchmarkDownload(PUBLISHABLE_FAKE);
    expect(scores).toHaveLength(36);
    expect(scores.find(({ check }) => check === 'routing')).toEqual({
      tool: 'fake-a',
      check: 'routing',
      notTested: KITS['1'].notTested.routing,
    });
  });
});
