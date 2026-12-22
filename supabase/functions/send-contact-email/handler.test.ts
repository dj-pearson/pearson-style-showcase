import { assertEquals, assert } from '../_shared/test-asserts.ts';
import { fakeLeadDeps, leadRequest } from '../_shared/fake-lead-deps.ts';
import { createContactHandler } from './handler.ts';

const SUBMISSION = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const message = {
  submission_id: SUBMISSION,
  name: 'Jane Doe',
  email: 'jane@example.com',
  subject: 'Consulting',
  message: 'Our pipeline is fiction.',
  cta_id: 'connect-form',
  referring_page: '/news/some-article',
  attribution: {
    landing_page: '/news/some-article',
    referrer: 'https://www.google.com/',
    utm_source: 'newsletter',
  },
};

Deno.test('a submission is stored with its source before any email goes out', async () => {
  const fake = fakeLeadDeps();
  const response = await createContactHandler(() => fake.deps)(leadRequest(message));

  assertEquals(response.status, 200);
  assertEquals((await response.json()).notified, true);
  assertEquals(fake.events, [
    'insert contact_submissions',
    'email owner@example.com',
    'email jane@example.com',
  ]);

  const [row] = fake.tables.contact_submissions;
  assertEquals(fake.tables.contact_submissions.length, 1);
  assertEquals(row.message, 'Our pipeline is fiction.');
  assertEquals(row.cta_id, 'connect-form');
  assertEquals(row.landing_page, '/news/some-article');
  assertEquals(row.referrer_url, 'https://www.google.com/');
  assertEquals(row.utm_source, 'newsletter');
  assertEquals(row.utm_medium, null);
  assertEquals(row.notification_status, 'sent');
  assertEquals(fake.emails[0].replyTo, 'jane@example.com');
});

Deno.test('a failed insert is a 500 and sends nothing', async () => {
  const fake = fakeLeadDeps();
  fake.fail.insert = true;
  const response = await createContactHandler(() => fake.deps)(leadRequest(message));

  assertEquals(response.status, 500);
  assert((await response.json()).error);
  assertEquals(fake.events, []);
});

Deno.test('missing server configuration is a 500, not a silent success', async () => {
  const response = await createContactHandler(() => {
    throw new Error('SUPABASE_URL is not set');
  })(leadRequest(message));
  assertEquals(response.status, 500);
});

Deno.test('a mail failure keeps the lead and flags it', async () => {
  const fake = fakeLeadDeps();
  fake.fail.email = true;
  const response = await createContactHandler(() => fake.deps)(leadRequest(message));

  assertEquals(response.status, 200);
  assertEquals((await response.json()).notified, false);
  assertEquals(fake.tables.contact_submissions.length, 1);
  assertEquals(fake.tables.contact_submissions[0].notification_status, 'failed');
});

Deno.test('the same submission twice makes one lead and one notification', async () => {
  const fake = fakeLeadDeps();
  const handler = createContactHandler(() => fake.deps);
  const responses = await Promise.all([
    handler(leadRequest(message)),
    handler(leadRequest(message)),
  ]);

  assertEquals(
    responses.map((r) => r.status),
    [200, 200]
  );
  assertEquals(fake.tables.contact_submissions.length, 1);
  assertEquals(fake.emails.filter((e) => e.to === 'owner@example.com').length, 1);
});

Deno.test('retrying after a mail failure sends the notification that was missed', async () => {
  const fake = fakeLeadDeps();
  const handler = createContactHandler(() => fake.deps);
  fake.fail.email = true;
  await handler(leadRequest(message));
  fake.fail.email = false;
  const response = await handler(leadRequest(message));

  assertEquals((await response.json()).notified, true);
  assertEquals(fake.tables.contact_submissions.length, 1);
  assertEquals(fake.tables.contact_submissions[0].notification_status, 'sent');
  assertEquals(fake.emails.filter((e) => e.to === 'owner@example.com').length, 1);
});

Deno.test('a repeat reports the owner as told only once the row says sent', async () => {
  const fake = fakeLeadDeps();
  const handler = createContactHandler(() => fake.deps);
  await handler(leadRequest(message));
  const [row] = fake.tables.contact_submissions;
  assertEquals((await (await handler(leadRequest(message))).json()).notified, true);

  row.notification_status = 'pending';
  const response = await handler(leadRequest(message));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).notified, false);
  assertEquals(fake.emails.filter((e) => e.to === 'owner@example.com').length, 1);
});

Deno.test('a thank-you mail that never gets an answer does not hold up the reply', async () => {
  const fake = fakeLeadDeps();
  const send = fake.deps.sendEmail;
  fake.deps.sendEmail = (email) =>
    email.to === 'owner@example.com' ? send(email) : new Promise(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const response = await Promise.race([
    createContactHandler(() => fake.deps, 20)(leadRequest(message)),
    new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), 2000))),
  ]);
  clearTimeout(timer);
  if (!response) throw new Error('the handler is still waiting for the thank-you mail');
  assertEquals(response.status, 200);
  assertEquals((await response.json()).notified, true);
});

Deno.test('a page cached from before the change can still submit', async () => {
  const fake = fakeLeadDeps();
  const { name, email, subject, message: body } = message;
  const response = await createContactHandler(() => fake.deps)(
    leadRequest({ name, email, subject, message: body })
  );
  assertEquals(response.status, 200);
  const [row] = fake.tables.contact_submissions;
  assert(typeof row.submission_id === 'string' && row.submission_id.length === 36);
  assertEquals(row.cta_id, null);
});

Deno.test('invalid input is a 400 and stores nothing', async () => {
  const fake = fakeLeadDeps();
  const handler = createContactHandler(() => fake.deps);
  for (const bad of [
    { ...message, name: 'J' },
    { ...message, email: 'nope' },
    { ...message, subject: undefined },
    { ...message, message: 'short' },
    '{not json',
  ]) {
    assertEquals((await handler(leadRequest(bad))).status, 400);
  }
  assertEquals(fake.tables, {});
});
