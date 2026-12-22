import { initRateLimiter } from '../_shared/rate-limiter.ts';
import { livePublicAiDeps } from '../_shared/public-ai-deps.ts';
import { createAskDanHandler } from './handler.ts';

initRateLimiter();

export default createAskDanHandler(livePublicAiDeps('site_answers'));
