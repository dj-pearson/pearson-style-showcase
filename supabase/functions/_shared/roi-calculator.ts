/**
 * The cost-of-manual-capture calculator (LEAP-005). Pure, so the page, the
 * emailed copy and the test on the article's worked figures share one formula:
 *
 *   seats x hours per rep per week x 46 working weeks x loaded hourly cost
 *
 * The site imports it through src/lib/roi-calculator.ts.
 */
import { REPORT_REQUEST_RETENTION_DAYS } from './retention.ts';

export const WORKING_WEEKS = 46;

/** The values of CRM_OPTIONS in src/lib/crm-automation.ts; a test compares them. */
export const CALCULATOR_CRMS = {
  hubspot: 'HubSpot',
  salesforce: 'Salesforce',
  pipedrive: 'Pipedrive',
  gohighlevel: 'GoHighLevel',
  zoho: 'Zoho',
  other: 'Another CRM',
} as const;

export type CalculatorCrm = keyof typeof CALCULATOR_CRMS;

export interface CalculatorInputs {
  seats: number;
  /** Per rep, per week. */
  hours: number;
  hourlyCost: number;
  crm: CalculatorCrm;
}

/** The same bounds are CHECK constraints in 20261221000701. */
export const INPUT_LIMITS = {
  seats: { min: 1, max: 1000, step: 1 },
  hours: { min: 0.5, max: 60, step: 0.5 },
  hourlyCost: { min: 1, max: 1000, step: 1 },
} as const;

export type NumericInput = keyof typeof INPUT_LIMITS;

export function isValidInput(name: NumericInput, value: unknown): value is number {
  const { min, max, step } = INPUT_LIMITS[name];
  return (
    typeof value === 'number' && value >= min && value <= max && Number.isInteger(value / step)
  );
}

/** Exactly the four inputs in range, or null. */
export function parseInputs(value: unknown): CalculatorInputs | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { seats, hours, hourlyCost, crm, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  if (
    !isValidInput('seats', seats) ||
    !isValidInput('hours', hours) ||
    !isValidInput('hourlyCost', hourlyCost)
  ) {
    return null;
  }
  if (typeof crm !== 'string' || !Object.keys(CALCULATOR_CRMS).includes(crm)) return null;
  return { seats, hours, hourlyCost, crm: crm as CalculatorCrm };
}

/** Dollars a year spent on typing into the CRM. */
export function annualManualCost({
  seats,
  hours,
  hourlyCost,
}: Pick<CalculatorInputs, NumericInput>): number {
  return seats * hours * WORKING_WEEKS * hourlyCost;
}

/** The share of that time, in percent, that `cost` has to win back to break even. */
export function breakEvenPercent(cost: number, annualCost: number): number {
  return (cost / annualCost) * 100;
}

/** Working weeks until the time won back is worth `cost`. */
export function paybackWeeks(cost: number, annualCost: number, sharePercent: number): number {
  return cost / ((annualCost / WORKING_WEEKS) * (sharePercent / 100));
}

/** "$220,800". Whole dollars: the inputs are estimates. */
export const dollars = (amount: number): string => `$${Math.round(amount).toLocaleString('en-US')}`;

/** "12%", rounded up so it never promises break-even early. */
export const percentText = (percent: number): string =>
  percent < 1 ? 'under 1%' : `${Math.ceil(percent - 1e-9).toLocaleString('en-US')}%`;

/** What a price of `cost` has to achieve to be worth paying. */
export function breakEvenText(cost: number, annualCost: number): string {
  const percent = breakEvenPercent(cost, annualCost);
  return percent > 100
    ? 'costs more than all of that time is worth'
    : `has to win back ${percentText(percent)} of that time to cover its price`;
}

/** Shown beside the button and stored with the address as what was agreed to. */
export const REPORT_CONSENT = `Pressing the button asks for one email with these figures. I keep the address and the figures for ${REPORT_REQUEST_RETENTION_DAYS} days and send nothing else to it.`;
