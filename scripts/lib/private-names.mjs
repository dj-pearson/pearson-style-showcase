/**
 * Keeps names out of the published series that must not be there: Dan's
 * current employer, and any client whose story is not marked as nameable
 * (LEAP-017, the rules in the hub's voice profile).
 *
 * This repository is public, so the names are not in it. They are read when
 * the content compiles, from a comma-separated environment variable or an
 * untracked file (*.local is in .gitignore) with one name a line:
 *
 *   VOICE_DENY_TERMS         content/deny-terms.local     never allowed
 *   FIELD_NOTE_CLIENT_NAMES  content/client-names.local   allowed only when
 *                                                         the note names them
 *
 * With a list unset the compile still runs and says that names were not
 * checked. No message repeats a name.
 */

import { existsSync, readFileSync } from 'node:fs';

const LISTS = {
  deny: { env: 'VOICE_DENY_TERMS', file: 'content/deny-terms.local' },
  clients: { env: 'FIELD_NOTE_CLIENT_NAMES', file: 'content/client-names.local' },
};

/** The names in a list, or null when it is not set. An empty list is not set. */
function readNames({ env, file }) {
  const text = process.env[env] || (existsSync(file) ? readFileSync(file, 'utf8') : '');
  const names = text
    .split(/[,\n]/)
    .map((name) => name.trim())
    .filter((name) => name && !name.startsWith('#'));
  return names.length ? names : null;
}

/**
 * True when the name is in the text as whole words. The words may be joined by
 * spaces, hyphens, underscores or nothing, as in a slug or a domain name.
 */
export function mentions(text, name) {
  const words = name.split(/[\s_-]+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.join('[\\s_-]*')}(?![\\p{L}\\p{N}])`, 'iu').test(
    text.normalize('NFKC').replace(/[*`]/g, '')
  );
}

/** Everything written in an entry, frontmatter included. */
const allText = ({ meta, body }) => `${JSON.stringify(meta)}\n${body}`;

/** No entry, published or not, may name the employer. */
export function checkDenyTerms(entry) {
  const names = readNames(LISTS.deny);
  if (!names) return [];
  const text = [allText(entry), entry.download ? readFileSync(entry.download.source, 'utf8') : ''];
  return names.some((name) => mentions(text.join('\n'), name))
    ? [`names something on the ${LISTS.deny.env} list; the name is not repeated here`]
    : [];
}

/** "Something Inc." is a company whether or not it is on the list. */
const COMPANY =
  /\b(\p{Lu}[\p{L}\p{N}&'.-]*(?:\s+\p{Lu}[\p{L}\p{N}&'.-]*)*),?\s+(?:Inc|LLC|Ltd|Corp|GmbH|PLC|LLP)\b/gu;
const OWN_COMPANY = 'Pearson Media';

/**
 * A client is named only when the story says it may be: client_named is true
 * and client_name says who. Any other client on the list is refused either way.
 */
export function checkClientNames(entry) {
  const { client_named: named, client_name: allowed } = entry.meta;
  if (typeof named !== 'boolean') return ['client_named must be true or false'];
  if (named && !allowed) return ['client_named is true, so client_name must say who'];
  if (!named && allowed) return ['client_name is set but client_named is false'];

  const problems = [];
  const text = allText(entry);
  const others = (readNames(LISTS.clients) ?? []).filter(
    (name) => !named || name.toLowerCase() !== allowed.toLowerCase()
  );
  if (others.some((name) => mentions(text, name))) {
    problems.push('names a client who may not be named; the name is not repeated here');
  }
  const companies = [...text.matchAll(COMPANY)].filter(
    ([, name]) => !name.endsWith(OWN_COMPANY) && !(named && mentions(name, allowed))
  );
  if (companies.length) {
    problems.push(`has ${companies.length} company name(s) ending in Inc, LLC or similar`);
  }
  return problems;
}

/** What the compile could not check, for the generator and the build to print. */
export function nameListWarnings() {
  return Object.values(LISTS)
    .filter((list) => !readNames(list))
    .map(
      ({ env, file }) =>
        `${env} is not set and ${file} does not exist, so the series were not checked for those names`
    );
}
