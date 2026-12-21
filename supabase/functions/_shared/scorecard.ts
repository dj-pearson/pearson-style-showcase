/**
 * Scoring for the CRM Automation Scorecard (LEAP-003). Pure, no imports: the
 * browser shows the result from this before anything is saved, and the
 * crm-scorecard function scores the same answers again with it, so a rung sent
 * by a client is never read.
 *
 * The questions and the full rung descriptions live in
 * src/lib/crm-automation.ts, which the edge runtime does not ship. The check
 * and rung names repeated here are for the report email;
 * src/lib/__tests__/scorecard.test.ts fails if either list moves on its own.
 *
 * Saved results hold answers only and are scored when they are opened. A
 * change to the rule therefore re-scores old links, and renaming a check id
 * or removing a choice breaks them.
 */

export type CheckGroup = 'Capture' | 'Data' | 'Flow' | 'Trust';
export type Rung = 0 | 1 | 2 | 3 | 4;

/** Ladder order: each group is only as good as the ones before it. */
export const CHECK_GROUPS: readonly CheckGroup[] = ['Capture', 'Data', 'Flow', 'Trust'];

export interface ScorecardCheck {
  id: string;
  group: CheckGroup;
  /** `name` in AUDIT_CHECKS. */
  name: string;
  /** Worst to best. The position is what gets stored, and the points it earns. */
  choices: readonly string[];
  fix: { title: string; text: string };
}

/**
 * The percentages for call logging and stage changes are the rows of the
 * placement table in content/crm/pipeline-automation-ladder.md, one choice per
 * row, which is why those two have five. The other cut-offs are judgement
 * calls and the page says so.
 */
export const SCORECARD_CHECKS: readonly ScorecardCheck[] = [
  {
    id: 'call-logging',
    group: 'Capture',
    name: 'Call and meeting logging',
    choices: ['Under 20%, or nobody knows', '20% to 50%', '50% to 80%', '80% to 95%', 'Over 95%'],
    fix: {
      title: 'Log calls and meetings automatically',
      text: 'Record and transcribe them, have AI write the summary and next step onto the deal, and let the rep confirm it. Start with the one meeting type your team has most.',
    },
  },
  {
    id: 'email-sync',
    group: 'Capture',
    name: 'Email sync fidelity',
    choices: [
      "Email isn't synced, or nobody knows",
      'Synced to contacts, rarely to the deal',
      'Usually on the right deal, with some strays',
      'On the right deal nearly every time',
    ],
    fix: {
      title: 'Get email onto the right deal',
      text: "Sync every rep's mailbox, match threads to open deals by contact and account, and keep a short review list for the ones that match none or several.",
    },
  },
  {
    id: 'stage-provenance',
    group: 'Capture',
    name: 'Stage-change provenance',
    choices: [
      'For under 25% of changes, or nobody knows',
      'For 25% to 50%',
      'For 50% to 80%',
      'For 80% to 95%',
      'For over 95%',
    ],
    fix: {
      title: 'Keep the evidence for each stage change',
      text: 'Write down what has to happen before a deal enters each stage, and save the call or email that proves it with the change. AI can propose the move; a person confirms it.',
    },
  },
  {
    id: 'field-decay',
    group: 'Capture',
    name: 'Required-field decay',
    choices: [
      'As soon as we add them, or nobody has looked',
      'Within a few weeks',
      'Slowly, and only in a few fields',
      "They don't: the values are real",
    ],
    fix: {
      title: 'Cut the required fields',
      text: 'Drop every mandatory field nobody reads, and fill the rest from calls and enrichment. Making more fields required gets you more placeholder text.',
    },
  },
  {
    id: 'duplicates',
    group: 'Data',
    name: 'Duplicate rate',
    choices: ['Over 20%, or nobody knows', '10% to 20%', '3% to 10%', 'Under 3%'],
    fix: {
      title: 'Stop duplicates before they are created',
      text: 'Match on email address and company domain when a record is created, then merge what is already there, starting with accounts that have open deals.',
    },
  },
  {
    id: 'enrichment',
    group: 'Data',
    name: 'Enrichment coverage',
    choices: ['Under half, or nobody knows', 'Half to three quarters', '75% to 90%', 'Over 90%'],
    fix: {
      title: 'Fill the fields routing depends on',
      text: 'List the fields your routing and scoring actually read, enrich those automatically when a record is created, and ignore the rest.',
    },
  },
  {
    id: 'staleness',
    group: 'Data',
    name: 'Field-level staleness',
    choices: [
      'Over a month, or nobody knows',
      'Two weeks to a month',
      'A few days to two weeks',
      'A couple of days at most',
    ],
    fix: {
      title: 'Refresh the forecast fields from conversations',
      text: 'Take close date, amount and next step from the latest call or email instead of a weekly update, and flag any open deal where they have not changed in two weeks.',
    },
  },
  {
    id: 'handoff',
    group: 'Flow',
    name: 'Handoff latency',
    choices: ['Over a day, or nobody knows', '4 to 24 hours', '1 to 4 hours', 'Under an hour'],
    fix: {
      title: 'Give every lead an owner on arrival',
      text: 'Assign by rule the moment a lead comes in, start a clock, and alert a person if nobody has picked it up.',
    },
  },
  {
    id: 'stalled-deals',
    group: 'Flow',
    name: 'Stalled-deal detection',
    choices: [
      'No, we find out on the call',
      'A manager does, by looking through the deals',
      'An alert or a report flags it',
      'It is flagged with the reason and a proposed next step',
    ],
    fix: {
      title: 'Flag quiet deals before the forecast call',
      text: "Compare each open deal's last real conversation with how long its stage normally takes, and raise the ones over the line along with the last thing said.",
    },
  },
  {
    id: 'routing',
    group: 'Flow',
    name: 'Routing accuracy',
    choices: ['Under half, or nobody knows', 'Half to three quarters', '75% to 95%', 'Over 95%'],
    fix: {
      title: 'Fix the most common routing miss',
      text: 'Record the reason for every reassignment for a month, then correct the rule or the missing field behind the most frequent one.',
    },
  },
  {
    id: 'forecast-variance',
    group: 'Trust',
    name: 'Forecast variance',
    choices: [
      'Over 30% apart, or nobody compares them',
      '15% to 30% apart',
      '5% to 15% apart',
      'Within 5%',
    ],
    fix: {
      title: 'Trace the forecast misses back to the record',
      text: 'Save the committed number at the start of each quarter, compare it with what closed deal by deal, and look for the cause in Capture before you touch the forecast model.',
    },
  },
  {
    id: 'seller-time',
    group: 'Trust',
    name: 'Seller time in CRM',
    choices: ['Over 5 hours, or nobody has asked', '3 to 5 hours', '1 to 3 hours', 'Under an hour'],
    fix: {
      title: 'Take back the data entry',
      text: 'Ask reps which CRM chore eats the most time and automate that one. Hours in the CRM are a symptom, so they fall as capture becomes automatic.',
    },
  },
];

