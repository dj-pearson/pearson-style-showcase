/**
 * May this issue start sending? (LEAP-007). Pure, for unit tests; handler.ts
 * reads the row and the audience, and the update it then makes repeats the
 * status and content checks in its WHERE clause.
 */

export interface IssueForSend {
  status: string;
  content_hash: string;
  tested_hash: string | null;
}

export interface StartRequest {
  /** content_hash of the version the admin was looking at. */
  contentHash: string;
  /** The number of people shown in the confirmation. */
  confirmedCount: number;
}

export type StartDecision =
  { ok: true } | { ok: false; status: number; error: string; count?: number };

export function decideStart(
  issue: IssueForSend | null,
  request: StartRequest,
  audience: number
): StartDecision {
  if (!issue) return { ok: false, status: 404, error: 'That issue no longer exists.' };
  if (issue.status !== 'draft' && issue.status !== 'stopped') {
    return { ok: false, status: 409, error: `This issue is already ${issue.status}.` };
  }
  if (issue.content_hash !== request.contentHash) {
    return {
      ok: false,
      status: 409,
      error: 'The issue changed since you opened this. Reload and check it again.',
    };
  }
  if (issue.tested_hash !== issue.content_hash) {
    return {
      ok: false,
      status: 409,
      error: 'Send yourself a test of this version first. Editing after a test needs a new test.',
    };
  }
  if (audience === 0) {
    return { ok: false, status: 409, error: 'There is nobody to send this to.', count: 0 };
  }
  if (audience !== request.confirmedCount) {
    return {
      ok: false,
      status: 409,
      error: `The list changed: this would now go to ${audience}, not ${request.confirmedCount}. Confirm again.`,
      count: audience,
    };
  }
  return { ok: true };
}

/** The number of people an issue goes to under the admin's choice. */
export function audienceSize(
  row: { double_opt_in: number; legacy: number },
  includeLegacy: boolean
): number {
  return Number(row.double_opt_in) + (includeLegacy ? Number(row.legacy) : 0);
}
