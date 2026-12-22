import { callAIWithConfig, createSupabaseClient, getAIConfigs } from './ai-helper.ts';
import type { PublicAiDeps } from './public-ai.ts';

/** A visitor is waiting, so give up long before the shared two-minute default. */
const CALL_TIMEOUT_MS = 30_000;
const TOTAL_BUDGET_MS = 45_000;
/** One claimed call may try this many models, so an outage can't multiply it. */
const MAX_MODELS = 2;

/**
 * The live database client and model call, built per request. The model is
 * whichever ai_model_configs row serves `useCase`.
 */
export const livePublicAiDeps = (useCase: string) => (): PublicAiDeps => {
  const db = createSupabaseClient();
  return {
    // supabase-js types rpc() by the generated schema, which isn't loaded here.
    db: db as unknown as PublicAiDeps['db'],
    async generate(system, prompt) {
      // Google may use what is sent to its free tier to improve its products,
      // and this text belongs to a visitor.
      const configs = (await getAIConfigs(db, 'lightweight', useCase))
        .filter(({ provider }) => provider !== 'gemini-free')
        .slice(0, MAX_MODELS);
      if (configs.length === 0) throw new Error(`No usable model is configured for ${useCase}`);
      const { response } = await callAIWithConfig(configs, system, prompt, {
        temperature: 0,
        maxTokens: 2000,
        jsonMode: true,
        timeoutMs: CALL_TIMEOUT_MS,
        totalBudgetMs: TOTAL_BUDGET_MS,
      });
      return response;
    },
  };
};