/** Names from PIPELINE_AUTOMATION_LADDER, and what the Ladder says to do next. */
export const RUNGS: Record<Rung, { name: string; next: string }> = {
  0: {
    name: 'Manual',
    next: "Go straight to rung 2 by automating one capture path. Don't stop at rung 1: rules on top of records typed from memory move the data around without making it true.",
  },
  1: {
    name: 'Rules',
    next: "Rung 2 is next. Delete the workflows nobody can explain, then automate one capture path. Rules move data around; they don't create it.",
  },
  2: {
    name: 'Assisted capture',
    next: 'Rung 3 is next. Get capture and stage evidence above 80% and clear the Data and Flow gaps before an agent acts on any of it.',
  },
  3: {
    name: 'Agentic execution',
    next: 'Your records can support agents on narrow tasks a person reviews, such as qualifying inbound or drafting the follow-up on a stalled deal. This does not mean you run any: the scorecard never asks.',
  },
  4: {
    name: 'Self-maintaining revenue system',
    next: 'Test it before you rely on it: pull 20 recent stage changes and see whether the record alone explains each one.',
  },
};

/** The rule in words, for the page. scoreAnswers below is the same rule in code. */
export const SCORING_RULES: readonly { rung: Rung; needs: string }[] = [
  { rung: 0, needs: 'Anything short of rung 1 and rung 2.' },
  { rung: 1, needs: 'At least two of the three Flow checks are in their top two answers.' },
  {
    rung: 2,
    needs:
      "Every Capture check passes: over half of conversations reach the CRM without typing, over half of stage changes can be explained, and email sync and required fields are in their top two answers. You don't need rung 1 first.",
  },
  {
    rung: 3,
    needs:
      'Rung 2, with conversations and stage changes both over 80%, and every Data and Flow check in its top two answers.',
  },
  { rung: 4, needs: 'The top answer on all twelve checks.' },
];

/** Check id to the position of the chosen answer. */
export type ScorecardAnswers = Record<string, number>;

export interface GroupScore {
  group: CheckGroup;
  points: number;
  max: number;
}

export interface ScorecardResult {
  rung: Rung;
  /** Why this rung and not the next one. */
  reason: string;
  groups: GroupScore[];
  /** Null when every answer is the top one. */
  weakestGroup: CheckGroup | null;
  /** Up to three, most useful first. */
  fixes: ScorecardCheck[];
}

