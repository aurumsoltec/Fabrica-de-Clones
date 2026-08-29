import type { TenantTransaction } from '@vyra/database';
import type { IntelligenceProvider } from '@vyra/providers';
import { loadActiveIdentitySections, loadContentRequestSection, loadProhibitedTopics } from '../context-sources';
import { runTask } from '../run-task';
import type { IntelligenceConfig } from '../config';
import type { TaskRunResult } from '../types';

/** `TASK_IDEA_GENERATION` — `intelligence-engine.md` §2 (P10.05 AC-1). */
export async function runIdeaGeneration(params: {
  tx: TenantTransaction;
  provider: IntelligenceProvider;
  requestId: string;
  contentItemId: string;
  config: IntelligenceConfig;
}): Promise<TaskRunResult> {
  const { tx } = params;
  const [{ section: requestSection, summary }, identity, prohibitedTopics] = await Promise.all([
    loadContentRequestSection(tx, params.requestId),
    loadActiveIdentitySections(tx),
    loadProhibitedTopics(tx),
  ]);

  return runTask({
    task: 'TASK_IDEA_GENERATION',
    tx,
    provider: params.provider,
    contentItemId: params.contentItemId,
    channel: summary.channel,
    objective: summary.objective,
    qualityProfile: params.config.defaultQualityProfile,
    environment: params.config.environment,
    sections: [requestSection, ...identity.sections],
    identityVersionRefs: identity.refs.map((r) => ({ element: r.element, versionId: r.versionId })),
    maxDataRegionChars: params.config.maxDataRegionChars,
    currency: params.config.currency,
    metricNamespace: params.config.metricNamespace,
    validationRules: {
      minChars: 20,
      maxChars: 4_000,
      requiredSections: [],
      prohibitedTopics,
      injectionMarkers: params.config.injectionMarkers,
    },
  });
}
