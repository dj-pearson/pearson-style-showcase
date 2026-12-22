/**
 * Looks for credentials and personal addresses in a workflow export before it
 * is published as a download (LEAP-008). The content compile fails on any
 * finding, so a person removes the value from the file; nothing is redacted
 * automatically, because an export that was edited by a script is one nobody
 * has read.
 *
 * Every string in the export is searched, keys included. A string that is
 * itself JSON, URL-encoded or base64 is decoded and searched again, a few
 * levels deep, because that is where an exported header or a pasted cURL
 * command hides a token.
 *
 * What it cannot catch, so read the export as well:
 *   - a password or passphrase in free text under an ordinary field name
 *   - a short or low-variety secret with no known prefix
 *   - a secret split over two values, joined at run time, encrypted,
 *     compressed or base64-encoded more than MAX_DEPTH times
 *   - names, phone numbers, company names and record ids of real people
 *   - anything visible in a screenshot
 */

const MAX_DEPTH = 4;

/** The only address an export may contain. Real ones belong to someone. */
const EMAIL = /[a-z0-9._%+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi;
const isExampleDomain = (domain) => /^(?:[a-z0-9-]+\.)*example\.com$/i.test(domain);

/** Stands in for a value the reader fills in. */
const PLACEHOLDER =
  /^(?:(?:your|replace|insert|change|add)[ _-][a-z0-9 _-]*|<[^<>]+>|x{3,}|\*{3,}|\.{3})$/i;
/**
 * One n8n or Make expression that names a value held elsewhere. A quoted
 * literal inside it is a value held here, unless it is a property or node name.
 */
function isReference(text) {
  const match = text.match(/^=?\s*(?:bearer|basic)?\s*\{\{((?:(?!\}\}).)*)\}\}$/is);
  if (!match) return false;
  const code = match[1].replace(/\[\s*(["'])[^"']*\1\s*\]|\$\(\s*(["'])[^"']*\2\s*\)/g, '');
  return !/["'`]/.test(code);
}

/** Each rule is a name and a pattern; `value` rules look at the first group. */
export const CREDENTIAL_PATTERNS = [
  ['private key', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/],
  ['JSON web token', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/],
  ['bearer token', /\bbearer\s+(?!\{\{|<|\$|your|token\b|auth)([A-Za-z0-9._~+/=-]{8,})/i],
  [
    'basic auth header',
    /\b[Bb]asic\s+(?=[A-Za-z0-9+/]*[A-Z0-9+/])([A-Za-z0-9+/]{12,}={0,2})(?![A-Za-z0-9+/])/,
  ],
  ['OpenAI or Anthropic key', /\bsk-[A-Za-z0-9_-]{16,}/],
  ['Stripe key', /\b[srp]k_(?:live|test)_[A-Za-z0-9]{10,}/],
  ['webhook signing secret', /\bwhsec_[A-Za-z0-9+/=]{10,}/],
  ['HubSpot token', /\bpat-(?:na|eu|ap)\d*-[0-9a-f-]{20,}/i],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ['GitLab token', /\bglpat-[A-Za-z0-9_-]{16,}/],
  ['Slack token', /\bxox[abeoprs]-[A-Za-z0-9-]{10,}|\bxapp-\d-[A-Za-z0-9-]{10,}/],
  ['Google API key', /\bAIza[A-Za-z0-9_-]{30,}/],
  ['Google OAuth secret', /\bGOCSPX-[A-Za-z0-9_-]{20,}|\bya29\.[A-Za-z0-9_-]{20,}/],
  ['AWS key id', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['SendGrid key', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/],
  ['Twilio id or key', /\b(?:AC|SK)[0-9a-f]{32}\b/],
  ['Airtable token', /\bpat[A-Za-z0-9]{14}\.[0-9a-f]{40,}/],
  ['Notion token', /\b(?:secret|ntn)_[A-Za-z0-9]{30,}/],
  ['Supabase key', /\b(?:sb_secret_|sbp_)[A-Za-z0-9_-]{16,}/],
  ['npm token', /\bnpm_[A-Za-z0-9]{30,}/],
  ['Telegram bot token', /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/],
  // A webhook address is a credential: whoever has it can post to it.
  [
    'webhook address',
    /https?:\/\/(?:hooks\.slack\.com\/(?:services|workflows|triggers)\/|(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/|hooks\.zapier\.com\/hooks\/|hook\.(?:[a-z0-9-]+\.)?(?:make|integromat)\.com\/|[a-z0-9.-]*webhook\.office\.com\/)[^\s"'<>]+/i,
  ],
  [
    'n8n webhook address',
    /https?:\/\/(?!(?:[a-z0-9-]+\.)*example\.com)[^\s"'/<>]+\/webhook(?:-test|-waiting)?\/[^\s"'<>]+/i,
  ],
  ['password in a URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'<>]*:(?!\{\{)[^\s/@"'<>]+@/i],
  [
    'secret in a URL parameter',
    /[?&](?:api[_-]?key|apikey|hapikey|key|token|access[_-]?token|auth|secret|sig|signature|password)=(?!\{\{|<|your|\$)[^\s&"'<>]{6,}/i,
  ],
  [
    'secret assigned in code or text',
    /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|webhook[_-]?secret|signing[_-]?secret|private[_-]?key|password|passwd|secret)["']?\s*[:=]\s*["'](?!\{\{|=|<|your|replace|\$)[^"'\s]{6,}["']/i,
  ],
];

const SECRET_NAME =
  /^(?:x[_-])?(?:.*[_-])?(?:api[_-]?key|apikey|hapikey|access[_-]?key|token|secret|password|passwd|passphrase|authorization|signature|private[_-]?key|cookie)$/i;
/** camelCase names are split first: clientSecret, accessToken. */
const isSecretName = (name) => SECRET_NAME.test(name.replace(/([a-z0-9])([A-Z])/g, '$1_$2'));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function entropy(text) {
  const counts = new Map();
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values())
    bits -= (count / text.length) * Math.log2(count / text.length);
  return bits;
}

/** A run of characters that looks generated: long, mixed and without words. */
function looksGenerated(token) {
  if (/^[0-9a-f]{32,}$/i.test(token)) return /\d/.test(token) && /[a-f]/i.test(token);
  if (token.length < 28) return false;
  return /\d/.test(token) && /[a-z]/.test(token) && /[A-Z]/.test(token) && entropy(token) >= 4;
}

function decodeBase64(text) {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 12 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) return null;
  const decoded = Buffer.from(compact, 'base64').toString('utf8');
  // Any ordinary word is valid base64. Only text comes back as printable.
  if (!decoded || /[\u0000-\u0008\u000e-\u001f\u007f\ufffd]/.test(decoded)) return null;
  return decoded;
}

/** The credential patterns in one string, without decoding it. */
function patternsIn(text) {
  const found = CREDENTIAL_PATTERNS.filter(([, pattern]) => pattern.test(text)).map(
    ([name]) => name
  );
  for (const [, domain] of text.matchAll(EMAIL)) {
    if (!isExampleDomain(domain)) {
      found.push('email address outside example.com');
      break;
    }
  }
  return found;
}

function searchString(text, path, report, depth) {
  const before = report.count();
  for (const name of patternsIn(text)) report(name, path);
  // One plain finding is enough. Decoding or measuring the same text again
  // would only name it twice.
  if (report.count() > before) return;

  if (depth < MAX_DEPTH) {
    const trimmed = text.trim();
    if (/^[[{]/.test(trimmed)) {
      let nested;
      try {
        nested = JSON.parse(trimmed);
      } catch {
        // Not JSON; the raw text has been searched.
      }
      if (nested && typeof nested === 'object') {
        search(nested, `${path} (JSON inside)`, report, depth + 1, null);
        return;
      }
    }
    if (/%[0-9a-f]{2}/i.test(text)) {
      try {
        const decoded = decodeURIComponent(text);
        if (decoded !== text) searchString(decoded, `${path} (URL-decoded)`, report, depth + 1);
      } catch {
        // A bare percent sign.
      }
    }
    const whole = /\s/.test(trimmed) ? decodeBase64(trimmed) : null;
    if (whole) searchString(whole, `${path} (base64-decoded)`, report, depth + 1);
    for (const [candidate] of text.matchAll(/[A-Za-z0-9+/_-]{12,}={0,2}/g)) {
      const decoded = decodeBase64(candidate);
      if (decoded) searchString(decoded, `${path} (base64-decoded)`, report, depth + 1);
    }
  }
  if (report.count() > before) return;

  for (const [token] of text.matchAll(/[A-Za-z0-9+/_=-]{24,}/g)) {
    if (looksGenerated(token)) {
      report('long random-looking value', path);
      return;
    }
  }
}

function search(value, path, report, depth, key) {
  if (typeof value === 'string') {
    if (UUID.test(value)) {
      // n8n gives every node, assignment and condition a uuid under `id`. An
      // old HubSpot API key and an n8n webhook path are uuids too.
      if (key !== 'id') report('uuid outside an id field', path);
      return;
    }
    const text = value.trim();
    if (key && isSecretName(key) && text && !PLACEHOLDER.test(text) && !isReference(text)) {
      report(`value under a secret-sounding name ("${key}")`, path);
      return;
    }
    searchString(value, path, report, depth);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => search(entry, `${path}[${index}]`, report, depth, key));
    return;
  }
  if (value === null || typeof value !== 'object') return;

  // Header and query lists: { name: 'X-Api-Key', value: '...' }.
  const label = typeof value.name === 'string' ? value.name : value.key;
  for (const [name, entry] of Object.entries(value)) {
    const where = path ? `${path}.${name}` : name;
    searchString(name, `${where} (name)`, report, depth);
    const labelled = name === 'value' && typeof label === 'string' && isSecretName(label);
    search(entry, where, report, depth, labelled ? label : name);
  }
}

/**
 * Every finding in a parsed export or a piece of text, as { pattern, path }.
 * The matched text is never returned: these messages end up in build logs.
 */
export function findCredentials(value) {
  const findings = new Map();
  const report = (pattern, path) => {
    findings.set(`${pattern} ${path}`, { pattern, path: path || '(root)' });
  };
  report.count = () => findings.size;
  search(value, '', report, 0, null);
  return [...findings.values()];
}

/** The same patterns over prose, where addresses and long ids are normal. */
export function findCredentialsInProse(text) {
  return CREDENTIAL_PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

const isFilled = (value) =>
  value !== null &&
  value !== undefined &&
  value !== '' &&
  !(typeof value === 'object' && Object.keys(value).length === 0);

/**
 * What an export carries about the account it came from. None of it is a
 * password, and none of it belongs in a public file. Returns messages.
 */
export function findAccountData(workflow) {
  const problems = [];
  // Captured test data. This is where real customers end up.
  if (isFilled(workflow.pinData)) problems.push('pinData holds captured records; remove it');
  if (isFilled(workflow.staticData)) problems.push('staticData holds saved state; remove it');
  if (isFilled(workflow.meta?.instanceId)) problems.push('meta.instanceId names an n8n instance');
  if (isFilled(workflow.shared)) problems.push('shared names the owner of the workflow');

  const visit = (value, path) => {
    if (value === null || typeof value !== 'object') return;
    for (const [name, entry] of Object.entries(value)) {
      const where = path ? `${path}.${name}` : name;
      if ((name === 'credentials' || name === 'webhookId') && isFilled(entry)) {
        problems.push(`${where} links to an account; remove it`);
      } else if (/^__IMT(?:CONN|HOOK|KEY)__$/.test(name) && isFilled(entry)) {
        problems.push(`${where} is a Make connection id; remove it`);
      } else {
        visit(entry, where);
      }
    }
  };
  visit(workflow, '');
  return problems;
}
