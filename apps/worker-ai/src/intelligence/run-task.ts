import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '@vyra/database';
import type { IntelligenceProvider } from '@vyra/providers';
import type { TaskName } from '@vyra/contracts';
import { emitMetric } from '@vyra/observability';
import { assembleContext } from './context-builder';
import { findActivePromptVersion } from './prompt-versioning';
import { resolveModelPolicy, routeAndComplete } from './model-router';
import { validateOutput, type ValidationRules } from './output-validator';
import { recordLlmCost } from './cost-recording';
import { retrieveChunks, recordRetrievalTrace } from '@vyra/database';
import type { DataRegionSection } from './types';
import type { TaskRunResult } from './types';

/**
 * The task runner — the one path every P10.05 task uses to go from
 * "sections gathered" to a persisted, validated, cost-recorded generation.
 *
 * Centralising this (rather than repeating it per task) is what makes P10.02
 * AC-2 ("every generation records the template version, the resolved model
 * choice and the retrieval trace identifier") and P10.09 AC-3/AC-4
 * ("containment is asserted for every task ... a new task added without
 * going through the builder fails the check") hold structurally: a task
 * module supplies *sections*, never `instructions`/`input` directly, so it
 * cannot construct a `ModelRequest` outside `assembleContext` even by
 * mistake (FF-27's static check names this file as sanctioned alongside
 * `context-builder.ts`).
 */

export interface RunTaskParams {
  task: TaskName;
  tx: TenantTransaction;
  provider: IntelligenceProvider;
  contentItemId: string;
  channel: string;
  objective: string;
  qualityProfile: string;
  environment: string;
  sections: readonly DataRegionSection[];
  identityVersionRefs: ReadonlyArray<{ element: string; versionId: string }>;
  maxDataRegionChars: number;
  validationRules: ValidationRules;
  currency: string;
  /** Set only for a task that retrieved knowledge for this generation (P9.05, P10.05 AC-4). */
  retrieval?: { query: string; embedding: number[]; limit: number };
  /** P16.01 AC-2 — the deferred `routing.decision.count` signal (P10.03 AC-5). */
  metricNamespace: string;
}

export async function runTask(params: RunTaskParams): Promise<TaskRunResult> {
  const { tx } = params;

  const promptVersion = await findActivePromptVersion(tx, params.task);
  const policy = await resolveModelPolicy(tx, {
    task: params.task,
    qualityProfile: params.qualityProfile,
    environment: params.environment,
  });

  let retrievalTraceId: string | null = null;
  const sections = [...params.sections];
  if (params.retrieval) {
    const chunks = await retrieveChunks(tx, {
      embedding: params.retrieval.embedding,
      limit: params.retrieval.limit,
    });
    const trace = await recordRetrievalTrace(tx, {
      query: params.retrieval.query,
      chunkIds: chunks.map((c) => c.chunkId),
      scores: chunks.map((c) => c.score),
      contentItemId: params.contentItemId,
    });
    retrievalTraceId = trace.id;
    sections.push({
      label: 'knowledge_retrieval',
      text: JSON.stringify(chunks.map((c) => ({ chunkId: c.chunkId, sourceId: c.sourceId, text: c.text }))),
    });
  }

  const assembled = assembleContext({
    templateBody: promptVersion.body,
    sections,
    maxDataRegionChars: params.maxDataRegionChars,
  });

  const { response, resolvedModelRef } = await routeAndComplete({
    policy,
    provider: params.provider,
    request: { input: assembled.input, instructions: assembled.instructions },
  });
  // observability.md §3's deferred routing signal (P10.03 AC-5) — dimensioned
  // by the configured policy id, never the raw resolved model ref (FF-09).
  emitMetric('routing.decision.count', 1, { tenantId: tx.tenantId, modelPolicyId: policy.id }, { namespace: params.metricNamespace });

  const contextSnapshotId = randomUUID();
  await tx.client.query(
    `INSERT INTO context_snapshot
       (id, tenant_id, content_item_id, identity_version_refs, retrieval_trace_id,
        prompt_version_id, model_policy_id, channel, objective, resolved_model_ref, truncated)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11)`,
    [
      contextSnapshotId, tx.tenantId, params.contentItemId,
      JSON.stringify(params.identityVersionRefs), retrievalTraceId,
      promptVersion.id, policy.id, params.channel, params.objective, resolvedModelRef, assembled.truncated,
    ],
  );

  await recordLlmCost(tx, {
    contextSnapshotId,
    resolvedModelRef,
    response,
    currency: params.currency,
  });

  const validation = validateOutput(response.text, params.validationRules);

  return {
    task: params.task,
    text: response.text,
    contextSnapshotId,
    promptVersionId: promptVersion.id,
    modelPolicyId: policy.id,
    resolvedModelRef,
    retrievalTraceId,
    inputTokens: response.inputTokens ?? null,
    outputTokens: response.outputTokens ?? null,
    validation,
  };
}
