/**
 * The layout of an email someone asked for on the site: a report, or the
 * written read of a scorecard result. A public form passes fixed text and
 * numbers only: it must not be usable to send someone a message of the
 * sender's choosing.
 */
import { escapeHtml } from './html-escape.ts';

export interface ReportEmail {
  subject: string;
  html: string;
  text: string;
}

export type Block = { heading: string } | { paragraph: string } | { link: string; label: string };

export const REPORT_FOOTER =
  "You're getting this because someone asked for this report at danpearson.net and gave this address. It's a single email and doesn't put you on a list. If it wasn't you, ignore it.";

/** One plain email in both formats. Empty footer lines are left out. */
export function layoutEmail(subject: string, body: Block[], footerLines: string[]): ReportEmail {
  const footer = footerLines.filter(Boolean);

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
