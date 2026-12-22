/**
 * The funnel vocabulary (LEAP-009): every event name, whether the site sends
 * it yet, and the only properties it may carry.
 *
 * Site code imports this through src/lib/funnel-events.ts. The file sits here
 * because the edge runtime ships supabase/functions and nothing else; two
 * copies would be free to disagree.
 *
 * No property may hold anything about a person. A button and its place must be
 * on the lists below; a page or article address must fit its pattern and may
 * not contain a record id (see redact-ids.ts).
 */
import { containsId } from './redact-ids.ts';

const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
const PATH = /^\/[A-Za-z0-9/_-]{0,150}$/;

/**
 * Every button trackCTA() may name, and every place it may sit. trackCTA()
 * takes only these, so a new one fails the type check until it is added here,
 * and track-event has to be deployed before the page that sends it.
 */
export const FUNNEL_CTAS = [
  'Book a CRM automation audit',
  'Book an audit',
  'Contact',
  'Discuss Your Project',
  'Email Dan',
  'Read the full argument',
  'Run your numbers',
  'Score your CRM',
  'See a call become a record',
  'See how it works',
  'See pricing',
  'View Case Studies',
  'View My Work',
] as const;

export const FUNNEL_LOCATIONS = [
  'About',
  'Accessibility',
  'AI Tools',
  'Article end',
  'Ask Dan',
  'Author byline',
  'Calculator result',
  'Call demo',
  'Case Studies',
  'Connect page',
  'CRM money page audit',
  'CRM money page footer',
  'CRM money page hero',
  'CRM money page ladder',
  'Hero',
  'Homepage CTA',
  'Homepage thesis',
  'Nav desktop',
  'Nav mobile',
  'Projects',
  'Scorecard result',
] as const;

export type FunnelCta = (typeof FUNNEL_CTAS)[number];
export type FunnelLocation = (typeof FUNNEL_LOCATIONS)[number];

type Rule = RegExp | readonly string[];

interface EventSpec {
  /** false: named here so its page can send it, but no page does yet. */
  live: boolean;
  properties: Record<string, Rule>;
}

const CTA = { cta: FUNNEL_CTAS, location: FUNNEL_LOCATIONS, page: PATH };

export const FUNNEL_EVENTS = {
  article_viewed: { live: true, properties: { slug: SLUG } },
  cta_clicked: { live: true, properties: CTA },
  audit_cta_clicked: { live: true, properties: CTA },
  scorecard_started: { live: true, properties: {} },
  scorecard_completed: { live: true, properties: { rung: /^[0-9]$/ } },
  /** The calculator showed a result. */
  roi_calculated: { live: true, properties: {} },
  /** A record was shown on /tools/call-to-crm-demo. */
  call_demo_run: { live: true, properties: { call: ['sample', 'pasted'] } },
  /** The /book-audit answers were stored. */
  audit_requested: { live: true, properties: {} },
  /** The calendar was opened. The booking itself happens on another site. */
  booking_opened: { live: true, properties: {} },
  payment_completed: { live: false, properties: {} },
  contact_sent: { live: true, properties: {} },
  newsletter_requested: { live: true, properties: {} },
  /** A workflow export was downloaded from a teardown (LEAP-008). */
  export_downloaded: { live: true, properties: { slug: SLUG } },
} as const satisfies Record<string, EventSpec>;

export type FunnelEventName = keyof typeof FUNNEL_EVENTS;

type Rules<N extends FunnelEventName> = (typeof FUNNEL_EVENTS)[N]['properties'];

export type FunnelProperties<N extends FunnelEventName> = {
  [K in keyof Rules<N>]?: Rules<N>[K] extends readonly (infer V)[] ? V : string;
};

/** Rows older than this are deleted daily. The privacy policy prints it. */
export const FUNNEL_RETENTION_MONTHS = 13;

/** One row of funnel_events, minus what the database fills in. */
export interface FunnelEventRow {
  event: FunnelEventName;
  session_id: string;
  properties: Record<string, string>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Object.hasOwn is newer than the site's TypeScript lib setting.
const hasOwn = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const follows = (value: string, rule: Rule): boolean =>
  (rule instanceof RegExp ? rule.test(value) : rule.includes(value)) && !containsId(value);

/** Checks a request body. A bad part refuses the whole event. */
export function parseFunnelEvent(
  body: unknown
): { ok: true; row: FunnelEventRow } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });

  if (!isRecord(body)) return fail('Invalid request');
  const { event, session_id, properties = {} } = body;

  if (typeof event !== 'string' || !hasOwn(FUNNEL_EVENTS, event)) {
    return fail('Unknown event');
  }
  if (typeof session_id !== 'string' || !UUID.test(session_id)) return fail('Invalid session_id');
  if (!isRecord(properties)) return fail('Invalid properties');

  const name = event as FunnelEventName;
  const allowed: Record<string, Rule> = FUNNEL_EVENTS[name].properties;
  const row: FunnelEventRow = { event: name, session_id, properties: {} };
  for (const [key, value] of Object.entries(properties)) {
    if (!hasOwn(allowed, key)) return fail(`${name} does not take this property`);
    if (typeof value !== 'string' || !follows(value, allowed[key])) return fail(`Invalid ${key}`);
    row.properties[key] = value;
  }
  return { ok: true, row };
}
