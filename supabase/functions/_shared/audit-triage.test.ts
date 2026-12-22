import { assert, assertEquals, assertStringIncludes, assertThrows } from './test-asserts.ts';
import {
  blockingTerms,
  CITATIONS,
  filterDraft,
  parseEdited,
  publishedFirstFix,
  reviewNotes,
  triageEmail,
  triagePrompt,
} from './audit-triage.ts';
import { SCORECARD_CHECKS, type ScorecardAnswers } from './scorecard.ts';
import { findVoiceBans } from './voice-bans.ts';

const low: ScorecardAnswers = Object.fromEntries(SCORECARD_CHECKS.map(({ id }) => [id, 1]));
const top: ScorecardAnswers = Object.fromEntries(
  SCORECARD_CHECKS.map(({ id, choices }) => [id, choices.length - 1])
);

Deno.test('every check and failure mode in the published method can be cited', () => {
  assertEquals(CITATIONS.size, 12 + 5);
  assertEquals(CITATIONS.get('call-logging'), 'Call and meeting logging');
  assertEquals(CITATIONS.get('mode:the-workflow-thicket'), 'The workflow thicket');
});

Deno.test('a finding without a valid citation is dropped, and the drop is recorded', () => {
  const { content, dropped } = filterDraft(
    {
      findings: [
        { cite: 'call-logging', text: ' Most calls never reach the CRM. ' },
        { cite: 'churn-risk', text: 'You will lose customers.' },
        { text: 'Buy a new CRM.' },
        { cite: 'Call and meeting logging', text: 'The name is not the id.' },
        { cite: 'mode:the-workflow-thicket', text: 'This may apply to you.' },
        { cite: 'call-logging', text: 'Again.' },
        'just a string',
        { cite: 'routing', text: '' },
      ],
      firstFix: { cite: 'call-logging', text: 'Log calls automatically.' },
    },
    low
  );
  assertEquals(content.findings, [
    { cite: 'call-logging', text: 'Most calls never reach the CRM.' },
    { cite: 'mode:the-workflow-thicket', text: 'This may apply to you.' },
  ]);
  assertEquals(content.firstFix, { cite: 'call-logging', text: 'Log calls automatically.' });
  assertEquals(dropped, [
    {
      cite: 'churn-risk',
      text: 'You will lose customers.',
      reason: 'cites something that is not in the published method',
    },
    { cite: null, text: 'Buy a new CRM.', reason: 'cites nothing' },
    {
      cite: 'Call and meeting logging',
      text: 'The name is not the id.',
      reason: 'cites something that is not in the published method',
    },
    { cite: 'call-logging', text: 'Again.', reason: 'cites the same thing as an earlier finding' },
    { cite: null, text: '"just a string"', reason: 'cites nothing' },
    { cite: 'routing', text: '', reason: 'has no text' },
  ]);
});

Deno.test('a fourth finding, an overlong one and one on a top answer are dropped', () => {
  const ids = ['call-logging', 'email-sync', 'stage-provenance', 'duplicates'];
  const { content, dropped } = filterDraft(
    {
      findings: [
        { cite: 'routing', text: 'x'.repeat(701) },
        { cite: 'handoff', text: 'You are slow.' },
        ...ids.map((cite) => ({ cite, text: 'Fine.' })),
      ],
    },
    { ...low, handoff: 3 }
  );
  assertEquals(
    content.findings.map(({ cite }) => cite),
    ids.slice(0, 3)
  );
  assertEquals(
    dropped.map(({ reason }) => reason),
    [
      'is longer than 700 characters',
      'cites a check they gave the top answer to',
      'comes after the first 3',
    ]
  );
});

Deno.test('a first fix that cannot be used becomes the published one', () => {
  for (const firstFix of [
    { cite: 'made-up', text: 'Do this.' },
    { cite: 'mode:the-workflow-thicket', text: 'Do this.' },
    { cite: 'call-logging' },
    'text',
  ]) {
    const { content, dropped } = filterDraft({ findings: [], firstFix }, low);
    assertEquals(content.firstFix, publishedFirstFix(low));
    assertEquals(dropped.length, 1);
    assert(dropped[0].reason.startsWith('first fix '));
  }
  assertEquals(filterDraft({ findings: [], firstFix: null }, top).content.firstFix, null);
});

