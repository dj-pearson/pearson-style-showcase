import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import bans from '../voice-bans.json';

const { neverSays } = JSON.parse(
  readFileSync('services/voice-engine/voice/danpearson.voice.json', 'utf8')
) as { neverSays: string[] };

describe('voice-bans.json', () => {
  it('names its source and holds every term the voice engine bans', () => {
    expect(bans._source).toContain('hub/voices/danpearson.json');
    const listed = new Set([...bans.enforced, ...bans.pending].map((t) => t.toLowerCase()));
    expect(neverSays.filter((term) => !listed.has(term.toLowerCase()))).toEqual([]);
  });

  it('has each term once', () => {
    const all = [...bans.enforced, ...bans.reviewOnly, ...bans.pending].map((t) => t.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
  });
});
