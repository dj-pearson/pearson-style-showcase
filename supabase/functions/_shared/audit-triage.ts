/**
 * The written read of a scorecard result (LEAP-011): what the model is asked,
 * what is kept of its answer, and the email.
 *
 * The model picks up to three findings and a first fix, and every one has to
 * cite a check in AUDIT_CHECKS or a failure mode in FAILURE_MODES. A citation
 * is looked up here, never trusted, and anything without a valid one is
 * removed and recorded. The rung and the reason for it come from
 * scoreAnswers(), so the model never states them.
 *
 * Pure, so the admin screen uses the same rules. The image gets
 * crm-automation.ts by its own COPY line in the Dockerfile.
 */
import { AUDIT_CHECKS, FAILURE_MODES } from '../../../src/lib/crm-automation.ts';
import { layoutEmail, type Block, type ReportEmail } from '../crm-scorecard/report-email.ts';
import { RUNGS, SCORECARD_CHECKS, scoreAnswers, type ScorecardAnswers } from './scorecard.ts';
import { findVoiceBans } from './voice-bans.ts';

export const MAX_FINDINGS = 3;
export const MAX_TEXT = 700;

export interface CitedText {
  /** A check id such as `call-logging`, or `mode:` and a failure mode's slug. */
  cite: string;
  text: string;
}

export interface TriageContent {
  /** Something the reviewer wrote. The model has no say in it. */
  note: string;
  findings: CitedText[];
  /** Null when every answer was the top one. Cites a check, never a mode. */
  firstFix: CitedText | null;
}

