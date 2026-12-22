/**
 * The booking link from Profile settings, or null when it is empty or is not
 * a plain https URL. It is opened as a link in a new tab, so no scheduler
 * script runs on this site and the CSP stays as it is.
 */
export function schedulerUrl(value: string | null | undefined): string | null {
  try {
    const url = new URL(value?.trim() ?? '');
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
