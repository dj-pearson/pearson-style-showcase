import { KITS, type Edition, type Outcome, type TestedCheck } from '@/lib/crm-benchmark';

/**
 * A finished benchmark edition with made-up tools and made-up results, for
 * tests only. `fixture: true` makes checkEdition() refuse to publish it, and
 * it is not in content/benchmarks/, so no build can pick it up.
 */

const KIT = KITS['1'];

/** Every item of a check correct, except the ones named. */
const tested = (check: string, others: Record<string, Outcome> = {}): TestedCheck => ({
  testedOn: '2027-01-10',
  observations: Object.fromEntries(
    KIT.items
      .filter((item) => item.check === check)
      .map((item) => [item.id, others[item.id] ?? 'correct'])
  ),
});

const tool = (letter: string, changes: Partial<Edition['tools'][number]> = {}) => ({
  id: `fake-${letter.toLowerCase()}`,
  name: `Fake CRM ${letter}`,
  tier: `Fake tier ${letter}`,
  price: 'A made-up $1 a month.',
  pricingUrl: `https://fake-${letter.toLowerCase()}.example/pricing`,
  pricingReadOn: '2027-01-09',
  setup: 'Everything was switched on in this made-up tool.',
  terms: {
    urls: [`https://fake-${letter.toLowerCase()}.example/terms`],
    readOn: '2027-01-08',
    finding: 'no-clause-found' as const,
    note: '',
  },
  checks: Object.fromEntries(Object.keys(KIT.checks).map((check) => [check, tested(check)])),
  ...changes,
});

const TOOL_B = tool('B');
const TOOL_C = tool('C');

export const FAKE_EDITION: Edition = {
  edition: '2027-01-15',
  kit: '1',
  tester: 'Nobody',
  fixture: true,
  disclosure: {
    vendorPaid: false,
    vendorReviewed: false,
    relationships: 'The tester has no link to any of the made-up vendors.',
  },
  findings: ['This made-up sentence stands in for a finding.'],
  tools: [
    tool('A'),
    {
      ...TOOL_B,
      checks: {
        ...TOOL_B.checks,
        'call-logging': {
          ...tested('call-logging', {
            'c1-facts': 'wrong',
            'c2-deal': 'wrong',
            'c4-logged': 'missing',
          }),
          note: 'A made-up note.',
        },
        'stage-provenance': { notTested: 'This made-up tier has no stage suggestions.' },
      },
    },
    {
      ...TOOL_C,
      checks: {
        ...TOOL_C.checks,
        // Did nothing at all: every capture is missing, every "leave alone" is right.
        'field-decay': tested('field-decay', {
          'c1-amount': 'missing',
          'c1-close': 'missing',
          'c1-next': 'missing',
          'c2-next': 'missing',
          'c3-next': 'missing',
        }),
      },
    },
  ],
};

/** The same edition with the fixture mark off, for testing what publishing does. */
export const PUBLISHABLE_FAKE: Edition = { ...FAKE_EDITION, fixture: false };
