import type { IntelligenceProvider } from '@vyra/providers';
import { isProviderError } from '@vyra/providers';
import type { ModelRequest, ModelResponse } from '@vyra/contracts';
import type { TenantTransaction } from '@vyra/database';

/**
 * The model router — `intelligence-engine.md` §3, ADR-0015 (P10.03).
 *
 * AC-1 — resolution reads `model_policy`, filtered by `task`, `qualityProfile`
 * and `environment` (FR-IN02). `tenantId` is accepted for forward
 * compatibility only: `database-schema.md` §2 fixes `model_policy` as
 * platform-owned with no `tenant_id` column, so it does not change resolution
 * in MVP (OQ-03, ASM-P10-01) — choosing a vendor per tenant is explicitly
 * "Out of scope" for this story.
 * AC-2 — every identifier here is an opaque `modelRef` string ('default' |
 * 'secondary' | 'escalation'); FF-09 bans a vendor id anywhere outside
 * `packages/config`.
 * AC-4 — `costCeilingMicros` is carried through so a caller (P10.07) can
 * refuse an expensive tier rather than silently pay for it.
 */

export interface ModelPolicyRow {
  id: string;
  task: string;
  qualityProfile: string;
  environment: string;
  primaryModelRef: string;
  fallbackModelRefs: string[];
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  costCeilingMicros: number | null;
}

interface ModelPolicyDbRow {
  id: string;
  task: string;
  quality_profile: string;
  environment: string;
  primary_model_ref: string;
  fallback_model_refs: string[];
  max_tokens: number;
  temperature: number;
  timeout_ms: number;
  cost_ceiling_micros: string | null;
}

export class ModelPolicyNotFoundError extends Error {
  constructor(task: string, qualityProfile: string, environment: string) {
    super(`no model_policy row for task="${task}" qualityProfile="${qualityProfile}" environment="${environment}"`);
    this.name = 'ModelPolicyNotFoundError';
  }
}

/** AC-1 — resolves per task, quality profile and environment. `tenantId` is accepted, unused in MVP (see module doc). */
export async function resolveModelPolicy(
  tx: TenantTransaction,
  params: { task: string; qualityProfile: string; environment: string; tenantId?: string },
): Promise<ModelPolicyRow> {
  const result = await tx.client.query<ModelPolicyDbRow>(
    `SELECT id, task, quality_profile, environment, primary_model_ref, fallback_model_refs,
            max_tokens, temperature, timeout_ms, cost_ceiling_micros
       FROM model_policy
      WHERE task = $1 AND quality_profile = $2 AND environment = $3`,
    [params.task, params.qualityProfile, params.environment],
  );
  const row = result.rows[0];
  if (!row) throw new ModelPolicyNotFoundError(params.task, params.qualityProfile, params.environment);

  return {
    id: row.id,
    task: row.task,
    qualityProfile: row.quality_profile,
    environment: row.environment,
    primaryModelRef: row.primary_model_ref,
    fallbackModelRefs: row.fallback_model_refs,
    maxTokens: row.max_tokens,
    temperature: row.temperature,
    timeoutMs: row.timeout_ms,
    costCeilingMicros: row.cost_ceiling_micros === null ? null : Number(row.cost_ceiling_micros),
  };
}

export interface RouteAndCompleteResult {
  response: ModelResponse;
  /** AC-3 — the specific tier that actually answered, which may be a fallback. */
  resolvedModelRef: string;
  usedFallback: boolean;
}

/**
 * AC-3 — tries `primaryModelRef`, then each `fallbackModelRefs` entry in
 * declared order, on any `ProviderError`. The resolved tier is always
 * returned so the caller can record it (`context_snapshot.resolved_model_ref`)
 * — a fallback is never silent.
 */
export async function routeAndComplete(params: {
  policy: ModelPolicyRow;
  provider: IntelligenceProvider;
  request: Omit<ModelRequest, 'role' | 'maxOutputTokens' | 'temperature'>;
}): Promise<RouteAndCompleteResult> {
  const tiers = [params.policy.primaryModelRef, ...params.policy.fallbackModelRefs];
  let lastError: unknown;

  for (let i = 0; i < tiers.length; i += 1) {
    const modelRef = tiers[i]!;
    try {
      const response = await params.provider.complete({
        ...params.request,
        role: modelRef,
        maxOutputTokens: params.policy.maxTokens,
        temperature: params.policy.temperature,
      });
      return { response, resolvedModelRef: modelRef, usedFallback: i > 0 };
    } catch (error) {
      if (!isProviderError(error)) throw error;
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`model router: every tier exhausted for task "${params.policy.task}"`);
}
