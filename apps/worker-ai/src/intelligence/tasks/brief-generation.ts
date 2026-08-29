import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '@vyra/database';
import type { IntelligenceProvider } from '@vyra/providers';
import { loadActiveIdentitySections, loadContentRequestSection, loadProhibitedTopics } from '../context-sources';
import { runTask } from '../run-task';
import type { IntelligenceConfig } from '../config';
import type { TaskRunResult } from '../types';

/**
 * `TASK_BRIEF_GENERATION` — `intelligence-engine.md` §2 (P10.05 AC-1, AC-4).
 *
 * T03's precondition only checks a `briefing` row exists (`briefing already
 * persisted — T03 only checks it exists`, `t01-t07.ts`); this task is the
 * one that persists it, with full provenance (P10.02 AC-2).
 */
export async function runBriefGeneration(params: {
  tx: TenantTransaction;
  provider: IntelligenceProvider;
  requestId: string;
  contentItemId: string;
  config: IntelligenceConfig;
}): Promise<{ briefingId: string; result: TaskRunResult }> {
  const { tx } = params;
  const [{ section: requestSection, summary }, identity, prohibitedTopics] = await Promise.all([
    loadContentRequestSection(tx, params.requestId),
    loadActiveIdentitySections(tx),
    loadProhibitedTopics(tx),
  ]);

  // AC-4 — retrieval is tenant-scoped through P9.05, with its trace recorded.
  const queryText = [summary.objective, summary.subject, summary.guidance].filter(Boolean).join(' — ');
  const [embedding] = await params.provider.embed({ role: params.config.embeddingModel, inputs: [queryText] });

  const result = await runTask({
    task: 'TASK_BRIEF_GENERATION',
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
    retrieval: embedding ? { query: queryText, embedding, limit: params.config.retrievalLimit } : undefined,
    validationRules: {
      minChars: 40,
      maxChars: 8_000,
      requiredSections: [],
      prohibitedTopics,
      injectionMarkers: params.config.injectionMarkers,
    },
  });

  const briefingId = randomUUID();
  if (result.validation.passed) {
    await tx.client.query(
      `INSERT INTO briefing (id, tenant_id, request_id, body, prompt_version_id, context_snapshot_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [briefingId, tx.tenantId, params.requestId, result.text, result.promptVersionId, result.contextSnapshotId],
    );
  }

  return { briefingId, result };
}
