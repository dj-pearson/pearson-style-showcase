/**
 * Finding what the published articles say about a question (LEAP-019). No
 * model and no randomness: the same question always finds the same passages.
 */
import { ASK_DAN_CORPUS, type CorpusSource } from './ask-dan-corpus.generated.ts';
import { plainCharacters } from './plain-text.ts';

export interface Passage {
  slug: string;
  heading: string;
  text: string;
  /** Its place in the corpus, so quotes can be put back in reading order. */
  position: number;
}

export const MAX_FOUND = 8;

/**
 * How much of the question the best passage must cover, counting rare words
 * for more. Below it the question is about something else, and nothing is
 * found. The model can still say no to what passes.
 */
const MIN_COVERAGE = 0.4;

const STOPWORDS = new Set(
  `a about after all also am an and any are as at be because been before being but by can could did
  do does doing for from get give good has have having he help her here him his how i if in into is
  it its just know let like make many may me more most much my need no not now of on one only or
  other our out over own please really same say she should so some still such tell than that the
  their them then there these they thing think this those to too up us use very want was way we
  were what when where which while who why will with without work would you your dan pearson`.split(
    /\s+/
  )
);

/** Words a visitor uses for something the articles call by another name. */
const SAME_AS: Record<string, string> = {
  charg: 'cost',
  expens: 'cost',
  fee: 'cost',
  pric: 'cost',
  sfdc: 'salesforc',
  salespeopl: 'rep',
  salespeople: 'rep',
  seller: 'rep',
};

function stem(word: string): string {
  let root = word;
  if (root.length > 4) root = root.replace(/ies$/, 'y').replace(/([^su])s$/, '$1');
  if (root.length > 5) root = root.replace(/(?:ations?|ions?|ing|ed|ly)$/, '');
  if (root.length > 3) root = root.replace(/e$/, '');
  root = root.replace(/([bdgklmnprt])\1$/, '$1');
  // "automate" and "automation" leave automat and autom.
  root = root.replace(/^autom.*$/, 'autom');
  return SAME_AS[root] ?? root;
}

export const terms = (text: string): string[] =>
  (
    text
      .toLowerCase()
      .replace(/'s\b/g, '')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
    .filter((word) => (word.length > 1 || /\p{N}/u.test(word)) && !STOPWORDS.has(word))
    .map(stem);

interface Indexed {
  passage: Passage;
  counts: Map<string, number>;
  length: number;
}

const K1 = 1.2;
const B = 0.6;

export function buildSearch(corpus: CorpusSource[]) {
  const index: Indexed[] = [];
  const seenIn = new Map<string, number>();
  for (const { slug, title, passages } of corpus) {
    for (const { heading, text } of passages) {
      // The heading counts twice: it says what the passage is about.
      const all = [...terms(text), ...terms(heading), ...terms(heading), ...terms(title)];
      const counts = new Map<string, number>();
      for (const term of all) counts.set(term, (counts.get(term) ?? 0) + 1);
      for (const term of counts.keys()) seenIn.set(term, (seenIn.get(term) ?? 0) + 1);
      index.push({
        passage: { slug, heading, text, position: index.length },
        counts,
        length: all.length,
      });
    }
  }
  const average = index.reduce((sum, { length }) => sum + length, 0) / index.length;
  /** High for a rare word, highest for one the articles never use. */
  const weight = (term: string) => {
    const n = seenIn.get(term) ?? 0;
    return Math.log(1 + (index.length - n + 0.5) / (n + 0.5));
  };

  return (question: string): Passage[] => {
    const wanted = [...new Set(terms(question))];
    const total = wanted.reduce((sum, term) => sum + weight(term), 0);
    if (total === 0) return [];

    return index
      .map(({ passage, counts, length }) => {
        let score = 0;
        let covered = 0;
        for (const term of wanted) {
          const count = counts.get(term);
          if (!count) continue;
          covered += weight(term);
          score +=
            (weight(term) * count * (K1 + 1)) / (count + K1 * (1 - B + (B * length) / average));
        }
        return { passage, score, coverage: covered / total };
      })
      .filter(({ coverage }) => coverage >= MIN_COVERAGE)
      .sort((a, b) => b.score - a.score || a.passage.position - b.passage.position)
      .slice(0, MAX_FOUND)
      .map(({ passage }) => passage);
  };
}

export const findPassages = buildSearch(ASK_DAN_CORPUS);

export const sourceOf = (slug: string) => ASK_DAN_CORPUS.find((source) => source.slug === slug);

const AT = String.raw`(?:@|\s*[([]\s*at\s*[)\]]\s*|\s+at\s+)`;
const DOT = String.raw`(?:\.|\s*[([]\s*dot\s*[)\]]\s*|\s+dot\s+)`;
const EMAIL = new RegExp(String.raw`[^\s@<>"]+@[^\s@<>"]+`, 'g');
const SPELLED_EMAIL = new RegExp(
  String.raw`[\w.+-]+${AT}[\w-]+(?:${DOT}[\w-]+)*${DOT}(?:com|net|org|io|co|uk|us|biz|info|edu|gov|ai|app|dev)\b`,
  'gi'
);
/** Nine digits or more with phone punctuation between them, or 555-1234. */
const PHONE = /\+?\(?\d(?:[\s().\-/]{0,3}\d){8,}|\b\d{3}[-.\s]\d{4}\b/g;

/** Takes out what could reach a person. Names it can't recognize. */
export const redactContacts = (text: string): string =>
  plainCharacters(text.normalize('NFKC'))
    .replace(EMAIL, '[email removed]')
    .replace(SPELLED_EMAIL, '[email removed]')
    .replace(PHONE, '[number removed]')
    .replace(/\s+/g, ' ')
    .trim();
