import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CREDENTIAL_PATTERNS,
  findAccountData,
  findCredentials,
  findCredentialsInProse,
  // @ts-expect-error - plain .mjs script, no types
} from '../lib/credential-scrub.mjs';

/**
 * One planted value per pattern. None is real. Each is joined from pieces so
 * that this file does not trip a secret scanner on its own fixtures.
 */
const j = (...parts: string[]) => parts.join('');
const AZ = 'aB3dE5gH7jK9mN1pQ3sT5vW7yZ';
const HEX = '0123456789abcdef0123456789abcdef';
const PLANTED: Record<string, string> = {
  'private key': j('-----BEGIN RSA ', 'PRIVATE KEY-----\nMIIE'),
  'JSON web token': j('eyJ', 'hbGciOiJIUzI1NiJ9', '.eyJ', 'zdWIiOiIxMjM0In0', '.c2lnbmF0dXJl'),
  'bearer token': j('Bearer ', 'abc123def456'),
  'basic auth header': j('Basic ', 'dXNlcjpodW50ZXIy'),
  'OpenAI or Anthropic key': j('sk-', 'ant-api03-', AZ),
  'Stripe key': j('sk_', 'live_', AZ),
  'webhook signing secret': j('whsec', '_', AZ),
  'HubSpot token': j('pat-', 'na1-', '11112222-3333-4444-5555-666677778888'),
  'GitHub token': j('ghp', '_', AZ),
  'GitLab token': j('glpat', '-', AZ),
  'Slack token': j('xoxb', '-123456789012-', AZ),
  'Google API key': j('AIza', 'Sy', AZ, 'abcdefg'),
  'Google OAuth secret': j('GOCSPX', '-', AZ),
  'AWS key id': j('AKIA', 'ABCDEFGHIJKLMNOP'),
  'SendGrid key': j('SG', '.', AZ, '.', AZ),
  'Twilio id or key': j('AC', HEX),
  'Airtable token': j('pat', 'AbCdEfGhIjKlMn', '.', HEX, HEX),
  'Notion token': j('ntn', '_', AZ, AZ),
  'Supabase key': j('sb_secret', '_', AZ),
  'npm token': j('npm', '_', AZ, 'abcdefgh'),
  'Telegram bot token': j('123456789', ':', 'AAabcdefghijklmnopqrstuvwxyz1234567'),
  'webhook address': j('https://hooks.', 'slack.com/services/T000/B000/abc'),
  'n8n webhook address': 'https://n8n.acme.test/webhook/new-lead',
  'password in a URL': j('postgres://app:', 'hunter2@db.acme.test/crm'),
  'secret in a URL parameter': 'https://api.acme.test/deals?hapikey=letmein99',
  'secret assigned in code or text': "const apiKey = 'letmein99';",
};

const names = (value: unknown) =>
  findCredentials(value).map((finding: { pattern: string }) => finding.pattern);
const node = (value: unknown) => ({ nodes: [{ parameters: { note: value } }] });

describe('findCredentials', () => {
  it('has a planted value for every pattern', () => {
    expect(Object.keys(PLANTED).sort()).toEqual(
      CREDENTIAL_PATTERNS.map(([name]: [string]) => name).sort()
    );
  });

  describe.each(Object.entries(PLANTED))('%s', (name, secret) => {
    it('is found in a value, and in the text of the page', () => {
      expect(names(node(`before ${secret} after`))).toContain(name);
      expect(findCredentialsInProse(`Use ${secret} here.`)).toContain(name);
    });

    it('is found inside JSON kept as a string, base64 and URL encoding', () => {
      const nested = JSON.stringify({ a: JSON.stringify({ b: secret }) });
      expect(names(node(nested)).length).toBeGreaterThan(0);
      expect(names(node(Buffer.from(secret).toString('base64'))).length).toBeGreaterThan(0);
      expect(names(node(encodeURIComponent(secret))).length).toBeGreaterThan(0);
    });

    it('is not repeated in the finding', () => {
      expect(JSON.stringify(findCredentials(node(secret)))).not.toContain(secret);
    });
  });

  it('decodes base64 inside JSON inside base64', () => {
    const inner = Buffer.from(PLANTED['Stripe key']).toString('base64');
    const outer = Buffer.from(JSON.stringify({ header: inner })).toString('base64');
    expect(names(node(outer))).toContain('Stripe key');
  });

  it('refuses any address outside example.com', () => {
    expect(names(node('write to jo@acme.test'))).toEqual(['email address outside example.com']);
    expect(names(node('jo@example.com.acme.test'))).not.toEqual([]);
    expect(names(node('jo@example.com or jo@mail.example.com'))).toEqual([]);
  });

  it('refuses a plain password by the name it sits under', () => {
    for (const key of ['password', 'clientSecret', 'X-Api-Key', 'access_token', 'Authorization']) {
      expect(names({ [key]: 'tulip' }), key).not.toEqual([]);
      expect(names({ parameters: [{ name: key, value: 'tulip' }] }), key).not.toEqual([]);
      expect(names({ [key]: '={{ "tulip" }}' }), key).not.toEqual([]);
    }
  });

  it('lets placeholders and references through', () => {
    for (const value of ['', 'YOUR_API_KEY', '<token>', '={{ $env.TOKEN }}', 'xxxx']) {
      expect(names({ token: value }), value).toEqual([]);
    }
    expect(names({ token: "={{ $json['token'] }}" })).toEqual([]);
    expect(names(node('Bearer {{ $json.token }}'))).toEqual([]);
  });

  it('refuses long random values and stray uuids, but not node ids', () => {
    const uuid = '11112222-3333-4444-5555-666677778888';
    expect(names(node(`${AZ}xY8`))).toEqual(['long random-looking value']);
    expect(names(node(HEX))).toEqual(['long random-looking value']);
    expect(names({ path: uuid })).toEqual(['uuid outside an id field']);
    expect(names({ id: uuid })).toEqual([]);
    expect(names(node('A normal sentence about HubSpotDealPipelines and webhooks.'))).toEqual([]);
  });

  it('cannot see a password in a sentence', () => {
    // Recorded so nobody reads a pass as proof. See the list in the script.
    expect(names(node('The login is maria and tulip'))).toEqual([]);
  });
});

describe('findAccountData', () => {
  it.each([
    [{ pinData: { Start: [{ json: {} }] } }],
    [{ staticData: { lastId: 1 } }],
    [{ meta: { instanceId: 'x' } }],
    [{ nodes: [{ credentials: { hubspotApi: { id: '1', name: 'Acme' } } }] }],
    [{ nodes: [{ webhookId: 'x' }] }],
    [{ flow: [{ parameters: { __IMTCONN__: 12345 } }] }],
  ])('refuses %j', (workflow) => {
    expect(findAccountData(workflow)).toHaveLength(1);
  });

  it('accepts the empty fields n8n writes', () => {
    expect(
      findAccountData({ pinData: {}, staticData: null, meta: {}, nodes: [{ credentials: {} }] })
    ).toEqual([]);
  });
});

it('passes the export that ships with the first teardown', () => {
  const file = 'content/teardowns/exports/call-notes-to-hubspot.n8n.json';
  const workflow = JSON.parse(readFileSync(file, 'utf8'));
  expect(findCredentials(workflow)).toEqual([]);
  expect(findAccountData(workflow)).toEqual([]);
});
