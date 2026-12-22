import { initRateLimiter } from '../_shared/rate-limiter.ts';
import { liveLeadDeps } from '../_shared/lead-deps.ts';
import { createRoiReportHandler } from './handler.ts';

initRateLimiter();

export default createRoiReportHandler(liveLeadDeps);
