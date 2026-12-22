/**
 * What each CRM vendor charges for the tier that carries its AI (LEAP-005).
 *
 * To update: open every sourceUrl, correct the figures, and set asOf to the day
 * you did it. Every dollar figure needs the vendor's own page it was read on;
 * citedTiers() drops a tier where one is missing, so it never reaches the page.
 * Keep dollar amounts out of `note`, where they would have no source.
 */

export interface PriceFigure {
  usd: number;
  /** The vendor's page the figure is on. */
  sourceUrl: string;
}

export interface AiTier {
  id: string;
  /** A value from CALCULATOR_CRMS in roi-calculator.ts. */
  crm: string;
  name: string;
  /** Per month. */
  price: PriceFigure & { per: 'seat' | 'account'; from?: boolean };
  billing: string;
  /** Charged once, in the first year. */
  oneOff?: PriceFigure & { label: string };
  /** 'licence' is the whole seat; 'add-on' comes on top of the licence. */
  covers: 'licence' | 'add-on';
  note: string;
}

export const CRM_AI_PRICES: { asOf: string; tiers: AiTier[]; unconfirmed: string[] } = {
  asOf: '2026-12-22',
  tiers: [
    {
      id: 'hubspot-sales-professional',
      crm: 'hubspot',
      name: 'HubSpot Sales Hub Professional',
      price: {
        usd: 100,
        per: 'seat',
        sourceUrl: 'https://legal.hubspot.com/hubspot-product-and-services-catalog',
      },
      billing: 'monthly list price; an annual commitment costs less',
      oneOff: {
        usd: 1500,
        label: 'required onboarding',
        sourceUrl: 'https://www.hubspot.com/pricing/sales',
      },
      covers: 'licence',
      note: 'Includes 3,000 HubSpot Credits a month, which the AI agents spend. Going over is billed on top.',
    },
    {
      id: 'salesforce-agentforce-for-sales',
      crm: 'salesforce',
      name: 'Salesforce Agentforce for Sales',
      price: {
        usd: 150,
        per: 'seat',
        from: true,
        sourceUrl: 'https://www.salesforce.com/sales/pricing/',
      },
      billing: 'starting price for the add-on',
      covers: 'add-on',
      note: 'Needs the Core edition or above. If you are on Starter or Pro Suite, the upgrade costs extra.',
    },
    {
      id: 'gohighlevel-ai-employee-unlimited',
      crm: 'gohighlevel',
      name: 'GoHighLevel AI Employee Unlimited',
      price: { usd: 97, per: 'account', sourceUrl: 'https://www.gohighlevel.com/pricing' },
      billing: 'per sub-account, billed monthly',
      covers: 'add-on',
      note: 'One flat price for a sub-account, however many people use it. Phone and message charges are separate.',
    },
    {
      id: 'zoho-crm-enterprise',
      crm: 'zoho',
      name: 'Zoho CRM Enterprise',
      price: {
        usd: 40,
        per: 'seat',
        sourceUrl: 'https://www.zoho.com/crm/zohocrm-pricing-enterprise.html',
      },
      billing: 'billed annually; paying monthly costs more',
      covers: 'licence',
      note: 'Zia, the AI assistant, comes with the licence.',
    },
  ],
  /** Vendors whose price could not be read on their own page on that date. */
  unconfirmed: ['Pipedrive'],
};

const isCited = ({ usd, sourceUrl }: PriceFigure): boolean =>
  usd > 0 && /^https:\/\/\S+$/.test(sourceUrl ?? '');

/**
 * The tiers that may be shown, the visitor's own CRM first. A tier with an
 * unsourced one-off fee goes too: leaving only the fee out would understate it.
 */
export function citedTiers(crm?: string, tiers: AiTier[] = CRM_AI_PRICES.tiers): AiTier[] {
  const cited = tiers.filter(
    (tier) => isCited(tier.price) && (!tier.oneOff || isCited(tier.oneOff))
  );
  return [...cited.filter((tier) => tier.crm === crm), ...cited.filter((tier) => tier.crm !== crm)];
}

/** Twelve months of a tier, plus anything charged once. */
export function firstYearCost({ price, oneOff }: AiTier, seats: number): number {
  return price.usd * (price.per === 'seat' ? seats : 1) * 12 + (oneOff?.usd ?? 0);
}

const usd = (amount: number): string => `$${amount.toLocaleString('en-US')}`;

/** "from $150 per seat per month, plus $1,500 for required onboarding". */
export function priceText({ price, oneOff }: AiTier): string {
  const monthly = `${price.from ? 'from ' : ''}${usd(price.usd)} per ${price.per} per month`;
  return oneOff ? `${monthly}, plus ${usd(oneOff.usd)} once for ${oneOff.label}` : monthly;
}
