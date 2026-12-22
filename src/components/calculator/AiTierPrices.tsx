import {
  annualManualCost,
  breakEvenText,
  citedTiers,
  CRM_AI_PRICES,
  dollars,
  firstYearCost,
  priceText,
  UNCONFIRMED_NOTE,
  type CalculatorInputs,
} from '@/lib/roi-calculator';

const LINK = 'text-primary underline underline-offset-2';

const readOn = new Date(`${CRM_AI_PRICES.asOf}T12:00:00Z`).toLocaleDateString('en-US', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

/** The vendors' prices, and what they come to once there is a team to price. */
const AiTierPrices = ({ inputs }: { inputs: CalculatorInputs | null }) => (
  <section aria-labelledby="ai-tiers" className="space-y-4">
    <h2 id="ai-tiers" className="text-xl sm:text-2xl font-bold text-foreground">
      What the AI tiers cost
    </h2>
    <p className="max-w-[68ch] text-base leading-relaxed text-muted-foreground">
      Prices as of <time dateTime={CRM_AI_PRICES.asOf}>{readOn}</time>, each read on the
      vendor&apos;s own page. They change often, so check the source before you budget.{' '}
      {UNCONFIRMED_NOTE}
    </p>
    <ul className="divide-y divide-border border-y border-border">
      {citedTiers(inputs?.crm).map((tier) => {
        const cost = inputs && firstYearCost(tier, inputs.seats);
        return (
          <li key={tier.id} className="space-y-1 py-5 text-base leading-relaxed">
            <h3 className="font-semibold text-foreground">
              {tier.name}
              {tier.crm === inputs?.crm && ' (your CRM)'}
            </h3>
            {inputs && cost !== null && (
              <p className="text-foreground">
                <span className="font-semibold tabular-nums">
                  {tier.price.from && 'From '}
                  {dollars(cost)}
                </span>{' '}
                in the first year. It {breakEvenText(cost, annualManualCost(inputs))}.
              </p>
            )}
            <p className="max-w-[68ch] text-muted-foreground">
              List price: {priceText(tier)} ({tier.billing}).{' '}
              {tier.covers === 'add-on'
                ? 'This comes on top of the CRM licence.'
                : 'This is the whole licence, so if you already pay for one, only the difference is new.'}{' '}
              {tier.note}
            </p>
            <p className="flex flex-wrap gap-x-4">
              <a
                href={tier.price.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={LINK}
              >
                Source for the {tier.name} price
              </a>
              {tier.oneOff && (
                <a
                  href={tier.oneOff.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={LINK}
                >
                  Source for the onboarding fee
                </a>
              )}
            </p>
          </li>
        );
      })}
    </ul>
  </section>
);

export default AiTierPrices;
