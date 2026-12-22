import { AUDIT_CHECKS, type AuditCheck } from '@/lib/crm-automation';
import { SCORECARD_PATH } from '@/lib/crm-paths';
import {
  SCORECARD_CHECKS,
  type ScorecardCheck,
} from '../../supabase/functions/_shared/scorecard.ts';

/** The browser's side of the scorecard; the scoring is in the shared module. */
export * from '../../supabase/functions/_shared/scorecard.ts';

export type ScorecardQuestion = ScorecardCheck & Pick<AuditCheck, 'question'>;

/** One question per published audit check, in the published order. */
export const SCORECARD_QUESTIONS: ScorecardQuestion[] = AUDIT_CHECKS.map((check) => {
  const scoring = SCORECARD_CHECKS.find(({ name }) => name === check.name);
  if (!scoring) throw new Error(`No scorecard answers for the audit check "${check.name}"`);
  return { ...scoring, question: check.question };
});

export const scorecardResultPath = (id: string): string => `${SCORECARD_PATH}/r/${id}`;

/** The audit form, carrying the saved result when there is one. */
export const scorecardAuditPath = (resultId: string | null): string =>
  `/book-audit?cta=scorecard-result${resultId ? `&scorecard=${encodeURIComponent(resultId)}` : ''}`;
