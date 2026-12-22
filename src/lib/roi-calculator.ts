import { SERVICE_TIERS } from '@/lib/crm-automation';
import { CRM_AI_PRICES } from '../../supabase/functions/_shared/crm-ai-prices.ts';
import {
  annualManualCost,
  dollars,
  paybackWeeks,
  WORKING_WEEKS,
} from '../../supabase/functions/_shared/roi-calculator.ts';

/** The browser's side of the calculator; the arithmetic is in the shared modules. */
export * from '../../supabase/functions/_shared/crm-ai-prices.ts';
export * from '../../supabase/functions/_shared/roi-calculator.ts';

/** In words, on the page and in its static copy. */
const EXAMPLE = { seats: 20, hours: 4, hourlyCost: 60 };

export const FORMULA = `Seats x hours per rep per week x ${WORKING_WEEKS} working weeks x loaded hourly cost. ${EXAMPLE.seats} seats at ${EXAMPLE.hours} hours a week and ${dollars(EXAMPLE.hourlyCost)} an hour is ${dollars(annualManualCost(EXAMPLE))} a year.`;

export const UNCONFIRMED_NOTE = CRM_AI_PRICES.unconfirmed.length
  ? `${CRM_AI_PRICES.unconfirmed.join(' and ')} is missing: its current price could not be confirmed on its own pricing page.`
  : '';

export const RECOVERY_LIMITS = { min: 1, max: 100, step: 1 } as const;

/** Working weeks until the time won back is worth the audit's fee. */
export function auditPaybackWeeks(annualCost: number, sharePercent: number): number {
  const { priceMin } = SERVICE_TIERS[0];
  if (priceMin === undefined) throw new Error('The audit has no published price');
  return paybackWeeks(priceMin, annualCost, sharePercent);
}

/** "about 3 working weeks", rounded up. */
export function weeksText(weeks: number): string {
  if (weeks < 1) return 'less than one working week';
  const whole = Math.ceil(weeks - 1e-9);
  return `about ${whole.toLocaleString('en-US')} working ${whole === 1 ? 'week' : 'weeks'}`;
}