const topOf = (check: ScorecardCheck) => check.choices.length - 1;

/** The two checks the Ladder places a team by, answered in its own percentages. */
const placesTeam = (check: ScorecardCheck) => check.choices.length === 5;

/** The lowest answer that lets a team onto a rung. 0 means it is not looked at. */
function needed(check: ScorecardCheck, rung: 2 | 3 | 4): number {
  if (rung === 4) return topOf(check);
  if (rung === 2) return check.group === 'Capture' ? 2 : 0;
  if (placesTeam(check)) return 3;
  // Trust is what the other three groups produce, so it never holds a team back here.
  return check.group === 'Trust' ? 0 : 2;
}

/**
 * The answers when `value` has a valid one for every check and nothing else,
 * otherwise null.
 */
export function parseAnswers(value: unknown): ScorecardAnswers | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const given = value as Record<string, unknown>;
  if (Object.keys(given).length !== SCORECARD_CHECKS.length) return null;
  const answers: ScorecardAnswers = {};
  for (const check of SCORECARD_CHECKS) {
    const answer = given[check.id];
    if (typeof answer !== 'number' || !Number.isInteger(answer)) return null;
    if (answer < 0 || answer > topOf(check)) return null;
    answers[check.id] = answer;
  }
  return answers;
}

function reasonFor(rung: Rung, otherwiseReady: boolean): string {
  switch (rung) {
    case 0:
      return otherwiseReady
        ? HELD_BY_CAPTURE
        : 'Capture falls short of rung 2, and fewer than two Flow checks are in their top two answers, so rules are not doing the routing yet either.';
    case 1:
      return otherwiseReady
        ? HELD_BY_CAPTURE
        : 'Rules are working in Flow, but Capture falls short of rung 2. Rules can only move data that somebody already typed in.';
    case 2:
      return 'Every Capture check passes. Rung 3 also needs conversations and stage changes over 80%, and every Data and Flow check in its top two answers.';
    case 3:
      return 'Capture is over 80% and Data and Flow both hold up. Rung 4 needs the top answer on all twelve checks.';
    case 4:
      return 'You gave the top answer on all twelve checks.';
  }
}

const HELD_BY_CAPTURE =
  "Your Data and Flow answers are good enough for rung 3, but Capture falls short of rung 2, and rung 2 can't be skipped. Agents would be working from records people typed in from memory.";

/** Expects answers from parseAnswers. */
export function scoreAnswers(answers: ScorecardAnswers): ScorecardResult {
  const passes = (rung: 2 | 3 | 4) =>
    SCORECARD_CHECKS.every((check) => answers[check.id] >= needed(check, rung));
  const goodIn = (group: CheckGroup) =>
    SCORECARD_CHECKS.filter((check) => check.group === group && answers[check.id] >= 2).length;

  // Highest first. Each of 2, 3 and 4 includes the one before it; rung 1 is
  // not a step on the way to 2.
  const rung: Rung = passes(4) ? 4 : passes(3) ? 3 : passes(2) ? 2 : goodIn('Flow') >= 2 ? 1 : 0;
  const otherwiseReady = goodIn('Data') === 3 && goodIn('Flow') === 3;

  const groups = CHECK_GROUPS.map((group) => {
    const checks = SCORECARD_CHECKS.filter((check) => check.group === group);
    return {
      group,
      points: checks.reduce((sum, check) => sum + answers[check.id], 0),
      max: checks.reduce((sum, check) => sum + topOf(check), 0),
    };
  });
  // Strictly lower, so the earlier group wins a tie.
  const lowest = groups.reduce((a, b) => (b.points / b.max < a.points / a.max ? b : a));

  // What blocks the next rung comes first, in Ladder order, then the lowest
  // answers left. From 0 and 1 the next rung is 2.
  const target = rung < 2 ? 2 : rung === 2 ? 3 : 4;
  const share = (check: ScorecardCheck) => answers[check.id] / topOf(check);
  const groupIndex = (check: ScorecardCheck) => CHECK_GROUPS.indexOf(check.group);
  const blocks = (check: ScorecardCheck) => answers[check.id] < needed(check, target);
  const open = SCORECARD_CHECKS.filter((check) => share(check) < 1);
  const fixes = [
    ...open.filter(blocks).sort((a, b) => groupIndex(a) - groupIndex(b) || share(a) - share(b)),
    ...open
      .filter((check) => !blocks(check))
      .sort((a, b) => share(a) - share(b) || groupIndex(a) - groupIndex(b)),
  ].slice(0, 3);

  return {
    rung,
    reason: reasonFor(rung, otherwiseReady),
    groups,
    weakestGroup: lowest.points === lowest.max ? null : lowest.group,
    fixes,
  };
}
