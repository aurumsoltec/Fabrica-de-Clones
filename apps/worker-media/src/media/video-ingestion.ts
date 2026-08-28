import type { TenantTransaction } from '@vyra/database';
import type { StorageProvider, VideoProvider } from '@vyra/providers';
import type { ProviderJobRef } from '@vyra/contracts';
import { teeForChecksum } from './checksum-stream';

/**
 * Video ingestion into VYRA-owned S3 — ADR-0034, T11a (P11.06 AC-1).
 *
 * "The copy from the provider asset into VYRA-owned S3 is verified by
 * checksum before T11a creates the MediaAsset." Same streaming-tee shape as
 * `audio-ingestion.ts` (FF-21): `VideoProvider.fetchAsset`'s stream is piped
 * straight into `StorageProvider.putStream`, the checksum a byproduct.
 *
 * This function's result is exactly T11a's `T11aInput` shape
 * (`s3Key, bytes, checksum, durationSeconds`) — the caller passes it to
 * `WorkflowEngine.trigger('T11a', ...)` (apps/api), matching the seam T02-T04
 * already established in P10: the worker produces verified data, the engine
 * transition consumes it.
 */

export interface IngestVideoInput {
  storage: StorageProvider;
  videoProvider: VideoProvider;
  jobRef: ProviderJobRef;
  kind: string;
  durationSeconds: number | null;
}

export interface IngestVideoResult {
  s3Key: string;
  bytes: number;
  checksum: string;
  durationSeconds: number | null;
}

export async function ingestVideoToS3(input: IngestVideoInput): Promise<IngestVideoResult> {
  const asset = await input.videoProvider.fetchAsset(input.jobRef);
  const { stream, result } = await teeForChecksum(asset);
  const providerRef = await input.storage.putStream(input.kind, stream);
  const { checksum, bytes } = await result;
  return { s3Key: providerRef.externalId, bytes, checksum, durationSeconds: input.durationSeconds };
}

/** Records the ingestion outcome for use by the reconciler / T11a caller (`asset_ingestion`'s own shape, mirrored from `PgGenerationRepository`). */
export async function recordIngestionAttempt(
  tx: TenantTransaction,
  input: { attemptId: string; providerAssetRef: string },
): Promise<{ id: string; attempts: number }> {
  const existing = await tx.client.query<{ id: string; attempts: number }>(
    'SELECT id, attempts FROM asset_ingestion WHERE tenant_id = $1 AND attempt_id = $2',
    [tx.tenantId, input.attemptId],
  );
  if (existing.rows[0]) return existing.rows[0];

  const inserted = await tx.client.query<{ id: string; attempts: number }>(
    `INSERT INTO asset_ingestion (id, tenant_id, attempt_id, provider_asset_ref)
     VALUES (gen_random_uuid(), $1, $2, $3)
     RETURNING id, attempts`,
    [tx.tenantId, input.attemptId, input.providerAssetRef],
  );
  return inserted.rows[0]!;
}
