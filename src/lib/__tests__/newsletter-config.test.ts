import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  AUDIT_CHECKS,
  METHOD_ARTICLES,
  PIPELINE_AUTOMATION_LADDER,
  SERVICE_TIERS,
  THESIS,
} from '@/lib/crm-automation';
import {
  CONSENT_BASES,
  NEWSLETTER_SOURCES,
} from '../../../supabase/functions/_shared/newsletter-consent.ts';
import { NURTURE_STEPS } from '../../../supabase/functions/_shared/newsletter-nurture.ts';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

const step = (id: string) => {
  const found = NURTURE_STEPS.find((s) => s.id === id);
  if (!found) throw new Error(`no nurture step ${id}`);
  return found.bodyMarkdown;
};

describe('consent basis list', () => {
  it('matches the CHECK constraint in the migration', () => {
    const sql = read('supabase/migrations/20261221000401_newsletter_issues_and_nurture.sql');
    const list = sql.match(/CHECK \(consent_basis IN \(([^)]+)\)\)/)?.[1] ?? '';
    expect([...list.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...CONSENT_BASES]);
  });
});

describe('newsletter sources', () => {
  it('match the API docs', () => {
    expect(read('docs/api/openapi.yaml')).toContain(`enum: [${NEWSLETTER_SOURCES.join(', ')}]`);
  });
});

describe('nurture copy agrees with crm-automation.ts', () => {
  it('opens with the thesis', () => {
    const [first] = THESIS.split('. ');
    expect(step('thesis')).toContain(first);
  });

  it('names every rung with its number', () => {
    for (const { rung, name } of PIPELINE_AUTOMATION_LADDER) {
      expect(step('ladder')).toContain(`**${rung}, ${name}.**`);
    }
  });

  it('quotes the published audit price, length and number of checks', () => {
    const audit = SERVICE_TIERS[0];
    expect(step('audit')).toContain(audit.name);
    expect(step('audit')).toContain(audit.priceLabel);
    expect(step('audit')).toContain(audit.duration);
    expect(AUDIT_CHECKS).toHaveLength(12);
    expect(step('audit')).toContain('twelve points');
  });

  it('links only to pages that exist', () => {
    const slugs = METHOD_ARTICLES.map((a) => `/news/${a.slug}`);
    for (const { bodyMarkdown } of NURTURE_STEPS) {
      const links = [...bodyMarkdown.matchAll(/\]\((https:[^)]+)\)/g)].map((m) => new URL(m[1]));
      expect(links).toHaveLength(1);
      expect([...slugs, '/ai-crm-automation']).toContain(links[0].pathname);
    }
  });
});
