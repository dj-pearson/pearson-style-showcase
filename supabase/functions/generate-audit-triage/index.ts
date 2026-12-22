import {
  callAIWithConfig,
  createSupabaseClient,
  getAIConfigs,
  parseJSONResponse,
} from '../_shared/ai-helper.ts';
import { liveLeadDeps } from '../_shared/lead-deps.ts';
import { postalAddress } from '../_shared/newsletter-config.ts';
import { requireAdmin } from '../_shared/require-admin.ts';
import { createTriageHandler } from './handler.ts';

export default createTriageHandler(() => {
  const { db, sendEmail } = liveLeadDeps();
  return {
    db,
    sendEmail,
    authorize: (req, cors) => requireAdmin(req, cors),
    async askModel({ system, user }) {
      const configs = await getAIConfigs(createSupabaseClient(), 'normal', 'audit_triage');
      const { response, usedConfig } = await callAIWithConfig(configs, system, user, {
        temperature: 0.3,
        maxTokens: 4000,
        jsonMode: true,
        totalBudgetMs: 120_000,
        redirectDeprecatedToClaude: true,
      });
      return {
        json: parseJSONResponse(response),
        provider: usedConfig.provider,
        model: usedConfig.model_name,
      };
    },
    postalAddress: postalAddress(),
    now: () => new Date(),
  };
});
