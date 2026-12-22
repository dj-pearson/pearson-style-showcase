/**
 * The scorecard report. One email, sent because someone typed this address
 * into the page; it adds nobody to a list and sells nothing.
 *
 * Everything in it comes from the fixed text in _shared/scorecard.ts. The
 * visitor contributes answer positions and the address in the To header, so
 * the form can't be used to send someone a message of the sender's choosing.
 */
import {
  layoutEmail,
  REPORT_FOOTER,
  type Block,
  type ReportEmail,
} from '../_shared/report-layout.ts';
import {
  RUNGS,
  SCORECARD_CHECKS,
  scoreAnswers,
  type ScorecardAnswers,
} from '../_shared/scorecard.ts';

const SITE_URL = 'https://danpearson.net';

function blocks(resultId: string, answers: ScorecardAnswers): Block[] {
  const result = scoreAnswers(answers);
  const rung = RUNGS[result.rung];
  return [
    { heading: `Rung ${result.rung}: ${rung.name}` },
    { paragraph: result.reason },
    { paragraph: rung.next },
    { heading: 'Points by group' },
    ...result.groups.map(({ group, points, max }) => ({
      paragraph: `${group}: ${points} of ${max}${group === result.weakestGroup ? ' (weakest)' : ''}`,
    })),
    ...(result.fixes.length ? [{ heading: 'Fix these first' }] : []),
    ...result.fixes.map(({ fix }, index) => ({
      paragraph: `${index + 1}. ${fix.title}. ${fix.text}`,
    })),
    { heading: 'All twelve checks' },
    ...SCORECARD_CHECKS.map((check) => {
      const answer = answers[check.id];
      const listed = result.fixes.includes(check);
      const isTop = answer === check.choices.length - 1;
      return {
        paragraph: `${check.group}, ${check.name}: ${check.choices[answer]}.${isTop || listed ? '' : ` To improve it: ${check.fix.text}`}`,
      };
    }),
    { link: `${SITE_URL}/tools/crm-automation-scorecard/r/${resultId}`, label: 'Open this result' },
    { link: `${SITE_URL}/tools/crm-automation-scorecard`, label: 'How the scoring works' },
  ];
}

const FOOTER_WITH_TRIAGE =
  "You're getting this because someone asked for this report at danpearson.net and gave this address. They also asked for a short written read of the result, which comes as one more email. Neither puts you on a list. If it wasn't you, reply and say so, and the second one won't be sent.";

export function reportEmail(
  resultId: string,
  answers: ScorecardAnswers,
  postalAddress = '',
  triageRequested = false
): ReportEmail {
  const { rung } = scoreAnswers(answers);
  const subject = `Your CRM scorecard: rung ${rung}, ${RUNGS[rung].name}`;
  return layoutEmail(subject, blocks(resultId, answers), [
    triageRequested ? FOOTER_WITH_TRIAGE : REPORT_FOOTER,
    postalAddress,
  ]);
}
