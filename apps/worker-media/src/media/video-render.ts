import type { TenantTransaction } from '@vyra/database';
import type { VideoProvider } from '@vyra/providers';
import type { ProviderJobRef, ProviderRef, RenderRequest } from '@vyra/contracts';
import { assertEngineCapability } from './capability';

/**
 * HeyGen upload-asset handoff + idempotent render submission —
 * `provider-architecture.md` §3.1, §6, ADR-0013 (P11.03, P11.04).
 *
 * AC-1 (P11.03) — `RenderRequest.audio` is already a vendor-neutral
 * `ProviderRef` (`packages/contracts`); "uploading through the video port"
 * is exactly passing the S3-ingested audio's own `ProviderRef` (P11.02) as
 * this field — the concrete `audio_url` vs `audio_asset_id` choice ADR-0013
 * fixes is the live adapter's own internal translation, out of scope while
 * only `Mock*` adapters exist (NG1).
 * AC-2 (P11.03) — exactly one audio input reaches the port (`audio` is a
 * single field, never a union of two) — the ambiguity ADR-0013 warns against
 * is structurally unrepresentable here.
 * AC-3 (P11.03) — `assertEngineCapability` runs before `submit` is ever
 * called (ASM-HG01).
 * AC-1, AC-5 (P11.04) — the idempotency key is `sha256(attemptId)`,
 * unchanged from T10's own declaration (`t08-t12.ts`); this function accepts
 * it rather than recomputing it, so the domain owns the one true key
 * (mirrors `SynthesisRequest`'s own "port takes it" convention).
 * AC-2 (P11.04) — "poll instead of resubmit" is the *caller's*
 * responsibility (`@vyra/database`'s `render-reconciliation.ts`): this function is only ever
 * invoked once per attempt, from T10's own effect, which the engine's
 * `withIdempotencyKey` wrapper (P7.05) already makes replay-safe (a second
 * `trigger('T10', ...)` with the same input never re-runs this effect).
 */

export interface BuildRenderRequestInput {
  avatar: ProviderRef;
  audio: ProviderRef;
  script: string;
  idempotencyKey: string;
  maxDurationSeconds?: number;
  aspectRatio?: '16:9' | '9:16' | '1:1';
}

export function buildRenderRequest(input: BuildRenderRequestInput): RenderRequest {
  return {
    avatar: input.avatar,
    audio: input.audio,
    script: input.script,
    idempotencyKey: input.idempotencyKey,
    ...(input.maxDurationSeconds !== undefined ? { maxDurationSeconds: input.maxDurationSeconds } : {}),
    ...(input.aspectRatio !== undefined ? { aspectRatio: input.aspectRatio } : {}),
  };
}

export interface SubmitRenderInput {
  provider: VideoProvider;
  engine: string;
  request: RenderRequest;
}

/** AC-3 (P11.03) — capability-gated; AC-1 (P11.04) — one submission per call, the engine owns replay safety. */
export async function submitRenderIfCapable(
  tx: TenantTransaction,
  input: SubmitRenderInput,
): Promise<ProviderJobRef> {
  await assertEngineCapability(tx, input.engine);
  return input.provider.submit(input.request);
}

/**
 * AC-2 (P11.04) — "Once a providerJobId is stored, any retry polls that job
 * rather than submitting again." The orchestration layer's own check, ahead
 * of `submitRenderIfCapable`: a non-null result means poll, never resubmit.
 */
export async function alreadySubmittedJobId(tx: TenantTransaction, videoAttemptId: string): Promise<string | null> {
  const result = await tx.client.query<{ provider_job_id: string | null }>(
    `SELECT provider_job_id FROM generation_attempt WHERE tenant_id = $1 AND id = $2 AND kind = 'video'`,
    [tx.tenantId, videoAttemptId],
  );
  return result.rows[0]?.provider_job_id ?? null;
}
