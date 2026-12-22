/**
 * The content of /automation-stack: the automation behind Pearson Media, as
 * the code in this repository does it. scripts/prerender.mjs bundles this file.
 *
 * Every entry names the files it was written from (`sources`), and the test
 * fails when one is gone. `replaced` and `broke` hold only what the repository
 * records (code comments, commit messages, design docs). Where it records
 * nothing the field is missing, and the draft says so instead of guessing.
 *
 * The page never prints hosts, function names or anything about access rules.
 */

/**
 * Off until Dan has read the page and agrees with what it says about his
 * business. While false the page is reachable by URL for that read, but it is
 * noindex, unlinked and out of sitemap.xml and llms.txt. Turning it on indexes
 * and lists it; then check that every status below is still true.
 */
export const AUTOMATION_STACK_PUBLISHED: boolean = false;

export const AUTOMATION_STACK_PATH = '/automation-stack';

export const STACK_STATUS = {
  off: 'Built, switched off',
  unconfirmed: 'Built, not confirmed running',
} as const;

export interface StackEntry {
  id: string;
  name: string;
  status: keyof typeof STACK_STATUS;
  statusNote: string;
  does: string;
  replaced?: string;
  broke?: string;
  /** Repository paths this entry was written from. Not shown on the page. */
  sources: string[];
}

export const AUTOMATION_STACK_META = {
  title: 'The automation behind Pearson Media | Dan Pearson',
  heading: 'The automation behind Pearson Media',
  description:
    'What each piece of automation at Pearson Media does, what it replaced, what broke, and which pieces are switched off.',
  intro:
    'Seven pieces, described by what their code does. Each says whether it is running, because built and running are different claims.',
  written: '2026-12-22',
} as const;

export const AUTOMATION_STACK: StackEntry[] = [
  {
    id: 'content',
    name: 'Daily news brief and buying guide',
    status: 'unconfirmed',
    statusNote:
      'On 22 December 2026 the public site had no AI news brief, and its newest buying guide was dated 16 December 2025.',
    does: 'Once a day it reads nine AI news feeds, picks one story from the last 36 hours, reads the source and writes an analysis with its sources listed. A second job researches one product search and writes a buying guide with an affiliate disclosure. A brief that fails the quality check is saved as a draft instead of published.',
    replaced:
      'Scenarios in an outside automation tool, which called the same two jobs over the web on a timer.',
    broke:
      'The jobs started refusing the outside calls after a change to how they are authorised. The schedule lived somewhere else and nothing recorded a missed day, so the posts stopped for weeks before anyone fixed it. The schedule now sits beside the jobs, and every attempt leaves a record.',
    sources: [
      'supabase/functions/generate-ai-article/index.ts',
      'supabase/functions/amazon-article-pipeline/index.ts',
      'supabase/migrations/20260923000001_content_automation.sql',
    ],
  },
  {
    id: 'maintenance',
    name: 'Scheduled maintenance',
    status: 'unconfirmed',
    statusNote: 'Its results are only visible from the inside, so this page does not vouch for it.',
    does: 'A scheduler starts whatever is due: it checks article links for dead pages, tells search engines about new articles, clears expired sessions and deletes visitor records once they are past their retention date.',
    broke:
      'Three tasks did nothing and reported success. They now record that they were skipped, and why. A slow task could also be started a second time while the first was still going, so each run now has to claim its task first.',
    sources: [
      'supabase/functions/maintenance-runner/index.ts',
      'supabase/migrations/20261117000301_edge_ops_idempotency.sql',
    ],
  },
  {
    id: 'leads',
    name: 'Lead capture',
    status: 'unconfirmed',
    statusNote: 'The version described here was finished on 22 December 2026.',
    does: 'A contact message or audit request is stored first and emailed second, with the page and link it came from. The admin shows each lead with a stage and the date of every stage change.',
    replaced: 'A contact form that sent an email and stored nothing.',
    broke:
      'With email as the only copy, a message whose email failed was gone. A failed email now leaves a stored lead marked as not notified.',
    sources: [
      'supabase/functions/send-contact-email/handler.ts',
      'supabase/functions/submit-audit-request/handler.ts',
      'supabase/migrations/20261221000301_lead_capture.sql',
    ],
  },
  {
    id: 'newsletter',
    name: 'Newsletter sending',
    status: 'off',
    statusNote: 'It has a master switch, which starts off, and it has not been turned on.',
    does: 'It sends an issue, or a three-email sequence after signup, to people who confirmed their address. Each send is claimed before it goes out, so a retry or a double click cannot mail anyone twice. If it is unclear whether an email went, it is recorded as unknown and not sent again.',
    replaced: 'A list that could collect addresses and export them, but not write to them.',
    sources: [
      'supabase/functions/newsletter-send/handler.ts',
      'supabase/functions/_shared/newsletter-config.ts',
      'supabase/migrations/20261221000401_newsletter_issues_and_nurture.sql',
    ],
  },
  {
    id: 'voice',
    name: 'Social posting',
    status: 'off',
    statusNote: 'It is in dry run and has not been deployed. Nothing it writes is posted.',
    does: 'It drafts three social posts a day, each from a product page it fetched or a story Dan confirmed, and renders the slides. A checker looks for engagement bait and for claims with no source. A draft that fails is rewritten once, and if it fails again that slot is skipped for the day.',
    replaced:
      "An earlier attempt that told a model to write in the style of well-known sales personalities. Dan's verdict on the posts was 'pretty bad'.",
    broke:
      'The earlier attempt imitated a voice instead of following rules written for one, and nothing stopped the model from making up a story.',
    sources: [
      'services/voice-engine/README.md',
      'services/voice-engine/src/config.ts',
      'services/voice-engine/src/checker.ts',
      'docs/voice-engine/DESIGN.md',
    ],
  },
  {
    id: 'production-check',
    name: 'Nightly check of the live site',
    status: 'unconfirmed',
    statusNote:
      'It was added on 22 December 2026 and is scheduled nightly. No run had finished when this was written.',
    does: 'It asks the live site for its pages, feeds and articles without changing anything, and looks for placeholder text, dead affiliate tags, missing articles and blocked crawlers. Problems go into one issue, which closes itself when everything passes. A check that could not run counts as a failure.',
    broke:
      'It exists because placeholder articles and empty homepage sections sat on the live site while every automated test passed. The tests used a stand-in for the database, so they never saw the real one.',
    sources: ['scripts/verify-production.mjs', '.github/workflows/verify-production.yml'],
  },
  {
    id: 'drift-audit',
    name: 'Database drift audit',
    status: 'unconfirmed',
    statusNote: 'It runs by hand, not on a schedule, and changes nothing.',
    does: 'It compares the live database with the structure its change history should have produced, and explains each difference in plain English with the change that defines it.',
    replaced: 'An assumption. Older changes had been marked as applied in one go without checking.',
    sources: ['scripts/sql/audit-schema-drift.sql', 'scripts/generate-schema-manifest.mjs'],
  },
];

/** What the draft still needs from Dan, in the order the page lists it. */
export const stackGaps = (entry: StackEntry): string[] => [
  ...(entry.replaced ? [] : ['what it replaced']),
  ...(entry.broke ? [] : ['what broke']),
];

export function automationStackArticle(site = 'https://danpearson.net') {
  const url = `${site}${AUTOMATION_STACK_PATH}`;
  return {
    headline: AUTOMATION_STACK_META.heading,
    description: AUTOMATION_STACK_META.description,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    datePublished: AUTOMATION_STACK_META.written,
    dateModified: AUTOMATION_STACK_META.written,
    articleSection: 'Automation',
  };
}
