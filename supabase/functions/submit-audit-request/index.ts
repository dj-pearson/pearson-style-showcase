import { initRateLimiter } from '../_shared/rate-limiter.ts';
import { liveLeadDeps } from '../_shared/lead-deps.ts';
import { createAuditRequestHandler } from './handler.ts';

initRateLimiter();

export default createAuditRequestHandler(liveLeadDeps);
