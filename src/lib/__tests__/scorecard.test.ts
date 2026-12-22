import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { AUDIT_CHECKS, PIPELINE_AUTOMATION_LADDER } from '@/lib/crm-automation';
import { SCORECARD_PATH } from '@/lib/crm-paths';
import {
  parseAnswers,
  RUNGS,
  scoreAnswers,
  SCORECARD_CHECKS,
  SCORECARD_QUESTIONS,
  SCORING_RULES,
  type CheckGroup,
  type ScorecardAnswers,
} from '@/lib/scorecard';

const PLACING = ['call-logging', 'stage-provenance'];
const every = (level: number): ScorecardAnswers =>
  Object.fromEntries(SCORECARD_CHECKS.map(({ id }) => [id, level]));
const top = Object.fromEntries(
  SCORECARD_CHECKS.map(({ id, choices }) => [id, choices.length - 1])
) as ScorecardAnswers;
const group = (name: CheckGroup, level: number): ScorecardAnswers =>
  Object.fromEntries(SCORECARD_CHECKS.filter((c) => c.group === name).map(({ id }) => [id, level]));

const rungOf = (answers: ScorecardAnswers) => scoreAnswers(answers).rung;
const idsIn = (...groups: CheckGroup[]) =>
  SCORECARD_CHECKS.filter((c) => groups.includes(c.group)).map(({ id }) => id);

/** The least that earns each rung. */
const RUNG_1 = { ...every(0), handoff: 2, routing: 2 };
const RUNG_2 = { ...every(0), ...group('Capture', 2) };
const RUNG_3 = {
  ...every(2),
  ...group('Trust', 0),
  'call-logging': 3,
  'stage-provenance': 3,
};

describe('the lists agree with crm-automation.ts', () => {
  it('asks one question per audit check, in order, with its own words', () => {
    expect(SCORECARD_QUESTIONS).toHaveLength(AUDIT_CHECKS.length);
    expect(SCORECARD_CHECKS).toHaveLength(AUDIT_CHECKS.length);
    expect(
      SCORECARD_QUESTIONS.map(({ group, name, question }) => ({ group, name, question }))
    ).toEqual(AUDIT_CHECKS);
    expect(SCORECARD_CHECKS.map(({ name }) => name)).toEqual(AUDIT_CHECKS.map(({ name }) => name));
  });

  it('names the rungs of the Ladder, and has a rule for each', () => {
    const ladder = PIPELINE_AUTOMATION_LADDER.map(({ rung, name }) => [rung, name]);
    expect(Object.entries(RUNGS).map(([rung, { name }]) => [Number(rung), name])).toEqual(ladder);
    expect(SCORING_RULES.map(({ rung }) => rung)).toEqual(ladder.map(([rung]) => rung));
  });

  it('gives five choices to the two checks the Ladder places a team by, four to the rest', () => {
    for (const { id, choices } of SCORECARD_CHECKS) {
      expect(choices, id).toHaveLength(PLACING.includes(id) ? 5 : 4);
      expect(new Set(choices).size, id).toBe(choices.length);
    }
  });
});

