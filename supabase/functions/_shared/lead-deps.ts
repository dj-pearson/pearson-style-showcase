import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.51.0';
import { Resend } from 'npm:resend@2.0.0';
import { EmailRefused, type LeadDeps } from './leads.ts';

/**
 * The live database client and mailer for the lead functions. Built per
 * request: at module scope a missing variable threw on import and the server
 * answered every call with a generic 500.
 */
export function liveLeadDeps(): LeadDeps {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set');

  return {
    db: createClient(url, key),
    // Overridable per environment; the fallback matches the owner address
    // send-notification-email defaults to.
    ownerEmail: Deno.env.get('CONTACT_EMAIL') || 'pearsonperformance@gmail.com',
    async sendEmail({ to, subject, html, text, replyTo }) {
      // A missing key fails the email, not the request: the lead is stored
      // first and flagged as not notified.
      const resendKey = Deno.env.get('RESEND_API');
      if (!resendKey) throw new EmailRefused('RESEND_API is not set');
      const { error } = await new Resend(resendKey).emails.send({
        // Verified sending identity. resend.dev senders only deliver to the
        // Resend account owner, which silently drops mail to anyone else.
        from: Deno.env.get('CONTACT_FROM') || 'Dan Pearson <noreply@danpearson.net>',
        to: [to],
        // resend@2.0.0 takes snake_case here. camelCase replyTo was not added
        // until v3.2, so spelling it that way against this pin silently drops
        // the header and replies go to CONTACT_FROM instead of the sender.
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        html,
        ...(text ? { text } : {}),
      });
      if (error) {
        // Resend's error body has statusCode, which this version doesn't type.
        // A 4xx is a refusal; after a 5xx the message may still have gone out.
        const status = Number((error as { statusCode?: unknown }).statusCode);
        const message = `Resend rejected the email: ${error.message}`;
        throw status >= 400 && status < 500 ? new EmailRefused(message) : new Error(message);
      }
    },
  };
}
