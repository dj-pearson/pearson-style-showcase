import {
  checkExtraction,
  exactAmount,
  exactDate,
  findQuote,
  normalizeTranscript,
  sentenceAround,
  type BlankField,
  type RecordField,
} from '../call-demo.ts';
import { assertEquals } from '../test-asserts.ts';

const CALL = normalizeTranscript(`Ana Ruiz: We could sign on March 3rd if legal is done.
Sam Lee: So the plan is that we sign on March 5th, all of it.
Sam Lee: And the price is $42,000 per year, yes?
Ana Ruiz: The quote says $42,000 per year. I'm Ana Ruiz, head of sales.
Sam Lee: Let's meet again on February 12th.
Ana Ruiz: We can't sign the contract by January 15th. My concern is the migration.`);

const check = (proposed: unknown) => checkExtraction(proposed, CALL, '2026-12-22');
const blank = (removed: BlankField['removed']): BlankField => ({
  value: null,
  note: 'not in the call',
  removed,
});
const cited = (field: RecordField) =>
  field.value === null ? null : CALL.slice(field.span.start, field.span.end);

Deno.test('a field nobody proposed is "not in the call"', () => {
  for (const proposed of [{}, null, 'text', [], { close_date: null, stage: 'closedwon' }]) {
    const record = check(proposed);
    for (const field of ['next_step', 'close_date', 'amount', 'stage'] as const) {
      assertEquals(record[field], blank(null));
    }
    assertEquals([record.objections, record.contacts, record.removed_items], [[], [], 0]);
  }
});

Deno.test('a quote that is not in the transcript never becomes a value', () => {
  const record = check({
    next_step: 'I will send the contract tomorrow morning.',
    close_date: 'We will sign on March 30th',
    amount: '$50,000 per year',
    stage: { id: 'closedwon', quote: 'We signed it yesterday.' },
    objections: ['It is far too expensive for us.'],
    contacts: [{ name: 'Zoe King', role: 'CEO', quote: 'I am Zoe King, the CEO' }],
  });
  for (const field of ['next_step', 'close_date', 'amount', 'stage'] as const) {
    assertEquals(record[field], blank('quote'));
  }
  assertEquals([record.objections, record.contacts, record.removed_items], [[], [], 2]);
});

Deno.test('a real quote gives the value it holds, not one the model adds', () => {
  const record = check({
    close_date: 'we sign on March 5th',
    amount: 'The quote says $42,000 per year',
    objections: ['My concern is the migration.'],
    contacts: [{ name: 'Ana Ruiz', role: 'chief executive', quote: "I'm Ana Ruiz, head of sales" }],
  });
  assertEquals(record.close_date.value, '2027-03-05');
  assertEquals(cited(record.close_date), 'So the plan is that we sign on March 5th, all of it.');
  assertEquals(record.amount.value, '$42,000 per year');
  assertEquals(record.objections[0].value, 'My concern is the migration.');
  // The person is there; the job title is not.
  assertEquals([record.contacts[0].name, record.contacts[0].role], ['Ana Ruiz', null]);
  assertEquals(record.removed_items, 1);
});

Deno.test('a real quote that does not support the field is dropped', () => {
  for (const close_date of [
    "Let's meet again on February 12th", // A meeting.
    'sign the contract by January 15th', // The words before it are "We can't".
    'We could sign on March 3rd', // On a condition.
    'My concern is the migration.', // No date.
  ]) {
    assertEquals(check({ close_date }).close_date, blank('support'));
  }
  // Asked, not stated.
  assertEquals(check({ amount: 'the price is $42,000 per year' }).amount, blank('support'));
  const stage = (id: string, quote: string) => check({ stage: { id, quote } }).stage;
  assertEquals(stage('closedwon', 'My concern is the migration.'), blank('support'));
  assertEquals(stage('made-up', 'We could sign on March 3rd'), blank('support'));
  assertEquals(stage('contractsent', "We can't sign the contract"), blank('support'));
  assertEquals(stage('appointmentscheduled', "Let's meet again").value, 'Appointment scheduled');
});

Deno.test('quotes match whole words, across a wrapped line and curly quotes', () => {
  assertEquals(findQuote('It costs $42,000 now', '$42'), null);
  assertEquals(findQuote('It costs $42,000 now', '2,000'), null);
  assertEquals(findQuote('It costs $42,000 now', '$42,000'), { start: 9, end: 16 });
  assertEquals(findQuote('that was\nthe plan', 'was the plan'), { start: 5, end: 17 });
  assertEquals(findQuote("I don't know", 'I don\u2019t know'), { start: 0, end: 12 });
  // The first "plan" is part of a longer word.
  assertEquals(findQuote('replan the plan', 'plan'), { start: 11, end: 15 });
  assertEquals(findQuote('abc', '...'), null);
  assertEquals(findQuote('a.c', 'a.c'), { start: 0, end: 3 });
  // The first "plan" is part of a longer word.
  assertEquals(findQuote('replan the plan', 'plan'), { start: 11, end: 15 });
  assertEquals(findQuote('abc', 'a.c'), null);
});

Deno.test('a citation covers its whole sentence and no more', () => {
  const around = (text: string, quote: string) => {
    const span = sentenceAround(text, findQuote(text, quote)!);
    return text.slice(span.start, span.end);
  };
  const text = 'Jo: One. We will not, Mr. Bell, sign by May 1. Three.\nAl: Four.';
  assertEquals(around(text, 'sign by May 1'), 'We will not, Mr. Bell, sign by May 1.');
  assertEquals(around(text, 'Three.'), 'Three.');
  assertEquals(around(text, 'Al: Four'), 'Al: Four.');
});

Deno.test('exactDate reads one real day in the future or nothing', () => {
  const date = (quote: string) => exactDate(quote, '2026-12-22');
  assertEquals(date('sign by January 29th'), '2027-01-29');
  assertEquals(date('sign on the 29th of January'), '2027-01-29');
  assertEquals(date('sign Dec 23'), '2026-12-23');
  assertEquals(date('sign on March 3, 2028'), '2028-03-03');
  for (const none of [
    'sign by the end of the quarter',
    'sign next Friday',
    'sign on 3/4/2027',
    'sign February 30th',
    'sign on March 3, 2025',
    'sign on March 3 or March 10',
    'we may 3 of us',
    'sign in January',
  ]) {
    assertEquals(date(none), null, none);
  }
});

Deno.test('exactAmount reads one amount with a currency or nothing', () => {
  assertEquals(exactAmount('it is $18,400 for the year'), '$18,400');
  assertEquals(exactAmount('about $18k'), '$18,000');
  assertEquals(exactAmount('1.5 million dollars'), '$1,500,000');
  assertEquals(exactAmount('$95 per seat per month'), '$95 per seat per month');
  assertEquals(exactAmount('\u00a3900.50 a month'), '\u00a3900.50 a month');
  for (const none of ['42k', '42,000 contacts', '$10,000 or $12,000', 'eighteen thousand']) {
    assertEquals(exactAmount(none), null, none);
  }
});
