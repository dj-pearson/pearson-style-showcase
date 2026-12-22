import { describe, expect, it } from 'vitest';
// @ts-expect-error - plain .mjs script, no types
import { parseNote, parseStory, planImport, storyBody } from '../voice/import-story-bank.mjs';

const FOLDER = 'scripts/__tests__/fixtures/story-bank';

const refs = (plan: { insert: { source_ref: string }[] }) => plan.insert.map((s) => s.source_ref);

describe('import-story-bank', () => {
  it('reads frontmatter and body', () => {
    expect(parseNote('---\nstatus: active\n---\nBody here.\n')).toEqual({
      data: { status: 'active' },
      body: 'Body here.',
    });
  });

  it('takes the story from the last json block, CRLF or not', () => {
    const body = '```json\n{"id":"old"}\n```\n\ntext\n\n```json\n{"id":"new"}\n```';
    expect(parseStory(body)).toEqual({ id: 'new' });
    expect(parseStory(body.replace(/\n/g, '\r\n'))).toEqual({ id: 'new' });
    expect(parseStory('No block.')).toBeNull();
    expect(parseStory('```json\n[1]\n```').error).toBeTruthy();
  });

  it('keeps numbers whether they are a string, a list or a map', () => {
    expect(storyBody({ numbers: '29 locations' })).toBe('Numbers: 29 locations');
    expect(storyBody({ numbers: ['a', 'b'] })).toBe('Numbers: a; b');
    expect(storyBody({ numbers: { months: 0 } })).toBe('Numbers: months: 0');
    expect(storyBody({ clientNamed: true, numbers: null })).toBe('');
  });

  it('imports confirmed stories, skips and counts the rest', async () => {
    const plan = await planImport(FOLDER);
    expect(plan.insert).toEqual([
      {
        body: 'A client asked for the export before the import.\nOutcome: We exported first.\nNumbers: files: 2\nThe client may be named.',
        tracks: ['platform'],
        products: [],
        confirmed: true,
        source: 'vault-import',
        source_ref: 'sub/export.md',
      },
      {
        body: 'Tried tacos tonight.\nSaid: only the shell\nOutcome: Ate the shell.\nNumbers: 1 taco',
        tracks: ['eatpal'],
        products: ['eatpal'],
        confirmed: true,
        source: 'vault-import',
        source_ref: 'tacos.md',
      },
    ]);
    // Confirmed in the frontmatter only, which is not where the hub records it.
    expect(plan.unconfirmed).toBe(1);
    expect(plan.unreadable.map((n: { ref: string }) => n.ref)).toEqual(['broken.md']);
  });

  it('does not duplicate a note already imported', async () => {
    const plan = await planImport(FOLDER, new Set(['tacos.md']));
    expect(refs(plan)).toEqual(['sub/export.md']);
    expect(plan.alreadyImported).toBe(1);
  });
});