describe('rung boundaries', () => {
  it('0 to 1: two Flow checks in their top two answers', () => {
    expect(rungOf(every(0))).toBe(0);
    expect(rungOf({ ...every(0), handoff: 3 })).toBe(0);
    expect(rungOf({ ...RUNG_1, routing: 1 })).toBe(0);
    expect(rungOf(RUNG_1)).toBe(1);
  });

  it('to 2: every Capture check, and rung 1 is not needed first', () => {
    expect(rungOf(RUNG_2)).toBe(2);
    for (const id of idsIn('Capture')) {
      expect(rungOf({ ...RUNG_2, [id]: 1 }), id).toBe(0);
      expect(rungOf({ ...RUNG_2, ...group('Flow', 3), [id]: 1 }), id).toBe(1);
    }
  });

  it('2 to 3: over 80% on both Ladder checks, and all of Data and Flow', () => {
    expect(rungOf(RUNG_3)).toBe(3);
    for (const id of PLACING) expect(rungOf({ ...RUNG_3, [id]: 2 }), id).toBe(2);
    for (const id of idsIn('Data', 'Flow')) expect(rungOf({ ...RUNG_3, [id]: 1 }), id).toBe(2);
  });

  it('3 to 4: the top answer on every check, Trust included', () => {
    expect(rungOf(top)).toBe(4);
    for (const { id } of SCORECARD_CHECKS) {
      expect(rungOf({ ...top, [id]: top[id] - 1 }), id).toBe(3);
    }
  });

  it('never lets anything make up for rung 2', () => {
    for (const id of idsIn('Capture')) {
      const result = scoreAnswers({ ...top, [id]: 1 });
      expect(result.rung, id).toBe(1);
      expect(result.reason, id).toContain("rung 2 can't be skipped");
      expect(result.fixes[0].id, id).toBe(id);
    }
  });
});

describe('weakest group', () => {
  it.each(['Capture', 'Data', 'Flow', 'Trust'] as const)('finds %s', (name) => {
    expect(scoreAnswers({ ...top, ...group(name, 1) }).weakestGroup).toBe(name);
  });

  it('compares shares, not points, and gives a tie to the earlier group', () => {
    // Trust has 3 of 6 points and Capture 6 of 14, so Capture is weaker.
    const answers = {
      ...top,
      'call-logging': 0,
      'email-sync': 0,
      'stage-provenance': 3,
      'seller-time': 0,
    };
    expect(scoreAnswers(answers).weakestGroup).toBe('Capture');
    expect(scoreAnswers(every(0)).weakestGroup).toBe('Capture');
    expect(scoreAnswers({ ...top, ...group('Data', 0), ...group('Flow', 0) }).weakestGroup).toBe(
      'Data'
    );
  });

  it('is nobody when every answer is the top one', () => {
    expect(scoreAnswers(top)).toMatchObject({ weakestGroup: null, fixes: [] });
  });
});

describe('fixes', () => {
  const fixIds = (answers: ScorecardAnswers) => scoreAnswers(answers).fixes.map(({ id }) => id);

  it('start with Capture below rung 2, lowest answer first', () => {
    expect(fixIds({ ...every(0), 'call-logging': 1 })).toEqual([
      'email-sync',
      'stage-provenance',
      'field-decay',
    ]);
  });

  it('put what blocks the next rung before a lower answer that does not', () => {
    const answers = { ...RUNG_3, duplicates: 1, 'forecast-variance': 0 };
    expect(fixIds(answers)).toEqual(['duplicates', 'forecast-variance', 'seller-time']);
  });

  it('never list a check that is already at the top', () => {
    expect(fixIds({ ...top, routing: 1 })).toEqual(['routing']);
  });
});

describe('parseAnswers', () => {
  it('accepts a full set and returns a copy', () => {
    expect(parseAnswers(top)).toEqual(top);
    expect(parseAnswers(every(0))).toEqual(every(0));
  });

  it.each([
    ['null', null],
    ['an array', Object.values(top)],
    ['nothing', {}],
    ['an extra key', { ...top, note: 'hi' }],
    ['a string', { ...top, routing: '1' }],
    ['a position past the end', { ...top, routing: 4 }],
    ['NaN', { ...top, routing: NaN }],
  ])('refuses %s', (_name, value) => {
    expect(parseAnswers(value)).toBeNull();
  });
});

describe('where result links are served', () => {
  it('rewrites them to the app shell and marks them noindex', () => {
    const redirects = readFileSync('public/_redirects', 'utf8');
    expect(redirects).toMatch(new RegExp(`^${SCORECARD_PATH}/r/\\*\\s+/spa\\s+200$`, 'm'));
    const headers = readFileSync('public/_headers', 'utf8');
    expect(headers).toContain(`\n${SCORECARD_PATH}/r/*\n  X-Robots-Tag: noindex`);
  });
});
