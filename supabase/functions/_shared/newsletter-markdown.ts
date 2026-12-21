/**
 * The small Markdown subset an issue can use, rendered for email (LEAP-007):
 * paragraphs, # headings, "- " and "1. " lists, **bold**, *italic* and
 * [links](https://...). Everything else, including raw HTML, comes out as the
 * literal text that was typed.
 */
import { escapeHtml } from './html-escape.ts';

const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s()]+)\)/g;
const BULLET = /^[-*] +/;
const NUMBER = /^\d+[.)] +/;
const HEADING = /^#{1,3} +/;

function emphasisHtml(raw: string): string {
  return escapeHtml(raw)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}

function inlineHtml(raw: string): string {
  let out = '';
  let last = 0;
  for (const m of raw.matchAll(LINK)) {
    out += emphasisHtml(raw.slice(last, m.index));
    out += `<a href="${escapeHtml(m[2])}" style="color: #0b5cad;">${emphasisHtml(m[1])}</a>`;
    last = m.index + m[0].length;
  }
  return (out + emphasisHtml(raw.slice(last))).replace(/\n/g, '<br>');
}

function inlineText(raw: string): string {
  return raw
    .replace(LINK, '$1: $2')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1');
}

/** Blank lines separate blocks; a list or heading also starts its own block. */
function blocks(markdown: string): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length) out.push(current);
    current = [];
  };
  const kind = (line: string) => (BULLET.test(line) ? 'ul' : NUMBER.test(line) ? 'ol' : 'p');
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
    } else if (HEADING.test(line)) {
      flush();
      out.push([line]);
    } else {
      if (current.length && kind(current[0]) !== kind(line)) flush();
      current.push(line);
    }
  }
  flush();
  return out;
}

export function markdownToEmailHtml(markdown: string): string {
  return blocks(markdown)
    .map((lines) => {
      const first = lines[0];
      if (HEADING.test(first)) {
        return `    <h2 style="margin: 28px 0 12px; font-size: 20px; line-height: 1.3;">${inlineHtml(first.replace(HEADING, ''))}</h2>`;
      }
      const marker = BULLET.test(first) ? BULLET : NUMBER.test(first) ? NUMBER : null;
      if (marker) {
        const tag = marker === BULLET ? 'ul' : 'ol';
        const items = lines
          .map((l) => `<li style="margin: 0 0 8px;">${inlineHtml(l.replace(marker, ''))}</li>`)
          .join('');
        return `    <${tag} style="margin: 0 0 20px; padding-left: 22px;">${items}</${tag}>`;
      }
      return `    <p style="margin: 0 0 20px;">${inlineHtml(lines.join('\n'))}</p>`;
    })
    .join('\n');
}

export function markdownToEmailText(markdown: string): string {
  return blocks(markdown)
    .map((lines) => lines.map((l) => inlineText(l.replace(HEADING, ''))).join('\n'))
    .join('\n\n');
}
