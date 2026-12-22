/**
 * The checks and page facts of the series collections in content.mjs. A check
 * takes (entry, { dir }) and returns a list of problems; an empty list passes.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadTsModule } from './ts-module.mjs';
import { findAccountData, findCredentials, findCredentialsInProse } from './credential-scrub.mjs';

const crm = () => loadTsModule('src/lib/crm-automation.ts');

// --- time saved ------------------------------------------------------------

/** A measured figure says how it was measured. */
export function checkTimeSaved({ meta }) {
  return meta.time_saved_basis === 'measured' && !meta.time_saved_method
    ? ['a measured time_saved needs time_saved_method: who, over what period, against what']
    : [];
}

// --- workflow exports ------------------------------------------------------

/** How to tell each tool's export from any other JSON. Zapier and native builds have none. */
const EXPORT_SHAPES = {
  n8n: (json) => Array.isArray(json.nodes) && typeof json.connections === 'object',
  Make: (json) => Array.isArray(json.flow) && typeof json.metadata === 'object',
};

/**
 * Reads `export: <file>` from the exports folder beside the entry and refuses
 * it if it holds anything that looks like a credential. Unpublished entries
 * are checked too: the repository is public.
 *
 * The files stay in content/ and are copied to the site only for published
 * entries (scripts/prerender.mjs). In public/ they would ship regardless.
 */
export function checkExport(entry, { dir }) {
  const { meta, body } = entry;
  const problems = findCredentialsInProse(body).map((name) => `the text contains a ${name}`);
  if (meta.export === undefined) return problems;

  if (!/^[a-z0-9]+(?:[.-][a-z0-9]+)*\.json$/.test(meta.export)) {
    return [...problems, `export must be a .json file name, got "${meta.export}"`];
  }
  const isTool = EXPORT_SHAPES[meta.tool];
  if (!isTool) return [...problems, `${meta.tool} has no workflow export format to attach`];

  const path = join(dir, 'exports', meta.export);
  if (!existsSync(path)) return [...problems, `export file not found: ${path}`];
  const text = readFileSync(path, 'utf8');
  let json;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return [...problems, `${meta.export} is not JSON: ${error.message}`];
  }
  if (!json || !isTool(json)) problems.push(`${meta.export} is not a ${meta.tool} export`);

  for (const { pattern, path: where } of findCredentials(json)) {
    problems.push(`${meta.export}: ${pattern} at ${where}`);
  }
  for (const problem of findAccountData(json ?? {})) problems.push(`${meta.export}: ${problem}`);

  entry.download = { name: meta.export, source: path, bytes: Buffer.byteLength(text) };
  return problems;
}

// --- screenshots -----------------------------------------------------------

/** Width and height of a WebP file, or null when it is not one. */
export function webpSize(buffer) {
  if (buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WEBP') {
    return null;
  }
  switch (buffer.toString('latin1', 12, 16)) {
    case 'VP8X':
      return { width: buffer.readUIntLE(24, 3) + 1, height: buffer.readUIntLE(27, 3) + 1 };
    case 'VP8L': {
      const bits = buffer.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case 'VP8 ':
      return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    default:
      return null;
  }
}

/** The widest image src/lib/image-optimization.ts writes. */
const MAX_IMAGE_WIDTH = 1920;
const MIN_ALT = 10;

/**
 * Screenshots live in the images folder beside the entry and are written as
 * ![what it shows](images/name.webp). They must be WebP at most 1920 wide,
 * which is what the site's own optimiser produces, and carry alt text. The
 * path is rewritten to the published one with the size after a #, where
 * MarkdownRenderer reads it and lays the page out before the image arrives.
 */
export function checkImages(entry, { dir }) {
  const problems = [];
  const images = [];
  if (/<img\b/i.test(entry.body)) problems.push('write images as markdown, not <img>');

  entry.body = entry.body.replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (whole, alt, src) => {
    const name = src.match(/^images\/([a-z0-9]+(?:-[a-z0-9]+)*\.webp)$/)?.[1];
    if (alt.trim().length < MIN_ALT)
      problems.push(`image ${src} needs alt text saying what it shows`);
    if (!name) {
      problems.push(`image must be images/<name>.webp, got "${src}"`);
      return whole;
    }
    const path = join(dir, 'images', name);
    const size = existsSync(path) ? webpSize(readFileSync(path)) : undefined;
    if (!size) {
      problems.push(`image ${path} ${size === null ? 'is not a WebP file' : 'was not found'}`);
      return whole;
    }
    if (size.width > MAX_IMAGE_WIDTH) {
      problems.push(`image ${src} is ${size.width} wide; the most is ${MAX_IMAGE_WIDTH}`);
    }
    images.push({ name, source: path });
    return `![${alt}](/${dir.split(/[\\/]/).at(-1)}/images/${name}#${size.width}x${size.height})`;
  });
  entry.images = images;
  return problems;
}

// --- field notes -----------------------------------------------------------

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

/**
 * `story` names the Story Bank note, either in the vault or in the admin
 * table. The compile can read neither, so it checks the form only. The value
 * is never published.
 */
export function checkStory({ meta }) {
  return new RegExp(`^(?:vault:\\S.*\\.md|voice_stories:${UUID})$`).test(meta.story)
    ? []
    : ['story must be vault:<path to the note>.md or voice_stories:<id>'];
}

/** A note illustrates one rung of the Ladder or one of the named failure modes. */
export function checkFailureOrRung({ meta }) {
  const { rung, failure_mode: mode } = meta;
  if ((rung === undefined) === (mode === undefined)) {
    return ['missing rung or failure_mode: name exactly one'];
  }
  const { PIPELINE_AUTOMATION_LADDER, FAILURE_MODES } = crm();
  if (rung !== undefined) {
    return PIPELINE_AUTOMATION_LADDER.some((entry) => String(entry.rung) === rung)
      ? []
      : [`rung must be a rung of the Ladder, got "${rung}"`];
  }
  const names = FAILURE_MODES.map(({ name }) => name);
  return names.includes(mode) ? [] : [`failure_mode must be one of: ${names.join('; ')}`];
}

export function fieldNoteFacts({ meta }) {
  return [
    meta.rung !== undefined
      ? { label: 'Ladder rung', value: rungLabel(meta.rung) }
      : { label: 'Failure mode', value: meta.failure_mode },
  ];
}

// --- page facts ------------------------------------------------------------

const PROVENANCE = {
  'reference-build':
    'Reference build, made for this page. Not client work, and not in use anywhere.',
  'in-use': 'In use',
};

export function rungLabel(rung) {
  const { name } = crm().PIPELINE_AUTOMATION_LADDER.find((entry) => entry.rung === Number(rung));
  return `Rung ${rung}, ${name.toLowerCase()}`;
}

export function teardownFacts({ meta }) {
  return [
    { label: 'CRM', value: meta.crm },
    { label: 'Built with', value: meta.tool === 'native' ? "The CRM's own workflows" : meta.tool },
    { label: 'Ladder rung', value: rungLabel(meta.rung) },
    {
      label: 'Time saved',
      value:
        meta.time_saved_basis === 'measured'
          ? `${meta.time_saved} Measured: ${meta.time_saved_method}`
          : `Unmeasured. ${meta.time_saved}`,
    },
    { label: 'Origin', value: PROVENANCE[meta.provenance] },
  ];
}
