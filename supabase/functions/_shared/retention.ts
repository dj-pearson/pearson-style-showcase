/**
 * How long a scorecard or calculator report request (an email address) is kept. The
 * maintenance runner deletes by it and the privacy policy prints it. The
 * limits on report email look back one day, so this must stay well above that.
 */
export const REPORT_REQUEST_RETENTION_DAYS = 90;
