/**
 * The scorecard report. One email, sent because someone typed this address
 * into the page; it adds nobody to a list and sells nothing.
 *
 * Everything in it comes from the fixed text in _shared/scorecard.ts. The
 * visitor contributes answer positions and the address in the To header, so
 * the form can't be used to send someone a message of the sender's choosing.
 */
import { escapeHtml } from '../_shared/html-escape.ts';
import {
  RUNGS,
  SCORECARD_CHECKS,
  scoreAnswers,
  type ScorecardAnswers,
} from '../_shared/scorecard.ts';

const SITE_URL = 'https://danpearson.net';

export interface ReportEmail {
  subject: string;
  html: string;
  text: string;
}

export type Block = { heading: string } | { paragraph: string } | { link: string; label: string };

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

const FOOTER =
  "You're getting this because someone asked for this report at danpearson.net and gave this address. It's a single email and doesn't put you on a list. If it wasn't you, ignore it.";
const FOOTER_WITH_TRIAGE =
  "You're getting this because someone asked for this report at danpearson.net and gave this address. They also asked for a short written read of the result, which comes as one more email. Neither puts you on a list. If it wasn't you, reply and say so, and the second one won't be sent.";

export function reportEmail(
  resultId: string,
  answers: ScorecardAnswers,
  postalAddress = '',
  triageRequested = false
): ReportEmail {
  const { rung } = scoreAnswers(answers);
  return layoutEmail(
    `Your CRM scorecard: rung ${rung}, ${RUNGS[rung].name}`,
    blocks(resultId, answers),
    [triageRequested ? FOOTER_WITH_TRIAGE : FOOTER, postalAddress].filter(Boolean)
  );
}

/** One plain email in both formats. The written read of a result uses it too. */
export function layoutEmail(subject: string, body: Block[], footer: string[]): ReportEmail {
  const text = [
    ...body.map((block) =>
      'heading' in block
        ? `\n${block.heading.toUpperCase()}`
        : 'link' in block
          ? `${block.label}: ${block.link}`
          : block.paragraph
    ),
    '\nDan Pearson',
    `\n--\n${footer.join('\n')}`,
  ]
    .join('\n')
    .trim();

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background: #ffffff;">
  <div style="max-width: 560px; margin: 0 auto; padding: 32px 20px; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; line-height: 1.6; color: #1f2328;">
${body
  .map((block) =>
    'heading' in block
      ? `    <h2 style="margin: 28px 0 8px; font-size: 20px; line-height: 1.3;">${escapeHtml(block.heading)}</h2>`
      : 'link' in block
        ? `    <p style="margin: 20px 0 0;"><a href="${escapeHtml(block.link)}" style="color: #0b5cad;">${escapeHtml(block.label)}</a></p>`
        : `    <p style="margin: 0 0 12px;">${escapeHtml(block.paragraph)}</p>`
  )
  .join('\n')}
    <p style="margin: 28px 0 0;">Dan Pearson</p>
    <p style="margin: 32px 0 0; padding-top: 16px; border-top: 1px solid #d8dee4; font-family: Arial, Helvetica, sans-serif; font-size: 13px; line-height: 1.5; color: #57606a;">${footer.map(escapeHtml).join('<br>')}</p>
  </div>
</body>
</html>`;

  return { subject, html, text };
}
