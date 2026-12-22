import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MIGRATIONS_DIR,
  applyMigration,
  createScratch,
  migrationFiles,
  psql,
} from '../generate-schema-manifest.mjs';

/**
 * Proves who the newsletter claim functions pick, and the merge of addresses
 * that differ only by case, against a real Postgres. Needs a throwaway local
 * server; see schema-drift-audit.test.ts:
 *
 *   SCRATCH_DATABASE_URL=postgresql://postgres:scratch@localhost:54399/postgres \
 *     npx vitest run scripts/__tests__/newsletter-claims.test.ts
 */
const server = process.env.SCRATCH_DATABASE_URL ?? '';
const FILE = '20261221000401_newsletter_issues_and_nurture.sql';
const ISSUE = '00000000-0000-4000-8000-0000000000aa';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe.skipIf(!server)('newsletter migration and claims, on a scratch Postgres', () => {
  let scratch: ReturnType<typeof createScratch>;

  const run = (sql: string) => {
    const result = psql(scratch.url, ['-v', 'ON_ERROR_STOP=1'], sql);
    if (!result.ok) throw new Error(result.err);
    return result;
  };
  const rows = (sql: string) => run(sql).out.trim().split('\n').filter(Boolean);
  const runFile = (...path: string[]) => run(readFileSync(join(...path), 'utf8'));
  const migrate = () => runFile(MIGRATIONS_DIR, FILE);
  const rollback = () => runFile(MIGRATIONS_DIR, 'rollbacks', FILE);

  beforeAll(() => {
    scratch = createScratch(server, `newsletter_test_${process.pid}`);
    for (const file of migrationFiles()) if (file < FILE) applyMigration(scratch.url, file);
  }, 120_000);

  afterAll(() => {
    scratch?.drop();
  });

  describe('merging addresses that differ only by case', () => {
    const table = () =>
      rows(`SELECT id, email, active, confirmed_at, confirmation_sent_at, unsubscribed_at,
                   confirmation_token_hash, subscribed_at
            FROM newsletter_subscribers ORDER BY id`);
    let before: string[];
    let log: string;

    beforeAll(() => {
      run(`TRUNCATE newsletter_subscribers CASCADE;
        INSERT INTO newsletter_subscribers
          (id, email, active, subscribed_at, confirmed_at, confirmation_sent_at, unsubscribed_at, confirmation_token_hash)
        VALUES
          -- Opted out as one spelling, active as the other.
          ('${id(1)}', 'Jane@x.com', true,  '2025-08-01', '2025-08-01', NULL, NULL, NULL),
          ('${id(2)}', 'jane@x.com', false, '2025-09-01', NULL, NULL, '2026-01-01', NULL),
          -- An old signup and a clicked link.
          ('${id(3)}', 'BOB@x.com',  true,  '2025-08-02', '2025-08-02', NULL, NULL, NULL),
          ('${id(4)}', 'bob@x.com',  true,  '2026-12-02', '2026-12-02', '2026-12-01', NULL, 'h4'),
          ('${id(5)}', 'Bob@x.com',  false, '2026-12-03', NULL, '2026-12-03', NULL, 'h5'),
          -- Two old signups: neither ever clicked anything.
          ('${id(6)}', 'Cy@x.com',   true,  '2025-08-05', '2025-08-05', NULL, NULL, NULL),
          ('${id(7)}', 'cy@x.com',   true,  '2025-08-04', '2025-08-04', NULL, NULL, NULL),
          -- One row, only the case is wrong; and one nothing is wrong with.
          ('${id(8)}', ' Dee@X.com', true,  '2025-08-06', '2025-08-06', NULL, NULL, NULL),
          ('${id(9)}', 'eve@x.com',  true,  '2025-08-07', '2025-08-07', NULL, NULL, NULL);`);
      before = table();
      log = migrate().err;
    });

    it('keeps one lowercase row each: an opt-out wins, then a real click', () => {
      expect(
        rows(`SELECT right(id::text, 1), email, active, consent_basis, consented_at::date,
                     unsubscribed_at IS NOT NULL
              FROM newsletter_subscribers ORDER BY email`)
      ).toEqual([
        '4|bob@x.com|t|double_opt_in|2026-12-02|f',
        '7|cy@x.com|t|legacy_single_opt_in|2025-08-04|f',
        '8|dee@x.com|t|legacy_single_opt_in|2025-08-06|f',
        '9|eve@x.com|t|legacy_single_opt_in|2025-08-07|f',
        '2|jane@x.com|f|||t',
      ]);
    });

    it('logs counts and no addresses', () => {
      expect(log).toContain('4 duplicate rows merged away (1 addresses kept as unsubscribed)');
      expect(log).not.toContain('@');
    });

    it('maps every merged-away id to the row that stayed', () => {
      expect(
        rows(`SELECT right(id::text, 1) || '>' || right(merged_into::text, 1)
              FROM newsletter_subscriber_merges WHERE id <> merged_into ORDER BY id`)
      ).toEqual(['1>2', '3>4', '5>4', '6>7']);
    });

    it('keeps the originals away from everyone but the service role', () => {
      const can = (role: string, privilege: string) =>
        rows(
          `SELECT has_table_privilege('${role}', 'newsletter_subscriber_merges', '${privilege}')`
        )[0];
      expect(['anon', 'authenticated'].map((role) => can(role, 'SELECT'))).toEqual(['f', 'f']);
      expect(can('service_role', 'SELECT')).toBe('t');
      expect(can('service_role', 'DELETE')).toBe('f');
    });

    it('refuses a new variant of an address already there', () => {
      for (const email of ['Bob@x.com', 'bob@x.com', 'New@x.com']) {
        expect(() => run(`INSERT INTO newsletter_subscribers (email) VALUES ('${email}')`)).toThrow(
          /newsletter_subscribers_email/
        );
      }
    });

    it('changes nothing the second time', () => {
      const after = table();
      expect(migrate().err).toContain('0 duplicate rows merged away');
      expect(table()).toEqual(after);
    });

    it('restores the rows on rollback, except that an opt-out sticks', () => {
      // Cy unsubscribes after the merge.
      run(`UPDATE newsletter_subscribers SET active = false, unsubscribed_at = '2026-12-22'
           WHERE id = '${id(7)}'`);
      rollback();
      const optedOut = [1, 6, 7].map(id);
      const others = (list: string[]) => list.filter((r) => !optedOut.includes(r.split('|')[0]));
      expect(others(table())).toEqual(others(before));
      expect(
        rows(`SELECT email, active, unsubscribed_at IS NOT NULL FROM newsletter_subscribers
              WHERE id IN (${optedOut.map((i) => `'${i}'`).join(',')}) ORDER BY id`)
      ).toEqual(['Jane@x.com|f|t', 'Cy@x.com|f|t', 'cy@x.com|f|t']);
      rollback();
      migrate();
    });
  });

  describe('claims', () => {
    const PEOPLE: [n: number, columns: string][] = [
      [1, `true,  '2026-12-01', '2026-11-30', NULL, 'double_opt_in', '2026-12-01'`],
      [2, `true,  '2026-12-02', '2026-11-30', NULL, 'double_opt_in', '2026-12-02'`],
      // Unsubscribed, but with active left on, so only unsubscribed_at says no.
      [3, `true,  '2026-12-01', '2026-11-30', '2026-12-03', 'double_opt_in', '2026-12-01'`],
      // Active and consented on paper, but never confirmed.
      [4, `true,  NULL, '2026-11-30', NULL, 'double_opt_in', '2026-12-01'`],
      // Deactivated by hand.
      [5, `false, '2026-12-01', '2026-11-30', NULL, 'double_opt_in', '2026-12-01'`],
      // No record of consent, and an old signup.
      [6, `true,  '2026-12-01', NULL, NULL, NULL, '2026-12-01'`],
      [7, `true,  '2026-12-01', NULL, NULL, 'legacy_single_opt_in', '2026-12-01'`],
    ];
    const claimIssue = `SELECT right(subscriber_id::text, 1) FROM claim_newsletter_issue_recipient('${ISSUE}')`;
    const claimStep = `SELECT right(subscriber_id::text, 1)
      FROM claim_newsletter_nurture_recipient('thesis', NULL, '2026-11-01', '2026-12-20')`;
    const drain = (sql: string) => {
      const seen: string[] = [];
      for (let i = 0; i < 12; i++) {
        const [got] = rows(sql);
        if (!got) return seen;
        seen.push(got);
      }
      return seen;
    };

    beforeEach(() => {
      run(`TRUNCATE newsletter_subscribers, newsletter_issues CASCADE;
        INSERT INTO newsletter_subscribers
          (id, email, active, confirmed_at, confirmation_sent_at, unsubscribed_at, consent_basis, nurture_enrolled_at)
        VALUES ${PEOPLE.map(([n, c]) => `('${id(n)}', 'p${n}@x.com', ${c})`).join(',')};
        INSERT INTO newsletter_issues (id, subject, body_markdown) VALUES ('${ISSUE}', 'S', 'B');
        UPDATE newsletter_issues SET status = 'sending', tested_hash = content_hash,
          approved_by = gen_random_uuid(), approved_at = '2026-12-20', recipient_count = 2;`);
    });

    it.each([
      ['an issue', claimIssue],
      ['a nurture step', claimStep],
    ])('picks each eligible person once for %s, and nobody else', (_, sql) => {
      expect(drain(sql)).toEqual(['1', '2']);
      // A finished delivery counts as much as an open claim.
      run(`UPDATE newsletter_deliveries SET status = 'failed'`);
      expect(drain(sql)).toEqual([]);
    });

    it.each([
      ['an issue', claimIssue],
      ['a nurture step', claimStep],
    ])('skips someone who unsubscribes between two claims of %s', (_, sql) => {
      expect(rows(sql)).toEqual(['1']);
      run(`UPDATE newsletter_subscribers SET active = false, unsubscribed_at = now()
           WHERE id = '${id(2)}'`);
      expect(rows(sql)).toEqual([]);
    });

    // The claims' date limits also happen to drop an unconfirmed row, so each
    // condition is checked here on its own.
    it.each([
      ['a confirmed, active subscriber', `true, now(), NULL, 'double_opt_in', false`, 't'],
      ['someone never confirmed', `true, NULL, NULL, 'double_opt_in', true`, 'f'],
      ['someone unsubscribed', `true, now(), now(), 'double_opt_in', true`, 'f'],
      ['an inactive row', `false, now(), NULL, 'double_opt_in', true`, 'f'],
      ['no consent record', `true, now(), NULL, NULL, true`, 'f'],
      ['an old signup by default', `true, now(), NULL, 'legacy_single_opt_in', false`, 'f'],
    ])('decides whether mail may go to %s', (_, args, expected) => {
      expect(rows(`SELECT newsletter_can_receive(${args})`)).toEqual([expected]);
    });

    it('includes old signups in an issue only when the admin chose to', () => {
      run(`UPDATE newsletter_issues SET include_legacy = true`);
      expect(drain(claimIssue).sort()).toEqual(['1', '2', '7']);
    });

    it('claims nothing for an issue that was stopped', () => {
      run(`UPDATE newsletter_issues SET status = 'stopped'`);
      expect(rows(claimIssue)).toEqual([]);
    });

    it('gives parallel senders a different person each', async () => {
      run(`INSERT INTO newsletter_subscribers (email, active, confirmed_at, consent_basis)
           SELECT 'n' || n || '@x.com', true, '2026-12-05', 'double_opt_in'
           FROM generate_series(1, 58) n`);
      const worker = () =>
        new Promise<string[]>((resolve, reject) => {
          const child = spawn('psql', [scratch.url, '-X', '-q', '-A', '-t']);
          let out = '';
          let err = '';
          child.stdout.on('data', (d) => (out += d));
          child.stderr.on('data', (d) => (err += d));
          child.on('error', reject);
          child.on('close', () =>
            err ? reject(new Error(err)) : resolve(out.split('\n').filter(Boolean))
          );
          child.stdin.end(
            `SELECT subscriber_id FROM claim_newsletter_issue_recipient('${ISSUE}');\n`.repeat(40)
          );
        });
      const claimed = (await Promise.all([worker(), worker(), worker(), worker()])).flat();
      expect(claimed).toHaveLength(60);
      expect(new Set(claimed).size).toBe(60);
    });

    it('fills in consent only where the dates prove a click', () => {
      run(`UPDATE newsletter_subscribers SET consent_basis = NULL, nurture_enrolled_at = NULL`);
      expect(rows(`SELECT record_newsletter_click_consent()`)).toEqual(['2']);
      expect(
        rows(`SELECT right(id::text, 1), consented_at = confirmed_at, nurture_enrolled_at IS NULL
              FROM newsletter_subscribers WHERE consent_basis IS NOT NULL ORDER BY id`)
      ).toEqual(['1|t|t', '2|t|t']);
    });
  });
});
