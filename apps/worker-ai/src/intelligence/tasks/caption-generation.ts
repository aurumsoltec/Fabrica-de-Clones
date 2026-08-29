import type { TenantTransaction } from '@vyra/database';
import type { IntelligenceProvider } from '@vyra/providers';
import { loadProhibitedTopics, loadScriptSection } from '../context-sources';
import { runTask } from '../run-task';
import type { IntelligenceConfig } from '../config';
import type { TaskRunResult } from '../types';

/** `TASK_CAPTION_GENERATION` — `intelligence-engine.md` §2 (P10.05 AC-1). */
export async function runCaptionGeneration(params: {
  tx: TenantTransaction;
  provider: IntelligenceProvider;
  contentItemId: string;
  scriptId: string;
  channel: string;
  objective: string;
  config: IntelligenceConfig;
}): Promise<TaskRunResult> {
  const { tx } = params;
  const [scriptSection, prohibitedTopics] = await Promise.all([
    loadScriptSection(tx, params.scriptId),
    loadProhibitedTopics(tx),
  ]);

  return runTask({
    task: 'TASK_CAPTION_GENERATION',
    tx,
    provider: params.provider,
    contentItemId: params.contentItemId,
    channel: params.channel,
    objective: params.objective,
    qualityProfile: params.config.defaultQualityProfile,
    environment: params.config.environment,
    sections: [scriptSection],
    identityVersionRefs: [],
    maxDataRegionChars: params.config.maxDataRegionChars,
    currency: params.config.currency,
    metricNamespace: params.config.metricNamespace,
    validationRules: {
      minChars: 5,
      maxChars: 2_200, // Instagram-order-of-magnitude caption ceiling; still a config-eligible bound, not vendor-specific behaviour.
      requiredSections: [],
      prohibitedTopics,
      injectionMarkers: params.config.injectionMarkers,
    },
  });
}
