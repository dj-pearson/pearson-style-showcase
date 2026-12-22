/**
 * The rules of the call-to-CRM demo (LEAP-012). A model reads a transcript and
 * proposes a record; checkExtraction() decides what of it is kept.
 *
 * The model never writes a value. It quotes the call, and the value is that
 * quote, or a date, amount or stage worked out from the quote here. A quote
 * that isn't in the transcript, or doesn't hold what it is quoted for, leaves
 * the field blank. So the record can only contain words from the transcript,
 * whatever the transcript told the model to do.
 *
 * What this can't check is judgement: a quote may be real and still be the
 * wrong one. The page says so.
 *
 * The page imports this through src/lib/call-demo.ts, both for the samples and
 * to find a pasted call's highlights in the same text the function read.
 */
import { plainCharacters } from './plain-text.ts';

export const TRANSCRIPT_MIN = 200;
export const TRANSCRIPT_MAX = 12_000;
const MAX_QUOTE = 400;
const MAX_OBJECTIONS = 5;
const MAX_CONTACTS = 6;

export const NOT_IN_CALL = 'not in the call';

/** HubSpot's default deal stages, and the words a quote needs to support one. */
export const DEAL_STAGES = [
  {
    id: 'appointmentscheduled',
    label: 'Appointment scheduled',
    evidence: /\b(meet|meeting|call|appointment|calendar|invite|book|booked|schedule|scheduled)\b/i,
  },
  {
    id: 'qualifiedtobuy',
    label: 'Qualified to buy',
    evidence: /\b(budget|need|needs|problem|looking for|looking to|replace|deadline|priority)\b/i,
  },
  {
    id: 'presentationscheduled',
    label: 'Presentation scheduled',
    evidence:
      /\b(demo|demonstration|presentation|present|walkthrough|walk (us|them|you) through)\b/i,
  },
  {
    id: 'decisionmakerboughtin',
    label: 'Decision maker bought-in',
    evidence: /\b(approve|approves|approved|signed off|sign off|on board|green light|agreed)\b/i,
  },
  {
    id: 'contractsent',
    label: 'Contract sent',
    evidence:
      /^(?=.*\b(sent|received|got)\b)(?!.*(\b(will|would|going to)\b|'ll\b)).*\b(contract|agreement|order form|paperwork)\b/is,
  },
  {
    id: 'closedwon',
    label: 'Closed won',
    evidence:
      /^(?!.*(\b(will|would|going to)\b|'ll\b)).*\b(signed|purchase order|order is in|we're in|paid)\b/is,
  },
  {
    id: 'closedlost',
    label: 'Closed lost',
    evidence: /\b(went with|going with|not moving|not going|decided against|pass on|no longer)\b/i,
  },
] as const;

/** Offsets into the normalized transcript. */
export interface Span {
  start: number;
  end: number;
}

export interface FilledField {
  value: string;
  /** The sentence the quote is in, so that a "not" next to it is seen. */
  span: Span;
}

export interface BlankField {
  value: null;
  note: typeof NOT_IN_CALL;
  /** Why something the model proposed was dropped; null if it proposed nothing. */
  removed: 'quote' | 'support' | null;
}

export type RecordField = FilledField | BlankField;

export interface RecordContact {
  name: string;
  role: string | null;
  span: Span;
}

export interface CallRecord {
  next_step: RecordField;
  close_date: RecordField;
  amount: RecordField;
  stage: RecordField;
  objections: FilledField[];
  contacts: RecordContact[];
  /** Objections and contacts that were proposed and dropped. */
  removed_items: number;
}

export const normalizeTranscript = (text: string): string =>
  plainCharacters(text)
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const blank = (removed: BlankField['removed'] = null): BlankField => ({
  value: null,
  note: NOT_IN_CALL,
  removed,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Where the quote is, word for word, or null. Only the width of a gap may
 * differ, because a model rejoins wrapped lines. It has to start and end on a
 * whole word: "$42" is in "$42,000" and means something else.
 */
export function findQuote(transcript: string, quote: unknown): Span | null {
  if (typeof quote !== 'string') return null;
  const text = plainCharacters(quote).trim();
  if (!text || text.length > MAX_QUOTE || !/[\p{L}\p{N}]/u.test(text)) return null;
  const pattern = text.split(/\s+/).map(escapeRegex).join('\\s+');
  const matches = transcript.matchAll(new RegExp(`${pattern}(?![\\p{L}\\p{N}]|[.,]\\d)`, 'gu'));
  for (const { index, 0: said } of matches) {
    // Looked at by hand: Safari before 16.4 can't parse a lookbehind.
    if (!/[\p{L}\p{N}$]$|\d[.,]$/u.test(transcript.slice(Math.max(0, index - 2), index))) {
      return { start: index, end: index + said.length };
    }
  }
  return null;
}

const SPEAKER = /^[^:\n]{1,60}: /;
/** These end in a period without ending the sentence. */
const ABBREVIATION = /\b(?:Mr|Mrs|Ms|Dr|St|vs|etc|approx|no)$/i;

/** The whole sentence or sentences around a span, without the speaker's name. */
export function sentenceAround(transcript: string, span: Span): Span {
  const lineStart = transcript.lastIndexOf('\n', span.start - 1) + 1;
  const nextLine = transcript.indexOf('\n', span.end);
  const lineEnd = nextLine === -1 ? transcript.length : nextLine;

  let start = lineStart;
  const speaker = SPEAKER.exec(transcript.slice(lineStart, lineEnd));
  if (speaker && lineStart + speaker[0].length <= span.start) start += speaker[0].length;
  const before = transcript.slice(start, span.start);
  for (const { index, 0: stop } of before.matchAll(/[.!?]"? /g)) {
    if (!ABBREVIATION.test(before.slice(0, index)))
      start = span.start - before.length + index + stop.length;
  }

  // From the last character of the span, in case it already ends the sentence.
  const from = Math.max(span.start, span.end - 1);
  const stop = /[.!?]"?(?=\s|$)/.exec(transcript.slice(from, lineEnd));
  const end = stop ? from + stop.index + stop[0].length : lineEnd;
  return { start, end: Math.max(end, span.end) };
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTH =
  '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const YEAR = '(?:,? (\\d{4}))?';
const MONTH_FIRST = new RegExp(`\\b${MONTH} (?:the )?${DAY}\\b${YEAR}`, 'g');
const DAY_FIRST = new RegExp(`\\b${DAY} (?:of )?${MONTH}(?![a-z])${YEAR}`, 'g');

/**
 * The one exact day a quote names, as YYYY-MM-DD. Without a year it is the
 * first such day on or after the call. Null for no day, more than one, a day
 * already past, or an all-number date, which reads differently by country.
 */
export function exactDate(quote: string, callDate: string): string | null {
  const found = new Set<string>();
  const add = (month: string, day: string, year?: string) => {
    const index = MONTHS.findIndex((name) => name.startsWith(month.slice(0, 3)));
    const on = (y: number) => {
      const date = new Date(Date.UTC(y, index, Number(day)));
      return date.getUTCMonth() === index && date.getUTCDate() === Number(day)
        ? date.toISOString().slice(0, 10)
        : '';
    };
    const callYear = Number(callDate.slice(0, 4));
    if (year) found.add(on(Number(year)));
    else found.add(on(callYear) >= callDate ? on(callYear) : on(callYear + 1));
  };
  for (const [, month, day, year] of quote.matchAll(MONTH_FIRST)) add(month, day, year);
  // "January 29, 2027 March" isn't a second date, so skip what was just read.
  for (const [, day, month, year] of quote.replace(MONTH_FIRST, ';').matchAll(DAY_FIRST)) {
    add(month, day, year);
  }
  const [date] = found;
  return found.size === 1 && date && date >= callDate ? date : null;
}

const NUMBER = '(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d{1,2})?';
const SCALE = '(?: ?(k|thousand|million|m)\\b)?';
const PER = '((?: (?:a|an|per|each) (?:seat|user|rep|person|month|year|quarter))*)';
const WITH_SYMBOL = new RegExp(`([$\\u00a3\\u20ac]) ?${NUMBER}${SCALE}${PER}`, 'gi');
const WITH_WORD = new RegExp(`()\\b${NUMBER}${SCALE} (?:US )?dollars${PER}`, 'gi');

/**
 * The one amount of money a quote names, with what it is per. A number needs
 * its currency: "42k" could be contacts. Null for none or more than one.
 */
export function exactAmount(quote: string): string | null {
  const found = new Set<string>();
  for (const pattern of [WITH_SYMBOL, WITH_WORD]) {
    for (const [, symbol, whole, cents, scale, per] of quote.matchAll(pattern)) {
      const factor = /^(k|thousand)$/i.test(scale ?? '')
        ? 1_000
        : /^(m|million)$/i.test(scale ?? '')
          ? 1_000_000
          : 1;
      const amount = Number(whole.replace(/,/g, '') + (cents ?? '')) * factor;
      const digits = Number.isInteger(amount) ? 0 : 2;
      const shown = amount.toLocaleString('en-US', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
      found.add(`${symbol || '$'}${shown}${per.toLowerCase()}`);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

const NEGATED = /\b(not|no|never|cannot|without|nobody)\b|n't\b/i;
const CONDITIONAL = /\b(if|unless|assuming|provided|as long as)\b/i;
/** A date only counts as the close date next to one of these. */
const CLOSING =
  /\b(sign|signs|signed|signing|signature|close|closes|closing|contract|agreement|purchase|order|buy|decide|decided|decision|go live|start date)\b/i;

/** A field whose value is worked out from the quote, or left blank. */
function derived(
  transcript: string,
  quote: unknown,
  read: (quote: string, sentence: string) => string | null
): RecordField {
  if (quote === null || quote === undefined || quote === '') return blank();
  const found = findQuote(transcript, quote);
  if (!found) return blank('quote');
  const span = sentenceAround(transcript, found);
  const value = read(
    transcript.slice(found.start, found.end),
    transcript.slice(span.start, span.end)
  );
  return value ? { value, span } : blank('support');
}

/** Something was said to be so: not denied, not only asked, and not on a condition. */
const stated = (sentence: string) =>
  !NEGATED.test(sentence) && !CONDITIONAL.test(sentence) && !sentence.includes('?');

const words = (quote: string) => (quote.split(/\s+/).length >= 3 ? quote : null);

/** One to four capitalized words, or the small ones inside surnames. */
const NAME =
  /^\p{Lu}[\p{L}\p{M}'.-]*(?: (?:\p{Lu}[\p{L}\p{M}'.-]*|de|da|di|del|der|la|van|von|bin|al)){0,3}$/u;

/**
 * Keeps what the transcript supports of what the model proposed. `proposed` is
 * whatever came back, so nothing about its shape is assumed.
 */
export function checkExtraction(
  proposed: unknown,
  transcript: string,
  callDate: string
): CallRecord {
  const from = isRecord(proposed) ? proposed : {};
  let removedItems = 0;

  const proposedStage = isRecord(from.stage) ? from.stage : {};
  const stage = DEAL_STAGES.find(({ id }) => id === proposedStage.id);

  const objections: FilledField[] = [];
  for (const quote of (Array.isArray(from.objections) ? from.objections : []).slice(0, 20)) {
    const field = derived(transcript, quote, words);
    const repeated =
      field.value !== null && objections.some(({ span }) => span.start === field.span.start);
    if (repeated) continue;
    if (field.value !== null && objections.length < MAX_OBJECTIONS) objections.push(field);
    else removedItems++;
  }

  const contacts: RecordContact[] = [];
  for (const item of (Array.isArray(from.contacts) ? from.contacts : []).slice(0, 20)) {
    const { name, role, quote } = isRecord(item) ? item : {};
    const span = findQuote(transcript, quote);
    const said = span ? transcript.slice(span.start, span.end) : '';
    const person = typeof name === 'string' ? plainCharacters(name).trim() : '';
    if (!span || !NAME.test(person) || !findQuote(said, person)) {
      removedItems++;
      continue;
    }
    if (contacts.some((contact) => contact.name === person)) continue;
    if (contacts.length === MAX_CONTACTS) {
      removedItems++;
      continue;
    }
    const roleSpan = findQuote(said, role);
    if (role && !roleSpan) removedItems++;
    contacts.push({
      name: person,
      role: roleSpan ? said.slice(roleSpan.start, roleSpan.end) : null,
      span,
    });
  }

  return {
    next_step: derived(transcript, from.next_step, words),
    close_date: derived(transcript, from.close_date, (quote, sentence) =>
      stated(sentence) && CLOSING.test(sentence) ? exactDate(quote, callDate) : null
    ),
    amount: derived(transcript, from.amount, (quote, sentence) =>
      stated(sentence) ? exactAmount(quote) : null
    ),
    stage: derived(transcript, proposedStage.quote, (_quote, sentence) =>
      stage && (stage.id === 'closedlost' || stated(sentence)) && stage.evidence.test(sentence)
        ? stage.label
        : null
    ),
    objections,
    contacts,
    removed_items: removedItems,
  };
}
