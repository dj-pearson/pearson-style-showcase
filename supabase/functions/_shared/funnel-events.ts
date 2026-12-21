/**
 * The funnel vocabulary (LEAP-009): every event name, whether the site sends
 * it yet, and the only properties it may carry.
 *
 * Site code imports this through src/lib/funnel-events.ts. The file sits here
 * because the edge runtime ships supabase/functions and nothing else; two
 * copies would be free to disagree.
 *
 * No property may hold anything about a person. There is no free text: each
 * value has to match one of the patterns below, and none of them allows an @.
 */

const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
const PATH = /^\/[A-Za-z0-9/_-]{0,150}$/;
/** Button text and place names written in our own code. */
const LABEL = /^[A-Za-z0-9][A-Za-z0-9 ,.'&:/?$-]{0,59}$/;

interface EventSpec {
  /** false: named here so its page can send it, but no page does yet. */
  live: boolean;
  properties: Record<string, RegExp>;
}

const CTA = { cta: LABEL, location: LABEL, page: PATH };

export const FUNNEL_EVENTS = {
  article_viewed: { live: true, properties: { slug: SLUG } },
  cta_clicked: { live: true, properties: CTA },
  audit_cta_clicked: { live: true, properties: CTA },
  // LEAP-003. Set live to true in the change that sends them.
  scorecard_started: { live: false, properties: {} },
  scorecard_completed: { live: false, properties: { rung: /^[0-9]$/ } },
  // LEAP-005.
  roi_calculated: { live: false, properties: {} },
  /** The /book-audit answers were stored. */
  audit_requested: { live: true, properties: {} },
  /** The calendar was opened. The booking itself happens on another site. */
  booking_opened: { live: true, properties: {} },
  payment_completed: { live: false, properties: {} },
  contact_sent: { live: true, properties: {} },
  newsletter_requested: { live: true, properties: {} },
} as const satisfies Record<string, EventSpec>;

export type FunnelEventName = keyof typeof FUNNEL_EVENTS;

export type FunnelProperties<N extends FunnelEventName> = Partial<
  Record<keyof (typeof FUNNEL_EVENTS)[N]['properties'], string>
>;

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
  const allowed: Record<string, RegExp> = FUNNEL_EVENTS[name].properties;
  const row: FunnelEventRow = { event: name, session_id, properties: {} };
  for (const [key, value] of Object.entries(properties)) {
    if (!hasOwn(allowed, key)) return fail(`${name} does not take this property`);
    if (typeof value !== 'string' || !allowed[key].test(value)) return fail(`Invalid ${key}`);
    row.properties[key] = value;
  }
  return { ok: true, row };
}