Deno.test('an answer in another shape is an error, not an empty draft', () => {
  for (const raw of [null, 'text', {}, { findings: 'none' }]) {
    assertThrows(() => filterDraft(raw, low));
  }
});

const good = {
  note: '',
  findings: [{ cite: 'call-logging', text: 'Most calls never reach the CRM.' }],
  firstFix: { cite: 'call-logging', text: 'Log calls automatically.' },
};

Deno.test('an edit is checked by the same rules and refused instead of trimmed', () => {
  assertEquals(parseEdited(good, low), { content: good });
  const bad: unknown[] = [
    null,
    { ...good, note: undefined },
    { ...good, note: 'x'.repeat(701) },
    { ...good, findings: [{ cite: 'made-up', text: 'x' }] },
    { ...good, findings: [good.findings[0], good.findings[0]] },
    { ...good, findings: [{ cite: 'call-logging', text: ' ' }] },
    { ...good, firstFix: { cite: 'mode:the-workflow-thicket', text: 'x' } },
    { ...good, firstFix: null },
  ];
  for (const value of bad) assert('error' in parseEdited(value, low), JSON.stringify(value));
});

Deno.test('banned terms are found with their endings, and pending ones are not', () => {
  assertEquals(
    findVoiceBans('Leveraging a deep dive, we Streamlined it.').map(({ term }) => term),
    ['leverage', 'deep dive', 'streamline']
  );
  assertEquals(findVoiceBans('In today\u2019s market').length, 1);
  assertEquals(findVoiceBans('The secretary put a hacksaw on the dashboard.'), []);
  // LEAP-004 decides these; the site itself still says them.
  assertEquals(findVoiceBans('The capture layer, capture coverage and $2,500.'), []);
  assertEquals(blockingTerms({ ...good, note: 'Robust and holistic. Holistic!' }), ['holistic']);
});

Deno.test('the published fixes contain no term that would block sending', () => {
  for (const { fix } of SCORECARD_CHECKS) {
    assertEquals(
      findVoiceBans(`${fix.title}. ${fix.text}`).filter(({ blocks }) => blocks),
      []
    );
  }
});

Deno.test('a made-up figure and a made-up memory are pointed out', () => {
  assertEquals(reviewNotes(good, low), []);
  // 20 is in their answers; 37 is nowhere.
  const notes = reviewNotes(
    { ...good, note: "Get past 20%. I've seen 37% of teams stall here." },
    low
  );
  assertEquals(notes.length, 2);
  assertStringIncludes(notes[0], ': 37.');
  assertStringIncludes(notes[1], "I've seen");
});

Deno.test('the prompt has the answers, and says which checks are off limits', () => {
  const { user } = triagePrompt({ ...low, handoff: 3 });
  const { checks, failure_modes } = JSON.parse(user);
  assertEquals(checks.length, 12);
  assertEquals(failure_modes.length, 5);
  const handoff = checks.find((c: { cite: string }) => c.cite === 'handoff');
  assertEquals(handoff.answer, 'Under an hour');
  assert(!('published_fix' in handoff));
});

Deno.test('the email states the scored rung, names each citation and escapes the text', () => {
  const email = triageEmail(
    'an-id',
    low,
    { ...good, note: 'Hi <b>Jane</b>' },
    'Pearson Media, 1 Road'
  );
  assertStringIncludes(email.text, 'RUNG 0: MANUAL');
  assertStringIncludes(email.text, 'Call and meeting logging: Most calls never reach the CRM.');
  assertStringIncludes(email.text, 'Pearson Media, 1 Road');
  assertStringIncludes(email.html, 'Hi &lt;b&gt;Jane&lt;/b&gt;');
});
