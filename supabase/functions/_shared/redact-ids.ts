/**
 * Takes record ids out of a path or URL before it goes into any visit count.
 *
 * A scorecard result's address contains its id, and the same id sits next to a
 * name or email in audit_requests and crm_audit_report_requests. A counted
 * page that kept it could be looked up and tied to that person. So
 * /tools/crm-automation-scorecard/r/<id> is counted as .../r/id, and
 * ?scorecard=<id> as ?scorecard=id, for every visitor.
 *
 * The site imports this too: the first-party events, Google Analytics,
 * page_visits and lead attribution all go through it. The one place an id is
 * kept on purpose is audit_requests.scorecard_result_id, which the visitor
 * sends by asking for an audit from their result.
 */
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export const containsId = (value: string): boolean => ID.test(value);

export const redactIds = (value: string): string => value.replace(new RegExp(ID, 'gi'), 'id');
