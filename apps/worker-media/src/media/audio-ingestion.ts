import type { TenantTransaction } from '@vyra/database';
import type { StorageProvider } from '@vyra/providers';
import type { AssetStream, ProviderRef } from '@vyra/contracts';
import { teeForChecksum } from './checksum-stream';

/**
 * Audio ingestion to S3 — ADR-0016, NFR-11 (P11.02).
 *
 * AC-1, FF-21 — `teeForChecksum` pipes `audio.body` straight into
 * `StorageProvider.putStream`; no intermediate local file exists at any
 * point (the mock/live adapter itself receives only the tee'd stream).
 * AC-2 — `StorageProvider.putStream`'s only contract is a private object
 * (ADR-0016: "all media in private S3... Block Public Access"); nothing here
 * configures or requests public access.
 * AC-3 — the checksum is computed as a byproduct of the same pipe and
 * returned, so a caller can log/verify it before handoff. `generation_attempt`
 * (`database-schema.md` §3.4) carries no checksum column of its own — audio
 * is intermediate, never a `MediaAsset` (only the produced video is); the
 * checksum's durable home is the caller's own record of this ingestion, the
 * same position `AC-4`'s "T09 consults this result" already implies.
 * AC-4 — returns `{ providerRef, checksum, bytes }` for the caller (T09's
 * precondition consumer) rather than assuming success silently.
 */

export interface IngestAudioInput {
  storage: StorageProvider;
  audio: AssetStream;
  kind: string;
}

export interface IngestAudioResult {
  providerRef: ProviderRef;
  checksum: string;
  bytes: number;
}

export async function ingestAudioToS3(input: IngestAudioInput): Promise<IngestAudioResult> {
  const { stream, result } = await teeForChecksum(input.audio);
  const providerRef = await input.storage.putStream(input.kind, stream);
  const { checksum, bytes } = await result;
  return { providerRef, checksum, bytes };
}

/**
 * AC-4 — marks the voice `generation_attempt` completed with its S3
 * reference, mirroring `PgGenerationRepository.markGenerationAttemptCompleted`.
 * `provider_asset_ref` is `text` (migration 0020), not `jsonb` — the same
 * opaque-string convention `T11Input.providerAssetRef` already uses.
 */
export async function markVoiceAttemptIngested(
  tx: TenantTransaction,
  input: { attemptId: string; providerRef: ProviderRef },
): Promise<void> {
  await tx.client.query(
    `UPDATE generation_attempt
        SET status = 'completed', completed_at = now(), provider_asset_ref = $3
      WHERE tenant_id = $1 AND id = $2 AND kind = 'voice'`,
    [tx.tenantId, input.attemptId, input.providerRef.externalId],
  );
}
