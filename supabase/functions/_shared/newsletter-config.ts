/**
 * The switch and the settings every issue and nurture email needs (LEAP-007).
 *
 * loadSendConfig is the only way to get a SendConfig, and the send code takes
 * one as an argument, so nothing can go out around these checks:
 *
 *   NEWSLETTER_SEND_ENABLED    must be exactly 'true'. Unset, 'TRUE', '1' and
 *                              ' true' all mean off.
 *   NEWSLETTER_POSTAL_ADDRESS  the physical address line printed in each email
 *   NEWSLETTER_TOKEN_SECRET    signs the unsubscribe link
 *   RESEND_API                 the Resend key
 */

export interface SendConfig {
  postalAddress: string;
  tokenSecret: string;
  resendKey: string;
}

export type SendConfigResult =
  { ok: true; config: SendConfig } | { ok: false; enabled: boolean; missing: string[] };

type GetEnv = (name: string) => string | undefined;
const fromDeno: GetEnv = (name) => Deno.env.get(name);

export function isSendingEnabled(get: GetEnv = fromDeno): boolean {
  return get('NEWSLETTER_SEND_ENABLED') === 'true';
}

/** The postal address on one line, or '' when it is not configured. */
export function postalAddress(get: GetEnv = fromDeno): string {
  return (get('NEWSLETTER_POSTAL_ADDRESS') ?? '')
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(', ');
}

export function loadSendConfig(get: GetEnv = fromDeno): SendConfigResult {
  const enabled = isSendingEnabled(get);
  const config: SendConfig = {
    postalAddress: postalAddress(get),
    tokenSecret: (get('NEWSLETTER_TOKEN_SECRET') ?? '').trim(),
    resendKey: (get('RESEND_API') ?? '').trim(),
  };
  const missing = [
    !config.postalAddress && 'NEWSLETTER_POSTAL_ADDRESS',
    !config.tokenSecret && 'NEWSLETTER_TOKEN_SECRET',
    !config.resendKey && 'RESEND_API',
  ].filter((name): name is string => Boolean(name));

  if (!enabled || missing.length > 0) return { ok: false, enabled, missing };
  return { ok: true, config };
}
