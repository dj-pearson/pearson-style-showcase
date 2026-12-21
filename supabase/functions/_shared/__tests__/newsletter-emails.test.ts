import { assert, assertEquals, assertStringIncludes } from '../test-asserts.ts';
import {
  confirmPageUrl,
  confirmationEmail,
  contentEmail,
  listUnsubscribeHeaders,
  oneClickUnsubscribeUrl,
  unsubscribePageUrl,
  welcomeEmail,
} from '../newsletter-emails.ts';

Deno.test('confirmation email links to the confirm page with the token', () => {
  const url = confirmPageUrl('abc_DEF-123');
  assertEquals(url, 'https://danpearson.net/newsletter/confirm?token=abc_DEF-123');
  const email = confirmationEmail(url);
  assertStringIncludes(email.html, `href="${url}"`);
  assertStringIncludes(email.text, url);
  assertStringIncludes(email.text, '7 days');
});

Deno.test('email HTML escapes interpolated URLs', () => {
  const email = confirmationEmail('https://danpearson.net/?a=1&b="><script>');
  assert(!email.html.includes('<script>'));
  assertStringIncludes(email.html, '&amp;b=&quot;&gt;&lt;script&gt;');
});

Deno.test('welcome email carries a real unsubscribe link, not a mailto', () => {
  const url = unsubscribePageUrl('id.sig');
  const email = welcomeEmail(url, { postalAddress: 'PO Box 1 & Co', nurture: false });
  assertStringIncludes(email.html, `href="${url}"`);
  assertStringIncludes(email.text, url);
  assert(!email.html.includes('mailto:'));
  assertStringIncludes(email.subject, "You're on the list");
  assertStringIncludes(email.html, 'PO Box 1 &amp; Co');
  assertStringIncludes(email.text, 'PO Box 1 & Co');
});

Deno.test('one-click headers follow RFC 8058', () => {
  const url = oneClickUnsubscribeUrl('id.sig', 'https://functions.example.test');
  assertEquals(url, 'https://functions.example.test/newsletter-unsubscribe?token=id.sig');
  const headers = listUnsubscribeHeaders(url);
  assertEquals(headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert(headers['List-Unsubscribe'].startsWith(`<${url}>`));
});

Deno.test('welcome mentions the three nurture emails only while they will be sent', () => {
  const url = unsubscribePageUrl('id.sig');
  const on = welcomeEmail(url, { postalAddress: 'PO Box 1', nurture: true });
  const off = welcomeEmail(url, { postalAddress: 'PO Box 1', nurture: false });
  assertStringIncludes(on.html, 'three short emails');
  assertStringIncludes(on.text, 'three short emails');
  assert(!off.html.includes('three short emails') && !off.text.includes('three short emails'));
});

Deno.test('confirmation email carries the unsubscribe link and address when given', () => {
  const unsub = unsubscribePageUrl('id.sig');
  const email = confirmationEmail(confirmPageUrl('t'), {
    postalAddress: 'PO Box 1',
    unsubscribeUrl: unsub,
  });
  for (const part of [email.html, email.text]) {
    assertStringIncludes(part, unsub);
    assertStringIncludes(part, 'PO Box 1');
  }
});

Deno.test('an issue renders with its footer and refuses to render without it', () => {
  const base = {
    subject: 'Hi <there>',
    bodyMarkdown: 'Body',
    unsubscribeUrl: unsubscribePageUrl('id.sig'),
    postalAddress: 'PO Box 1',
  };
  const email = contentEmail(base);
  assertStringIncludes(email.html, 'Hi &lt;there&gt;');
  assertStringIncludes(email.html, 'PO Box 1');
  assertStringIncludes(email.text, base.unsubscribeUrl);
  for (const bad of [{ postalAddress: ' ' }, { unsubscribeUrl: '' }]) {
    let threw = false;
    try {
      contentEmail({ ...base, ...bad });
    } catch {
      threw = true;
    }
    assert(threw, `rendered with ${JSON.stringify(bad)}`);
  }
});
