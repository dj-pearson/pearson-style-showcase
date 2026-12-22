/**
 * How long a scorecard or calculator report request (an email address) is kept. The
 * maintenance runner deletes by it and the privacy policy prints it. The
 * limits on report email look back one day, so this must stay well above that.
 */
export const REPORT_REQUEST_RETENTION_DAYS = 90;

/** How long a question put to Ask Dan is kept. Printed under its form as well. */
export const ASK_DAN_RETENTION_DAYS = 180;

/**
 * How long a scorecard result is kept. Its share link stops working when it is
 * deleted. It holds no name or address; those go after
 * REPORT_REQUEST_RETENTION_DAYS.
 */
export const SCORECARD_RESULT_RETENTION_MONTHS = 12;