export interface Dropped {
  text: string;
  cite: string | null;
  reason: string;
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const MODES = FAILURE_MODES.map((mode) => ({ ...mode, id: `mode:${slug(mode.name)}` }));

/** SCORECARD_CHECKS has the ids and AUDIT_CHECKS the published names. */
const CHECKS = SCORECARD_CHECKS.flatMap((check) => {
  const published = AUDIT_CHECKS.find(({ name }) => name === check.name);
  return published ? [{ ...check, question: published.question }] : [];
});

/** Citation id to the published name, for everything that may be cited. */
export const CITATIONS: ReadonlyMap<string, string> = new Map([
  ...CHECKS.map(({ id, name }) => [id, name] as const),
  ...MODES.map(({ id, name }) => [id, name] as const),
]);

/** Why a citation can't be used for this person, or null when it can. */
function citationProblem(cite: unknown, answers: ScorecardAnswers): string | null {
  if (typeof cite !== 'string' || cite === '') return 'cites nothing';
  if (!CITATIONS.has(cite)) return 'cites something that is not in the published method';
  const check = CHECKS.find(({ id }) => id === cite);
  if (check && answers[check.id] === check.choices.length - 1) {
    return 'cites a check they gave the top answer to';
  }
  return null;
}

function textProblem(text: unknown): string | null {
  if (typeof text !== 'string' || text.trim() === '') return 'has no text';
  if (text.length > MAX_TEXT) return `is longer than ${MAX_TEXT} characters`;
  return null;
}

const asDropped = (item: unknown, reason: string): Dropped => {
  const { text, cite } = (item ?? {}) as Record<string, unknown>;
  return {
    text: (typeof text === 'string' ? text : JSON.stringify(item ?? null)).slice(0, 2000),
    cite: typeof cite === 'string' ? cite.slice(0, 200) : null,
    reason,
  };
};

/** The published fix, used when the model's own one can't be. */
export function publishedFirstFix(answers: ScorecardAnswers): CitedText | null {
  const check = scoreAnswers(answers).fixes[0];
  return check ? { cite: check.id, text: `${check.fix.title}. ${check.fix.text}` } : null;
}

/**
 * Keeps what the model's answer is allowed to say. Throws when it isn't in the
 * shape asked for at all, since there is then nothing to review.
 */
export function filterDraft(
  raw: unknown,
  answers: ScorecardAnswers
): { content: TriageContent; dropped: Dropped[] } {
  const { findings, firstFix } = (raw ?? {}) as Record<string, unknown>;
  if (!Array.isArray(findings)) throw new Error('The model returned no list of findings');

  const dropped: Dropped[] = [];
  const kept: CitedText[] = [];
  for (const item of findings) {
    const { cite, text } = (item ?? {}) as Record<string, unknown>;
    const problem =
      citationProblem(cite, answers) ??
      textProblem(text) ??
      (kept.some((k) => k.cite === cite) ? 'cites the same thing as an earlier finding' : null) ??
      (kept.length >= MAX_FINDINGS ? `comes after the first ${MAX_FINDINGS}` : null);
    if (problem) dropped.push(asDropped(item, problem));
    else kept.push({ cite: cite as string, text: (text as string).trim() });
  }

  const fallback = publishedFirstFix(answers);
  let fix = fallback;
  if (firstFix !== null && firstFix !== undefined) {
    const problem = firstFixProblem(firstFix as CitedText, answers);
    if (problem) dropped.push(asDropped(firstFix, `first fix ${problem}`));
    else {
      const { cite, text } = firstFix as CitedText;
      fix = { cite, text: text.trim() };
    }
  }
  return { content: { note: '', findings: kept, firstFix: fix }, dropped };
}

function firstFixProblem(fix: CitedText, answers: ScorecardAnswers): string | null {
  if (typeof fix?.cite === 'string' && fix.cite.startsWith('mode:')) {
    return 'cites a failure mode, which has no fix of its own';
  }
  return citationProblem(fix?.cite, answers) ?? textProblem(fix?.text);
}

/**
 * The reviewer's edit in the stored shape, or what is wrong with it. Unlike the
 * model's draft, nothing is removed quietly: a person fixes it.
 */
export function parseEdited(
  value: unknown,
  answers: ScorecardAnswers
): { content: TriageContent } | { error: string } {
  const { note, findings, firstFix } = (value ?? {}) as Record<string, unknown>;
  if (typeof note !== 'string' || !Array.isArray(findings) || firstFix === undefined) {
    return { error: 'The draft is not in the expected shape' };
  }
  if (note.length > MAX_TEXT) return { error: `The note is longer than ${MAX_TEXT} characters` };
  if (findings.length > MAX_FINDINGS) return { error: `At most ${MAX_FINDINGS} findings` };

  const kept: CitedText[] = [];
  for (const [index, item] of findings.entries()) {
    const { cite, text } = (item ?? {}) as Record<string, unknown>;
    const problem =
      citationProblem(cite, answers) ??
      textProblem(text) ??
      (kept.some((k) => k.cite === cite) ? 'cites the same thing as an earlier finding' : null);
    if (problem) return { error: `Finding ${index + 1} ${problem}` };
    kept.push({ cite: cite as string, text: (text as string).trim() });
  }
  if (firstFix !== null) {
    const problem = firstFixProblem(firstFix as CitedText, answers);
    if (problem) return { error: `The first fix ${problem}` };
  } else if (publishedFirstFix(answers)) {
    return { error: 'The first fix is missing' };
  }
  const fix = firstFix as CitedText | null;
  return {
    content: {
      note: note.trim(),
      findings: kept,
      firstFix: fix && { cite: fix.cite, text: fix.text.trim() },
    },
  };
}

const textsOf = ({ note, findings, firstFix }: TriageContent): string[] =>
  [note, ...findings.map(({ text }) => text), firstFix?.text ?? ''].filter(Boolean);

/** The banned terms that have to go before this can be sent. */
export const blockingTerms = (content: TriageContent): string[] => [
  ...new Set(
    textsOf(content).flatMap((text) =>
      findVoiceBans(text)
        .filter(({ blocks }) => blocks)
        .map(({ term }) => term)
    )
  ),
];

/** What the visitor answered, next to the published question. */
export const answeredChecks = (answers: ScorecardAnswers) =>
  CHECKS.map(({ id, group, name, question, choices }) => ({
    id,
    group,
    name,
    question,
    answer: choices[answers[id]],
    isTop: answers[id] === choices.length - 1,
  }));

const FIRST_PERSON_HISTORY =
  /\b(?:my|our) (?:own )?(?:clients?|customers?|experience)\b|\bI(?:'ve|\u2019ve| have)? (?:seen|worked|helped|built|audited|found|measured)\b/i;

/**
 * Things for the reviewer to check, in words. A figure that is in neither the
 * answers nor the published method was made up, and so was a memory: the model
 * has none.
 */
export function reviewNotes(content: TriageContent, answers: ScorecardAnswers): string[] {
  const known = new Set(sourceText(answers).match(/\d+(?:\.\d+)?/g));
  const texts = textsOf(content).join('\n');
  const strange = [...new Set(texts.match(/\d+(?:\.\d+)?/g))].filter((n) => !known.has(n));
  const memory = texts.match(FIRST_PERSON_HISTORY);
  return [
    ...(strange.length
      ? [`Not in the answers or the published method: ${strange.join(', ')}. Check or remove.`]
      : []),
    ...(memory ? [`"${memory[0]}" claims something you did. Keep it only if it's true.`] : []),
  ];
}

function sourceText(answers: ScorecardAnswers): string {
  const { rung, reason } = scoreAnswers(answers);
  return JSON.stringify({
    rung: `${rung}, ${RUNGS[rung].name}`,
    reason,
    checks: answeredChecks(answers).map(({ id, isTop, ...check }) => ({
      cite: id,
      ...check,
      ...(isTop
        ? { note: 'Top answer. Do not cite it.' }
        : { published_fix: CHECKS.find((c) => c.id === id)!.fix.text }),
    })),
    failure_modes: MODES.map(({ id, name, symptom, cause }) => ({
      cite: id,
      name,
      symptom,
      cause,
    })),
  });
}

/**
 * The visitor contributes twelve answer positions and nothing else, so there
 * is no text of theirs in here for the model to take orders from.
 */
export function triagePrompt(answers: ScorecardAnswers): { system: string; user: string } {
  return {
    system: `You draft a short read of one team's CRM scorecard. Dan Pearson edits it before anyone sees it.

The input is JSON: the rung the team was placed on, the twelve published checks with the team's answer to each, and the five published failure modes. That is the whole method. Use nothing else.

Return JSON only, in this shape:
{"findings": [{"cite": "<cite value from the input>", "text": "..."}], "firstFix": {"cite": "<cite value of a check>", "text": "..."}}

Rules:
- One to ${MAX_FINDINGS} findings, the one that matters most first. Capture problems come before Data, Data before Flow, Flow before Trust, because each depends on the ones before it.
- Each finding is about the one thing it cites. Copy the cite value exactly. A finding without a valid one is deleted.
- Never cite a check marked as a top answer. If every check is, return an empty findings list and null for firstFix.
- Cite a failure mode only when several answers point to it, say which, and say it may apply. The answers can't prove it.
- firstFix is the one thing to do first, taken from that check's published_fix and said for this team.
- Two or three sentences for each text, under 400 characters. Speak to the reader as "you". Plain words, contractions, no headings, no lists, no links.
- Use a number only if it is in the input. Never estimate a cost, a saving or a result.
- Never say or imply that Dan has seen, built or measured anything, and never mention clients.
- Don't offer or price any service. Don't state the rung: it's printed above your text.
- No sales language and no hype words.`,
    user: sourceText(answers),
  };
}

export const TRIAGE_FOOTER =
  "You're getting this because someone asked for a written read of this scorecard result at danpearson.net and gave this address. AI drafted it from the answers and Dan Pearson checked it before it was sent. It's the last email about this and doesn't put you on a list. If it wasn't you, ignore it.";

export function triageEmail(
  resultId: string,
  answers: ScorecardAnswers,
  content: TriageContent,
  postalAddress = ''
): ReportEmail {
  const { rung, reason } = scoreAnswers(answers);
  const body: Block[] = [
    ...(content.note ? [{ paragraph: content.note }] : []),
    { heading: `Rung ${rung}: ${RUNGS[rung].name}` },
    { paragraph: reason },
    ...(content.findings.length ? [{ heading: 'What stands out' }] : []),
    ...content.findings.map(({ cite, text }) => ({
      paragraph: `${CITATIONS.get(cite)}: ${text}`,
    })),
    ...(content.firstFix
      ? [{ heading: 'Fix this first' }, { paragraph: content.firstFix.text }]
      : []),
    { paragraph: 'If something here looks wrong for your team, reply and tell me.' },
    {
      link: `https://danpearson.net/tools/crm-automation-scorecard/r/${resultId}`,
      label: 'Open this result',
    },
  ];
  return layoutEmail(
    `Your CRM scorecard: what I'd fix first`,
    body,
    [TRIAGE_FOOTER, postalAddress].filter(Boolean)
  );
}
