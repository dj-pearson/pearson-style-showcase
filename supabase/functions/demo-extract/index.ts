import { initRateLimiter } from '../_shared/rate-limiter.ts';
import { livePublicAiDeps } from '../_shared/public-ai-deps.ts';
import { createDemoExtractHandler } from './handler.ts';

initRateLimiter();

export default createDemoExtractHandler(livePublicAiDeps('call_extraction'));
