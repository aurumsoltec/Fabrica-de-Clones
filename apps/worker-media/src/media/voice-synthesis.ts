import type { TenantTransaction } from '@vyra/database';
import type { VoiceProvider } from '@vyra/providers';
import { isProviderError } from '@vyra/providers';
import type { AssetStream, ProviderRef } from '@vyra/contracts';

/**
 * ElevenLabs synthesis adapter usage — `provider-architecture.md` §4
 * (P11.01).
 *
 * AC-1 — calls only the P4.01 `VoiceProvider` port; no vendor type crosses
 * into this module (FF-03).
 * AC-2 — `providerRef`/`kind` come from the tenant's own `voice_clone` row,
 * so both IVC and PVC clones are usable identically — nothing here branches
 * on `kind`.
 * AC-3, FF-12 — refused before any provider call when the clone is not
 * `ready`. `voice_clone`'s own CHECK constraint (migration 0009) already
 * ties a PROFESSIONAL clone's ready status to its verified state (see
 * `voice_clone_professional_ready_requires_verification`), so this one read
 * is the whole guard — the same invariant
 * `VoiceCloneService.assertReadyForGeneration` (apps/api) enforces, mirrored
 * here because `apps/worker-media` cannot import apps/api's internals
 * (architecture.md §2.2).
 * AC-4 — a provider failure surfaces as `ProviderError` (P4.02 taxonomy)
 * unmapped further; the caller (the reconciler / retry policy) branches on
 * `.errorClass`/`.retryable`/`.terminalWithoutGeneration`.
 */

export class VoiceCloneNotReadyError extends Error {
  constructor(public readonly reason: string) {
    super(`voice clone is not ready for generation: ${reason}`);
    this.name = 'VoiceCloneNotReadyError';
  }
}

interface VoiceCloneRow {
  id: string;
  provider_ref: ProviderRef | null;
  status: string;
}

/** AC-3 — the one guard, read directly (mirrors `VoiceCloneService.assertReadyForGeneration`). */
export async function findReadyVoiceClone(
  tx: TenantTransaction,
): Promise<{ id: string; providerRef: ProviderRef }> {
  const result = await tx.client.query<VoiceCloneRow>(
    `SELECT id, provider_ref, status FROM voice_clone
      WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [tx.tenantId],
  );
  const clone = result.rows[0];
  if (!clone) throw new VoiceCloneNotReadyError('no_voice_clone');
  if (clone.status !== 'ready') throw new VoiceCloneNotReadyError(`voice_clone_not_ready:${clone.status}`);
  if (!clone.provider_ref) throw new VoiceCloneNotReadyError('voice_clone_missing_provider_ref');
  return { id: clone.id, providerRef: clone.provider_ref };
}

export interface SynthesizeVoiceInput {
  provider: VoiceProvider;
  script: string;
  /** T08's own idempotency key (`sha256(scriptVersionId+voiceCloneId+params)`) — reused, not recomputed (P11.04's discipline applied here too). */
  idempotencyKey: string;
}

/** AC-1, AC-2 — synthesis through the port, using whichever clone (IVC or PVC) is ready. */
export async function synthesizeVoice(
  tx: TenantTransaction,
  input: SynthesizeVoiceInput,
): Promise<{ audio: AssetStream; voiceRef: ProviderRef }> {
  const clone = await findReadyVoiceClone(tx);
  try {
    const audio = await input.provider.synthesize({
      voice: clone.providerRef,
      text: input.script,
      idempotencyKey: input.idempotencyKey,
    });
    return { audio, voiceRef: clone.providerRef };
  } catch (error) {
    if (isProviderError(error)) throw error; // AC-4 — the P4.02 taxonomy is the caller's contract, not remapped here.
    throw error;
  }
}
