import type { TenantTransaction } from '@vyra/database';
import type { IntelligenceProvider } from '@vyra/providers';
import { loadBriefingSection, loadProhibitedTopics, loadScriptSection } from '../context-sources';
import { runTask } from '../run-task';
import type { IntelligenceConfig } from '../config';
import type { TaskRunResult } from '../types';

/**
 * `TASK_SCRIPT_REVIEW` — `intelligence-engine.md` §2 (P10.05 AC-1).
 *
 * Produces AI-assisted critique for a strategist's own judgement; it does not
 * decide T05/T06 (those stay human, or `TASK_BRAND_COMPLIANCE`-gated system
 * approval — P10.06). No dedicated table: the feedback text is the result
 * itself, the same position a caller of any pure task result is in before
 * choosing what to do with it.
 */
export async function runScriptReview(params: {
  tx: TenantTransaction;
  provider: IntelligenceProvider;
  contentItemId: string;
  briefingId: string;
  scriptId: string;
  channel: string;
  objective: string;
  config: IntelligenceConfig;
}): Promise<TaskRunResult> {
  const { tx } = params;
  const [briefingSection, scriptSection, prohibitedTopics] = await Promise.all([
    loadBriefingSection(tx, params.briefingId),
    loadScriptSection(tx, params.scriptId),
    loadProhibitedTopics(tx),
  ]);

  return runTask({
    task: 'TASK_SCRIPT_REVIEW',
    tx,
    provider: params.provider,
    contentItemId: params.contentItemId,
    channel: params.channel,
    objective: params.objective,
    qualityProfile: params.config.defaultQualityProfile,
    environment: params.config.environment,
    sections: [briefingSection, scriptSection],
    identityVersionRefs: [],
    maxDataRegionChars: params.config.maxDataRegionChars,
    currency: params.config.currency,
    metricNamespace: params.config.metricNamespace,
    validationRules: {
      minChars: 20,
      maxChars: 6_000,
      requiredSections: [],
      prohibitedTopics,
      injectionMarkers: params.config.injectionMarkers,
    },
  });
}
