/**
 * The calculator's figures as one email. The visitor contributes three checked
 * numbers and a CRM from a list; every word is ours.
 */
import { citedTiers, CRM_AI_PRICES, firstYearCost, priceText } from '../_shared/crm-ai-prices.ts';
import { layoutEmail, REPORT_FOOTER, type ReportEmail } from '../_shared/report-layout.ts';
import {
  annualManualCost,
  breakEvenText,
  CALCULATOR_CRMS,
  dollars,
  WORKING_WEEKS,
  type CalculatorInputs,
} from '../_shared/roi-calculator.ts';

const PAGE = 'https://danpearson.net/tools/crm-automation-roi-calculator';

export function roiReportEmail(inputs: CalculatorInputs, postalAddress = ''): ReportEmail {
  const annual = annualManualCost(inputs);
  const { seats, hours, hourlyCost, crm } = inputs;

  return layoutEmail(
    `Manual CRM entry: ${dollars(annual)} a year`,
    [
      { heading: `${dollars(annual)} a year` },
      {
        paragraph: `That is what your team's CRM admin costs in seller time: ${seats} seats x ${hours} hours a week x ${WORKING_WEEKS} working weeks x ${dollars(hourlyCost)} an hour.`,
      },
      { paragraph: `CRM you chose: ${CALCULATOR_CRMS[crm]}.` },
      {
        paragraph:
          'Automation turns those hours into free hours. Whether they turn into sales is up to how the team uses them.',
      },
      { heading: 'What the AI tiers cost' },
      {
        paragraph: `First year for ${seats} seats, from each vendor's own page, read on ${CRM_AI_PRICES.asOf}.`,
      },
      ...citedTiers(crm).flatMap((tier) => {
        const cost = firstYearCost(tier, seats);
        return [
          {
            paragraph: `${tier.name}: ${tier.price.from ? 'from ' : ''}${dollars(cost)} in the first year. It ${breakEvenText(cost, annual)}. Price: ${priceText(tier)}, ${tier.billing}. ${tier.covers === 'add-on' ? 'On top of the licence. ' : 'The whole licence. '}${tier.note}`,
          },
          { link: tier.price.sourceUrl, label: 'Price source' },
          ...(tier.oneOff ? [{ link: tier.oneOff.sourceUrl, label: 'Onboarding fee source' }] : []),
        ];
      }),
      { link: PAGE, label: 'Change the numbers' },
    ],
    [REPORT_FOOTER, postalAddress]
  );
}
