import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '@vyra/database';
import type { IntelligenceProvider } from '@vyra/providers';
import {
  loadActiveIdentitySections, loadBriefingSection, loadContentRequestSection, loadProhibitedTopics,
} from '../context-sources';
import { runTask } from '../run-task';
import type { IntelligenceConfig } from '../config';
import type { TaskRunResult } from '../types';

/** `TASK_SCRIPT_GENERATION` — `intelligence-engine.md` §2 (P10.05 AC-1, AC-4; T04's precondition). */
export async function runScriptGeneration(params: {
  tx: TenantTransaction;
  provider: IntelligenceProvider;
  requestId: string;
  contentItemId: string;
  briefingId: string;
  versionNumber: number;
  config: IntelligenceConfig;
}): Promise<{ scriptId: string; result: TaskRunResult }> {
  const { tx } = params;
  const [{ section: requestSection, summary }, briefingSection, identity, prohibitedTopics] = await Promise.all([
    loadContentRequestSection(tx, params.requestId),
    loadBriefingSection(tx, params.briefingId),
    loadActiveIdentitySections(tx),
    loadProhibitedTopics(tx),
  ]);

  const queryText = [summary.objective, summary.subject].filter(Boolean).join(' — ');
  const [embedding] = await params.provider.embed({ role: params.config.embeddingModel, inputs: [queryText] });

  const result = await runTask({
    task: 'TASK_SCRIPT_GENERATION',
    tx,
    provider: params.provider,
    contentItemId: params.contentItemId,
    channel: summary.channel,
    objective: summary.objective,
    qualityProfile: params.config.defaultQualityProfile,
    environment: params.config.environment,
    sections: [requestSection, briefingSection, ...identity.sections],
    identityVersionRefs: identity.refs.map((r) => ({ element: r.element, versionId: r.versionId })),
    maxDataRegionChars: params.config.maxDataRegionChars,
    currency: params.config.currency,
    metricNamespace: params.config.metricNamespace,
    retrieval: embedding ? { query: queryText, embedding, limit: params.config.retrievalLimit } : undefined,
    validationRules: {
      minChars: 20,
      maxChars: 12_000,
      requiredSections: [],
      prohibitedTopics,
      injectionMarkers: params.config.injectionMarkers,
    },
  });

  const scriptId = randomUUID();
  if (result.validation.passed) {
    const wordCount = result.text.trim().split(/\s+/).filter(Boolean).length;
    const estimatedDurationSeconds = Math.round((wordCount / params.config.scriptWordsPerMinute) * 60);
    await tx.client.query(
      `INSERT INTO script
         (id, tenant_id, content_item_id, version_number, body, word_count, estimated_duration_seconds, context_snapshot_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        scriptId, tx.tenantId, params.contentItemId, params.versionNumber,
        result.text, wordCount, estimatedDurationSeconds, result.contextSnapshotId,
      ],
    );
  }

  return { scriptId, result };
}
