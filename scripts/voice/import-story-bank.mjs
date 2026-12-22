#!/usr/bin/env node
/**
 * One-time import of confirmed Story Bank notes from the Hermes vault into
 * voice_stories (VOICE-005).
 *
 *   node scripts/voice/import-story-bank.mjs <folder> [--apply]
 *
 * Without --apply it prints what it would insert and writes nothing.
 * With --apply it needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (from
 * Infisical: `infisical run -- node scripts/voice/import-story-bank.mjs ...`).
 *
 * The note shape is the one the hub writes (Server repo,
 * hub/server/social/stories.js): frontmatter holds status, project, type,
 * title and tags, and the story is the last ```json block in the body, with
 * id, pillar, situation, said, outcome, numbers, source, clientNamed, captured
 * and confirmed. Only `"confirmed": true` in that block counts. A folder of
 * other notes imports nothing.
 *
 * Re-running never duplicates: each note's vault-relative path is stored as
 * source_ref and notes already imported are skipped.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse as parseYaml } from 'yaml';

const TRACKS = ['gradethread', 'eatpal', 'platform'];
const PRODUCTS = ['gradethread', 'eatpal', 'brikly', 'printyx', 'agentbio'];

export function parseNote(text) {
  const m = text.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: text.trim() };
  const data = parseYaml(m[1]) ?? {};
  return { data: typeof data === 'object' ? data : {}, body: m[2].trim() };
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) yield full;
  }
}

const asList = (v) =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
    .map((x) => String(x).trim().toLowerCase())
    .filter(Boolean);

/**
 * The story object in a hub note: the last ```json block of the body. Null
 * when there is no such block, `{ error }` when it is there but can't be read.
 */
export function parseStory(body) {
  const blocks = [...body.matchAll(/^```json[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gm)];
  if (!blocks.length) return null;
  try {
    const story = JSON.parse(blocks.at(-1)[1]);
    if (story && typeof story === 'object' && !Array.isArray(story)) return story;
    return { error: 'the json block is not an object' };
  } catch (err) {
    return { error: err.message };
  }
}

/** One field as text: a string as it is, a list joined, a map as "key: value". */
function asText(value) {
  if (value === null || value === undefined || value === false) return '';
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join('; ');
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([k, v]) => [k, asText(v)])
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');
  }
  return String(value).trim();
}

/**
 * The text stored in voice_stories.body. The engine may state only what is in
 * it, so every factual field goes in, labelled where the label carries
 * meaning. Clients stay anonymous unless the text says otherwise.
 */
export function storyBody(story) {
  const line = (label, value) => {
    const text = asText(value);
    return text && `${label}${text}`;
  };
  const facts = [
    line('', story.situation),
    line('Said: ', story.said),
    line('Outcome: ', story.outcome),
    line('Numbers: ', story.numbers),
  ].filter(Boolean);
  if (facts.length && story.clientNamed === true) facts.push('The client may be named.');
  return facts.join('\n');
}

/**
 * Plan the import: which notes become stories, which are skipped and why.
 * `existingRefs` is the set of source_ref values already in voice_stories.
 * Tracks and products come from the note's tags where a tag is one of ours;
 * the hub's pillars are a different list and are not mapped.
 */
export async function planImport(folder, existingRefs = new Set()) {
  const plan = { insert: [], unconfirmed: 0, alreadyImported: 0, empty: 0, unreadable: [] };
  for await (const file of walk(folder)) {
    const ref = relative(folder, file).split(sep).join('/');
    const { data, body } = parseNote(await readFile(file, 'utf8'));
    const story = parseStory(body);
    if (story?.error) {
      plan.unreadable.push({ ref, error: story.error });
      continue;
    }
    if (story?.confirmed !== true) {
      plan.unconfirmed += 1;
      continue;
    }
    if (existingRefs.has(ref)) {
      plan.alreadyImported += 1;
      continue;
    }
    const text = storyBody(story);
    if (!text) {
      plan.empty += 1;
      continue;
    }
    const tags = asList(data.tags);
    plan.insert.push({
      body: text,
      tracks: TRACKS.filter((t) => tags.includes(t)),
      products: PRODUCTS.filter((p) => tags.includes(p)),
      confirmed: true,
      source: 'vault-import',
      source_ref: ref,
    });
  }
  plan.insert.sort((a, b) => a.source_ref.localeCompare(b.source_ref));
  return plan;
}

async function main() {
  const argv = process.argv.slice(2);
  const args = { apply: argv.includes('--apply'), folder: argv.find((a) => !a.startsWith('--')) };
  const unknown = argv.filter((a) => a !== '--apply' && a !== args.folder);
  if (!args.folder || unknown.length) {
    console.error('usage: import-story-bank.mjs <folder> [--apply]');
    process.exit(2);
  }
  let db = null;
  let existing = new Set();
  if (args.apply) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      console.error('--apply needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
      process.exit(1);
    }
    const { createClient } = await import('@supabase/supabase-js');
    db = createClient(url, key, { auth: { persistSession: false } });
    const { data, error } = await db
      .from('voice_stories')
      .select('source_ref')
      .not('source_ref', 'is', null);
    if (error) throw new Error(`read voice_stories: ${error.message}`);
    existing = new Set(data.map((r) => r.source_ref));
  }
  const plan = await planImport(args.folder, existing);
  for (const { ref, error } of plan.unreadable) console.error(`unreadable  ${ref}  ${error}`);
  for (const s of plan.insert) {
    const unused =
      s.tracks.length || s.products.length
        ? ''
        : '  (no track or product: set one in the Story Bank tab or no post will use it)';
    console.log(
      `${args.apply ? 'insert' : 'would insert'}  ${s.source_ref}  [${s.tracks.join(',')}] ${s.body.slice(0, 80).replace(/\s+/g, ' ')}${unused}`
    );
  }
  if (args.apply && plan.insert.length) {
    const { error } = await db.from('voice_stories').insert(plan.insert);
    if (error) throw new Error(`insert: ${error.message}`);
  }
  console.log(
    `\n${plan.insert.length} to insert, ${plan.alreadyImported} already imported, ${plan.unconfirmed} not confirmed (skipped), ${plan.empty} empty, ${plan.unreadable.length} unreadable${args.apply ? '' : '. Dry run: pass --apply to write.'}`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
