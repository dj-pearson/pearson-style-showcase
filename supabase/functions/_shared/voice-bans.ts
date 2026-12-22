/**
 * Finds the terms in src/lib/voice-bans.json. The admin screen highlights with
 * it and generate-audit-triage refuses to send with it, so both read one list.
 * The image gets that file by its own COPY line in the Dockerfile.
 */
import bans from '../../../src/lib/voice-bans.json' with { type: 'json' };

export interface TermHit {
  term: string;
  start: number;
  end: number;
  /** False for a word that is only wrong when it's decoration. */
  blocks: boolean;
}

/** The term as a whole word or phrase, with the usual endings on its last word. */
function pattern(term: string): RegExp {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['\u2019]");
  const body = /e$/i.test(term)
    ? `${escaped.slice(0, -1)}(?:e|es|ed|er|ers|ely|ing)`
    : /[a-z]$/i.test(term)
      ? `${escaped}(?:s|es|ed|er|ers|ly|ing)?`
      : escaped;
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu');
}

const PATTERNS = [
  ...bans.enforced.map((term) => ({ term, blocks: true, re: pattern(term) })),
  ...bans.reviewOnly.map((term) => ({ term, blocks: false, re: pattern(term) })),
];

/** Every hit in reading order, none overlapping: the longest wins. */
export function findVoiceBans(text: string): TermHit[] {
  const hits = PATTERNS.flatMap(({ term, blocks, re }) =>
    Array.from(text.matchAll(re), (match) => {
      // Always set; older TypeScript, which the edge image has, types it optional.
      const start = match.index ?? 0;
      return { term, start, end: start + match[0].length, blocks };
    })
  ).sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: TermHit[] = [];
  for (const hit of hits) {
    if (hit.start >= (kept.at(-1)?.end ?? 0)) kept.push(hit);
  }
  return kept;
}
