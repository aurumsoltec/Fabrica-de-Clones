import { createHash } from 'node:crypto';
import type { IntelligenceProvider } from '@vyra/providers';
import type { KnowledgeFailureReason } from '@vyra/contracts';
import { emitMetric } from '@vyra/observability';
import {
  countActiveSources,
  findActiveSourceByHash,
  findSourceById,
  insertChunks,
  reassignChunks,
  recordContentHash,
  supersedeSource,
  sumActiveDeclaredBytes,
  updateSourceStatus,
  writeDomainEvent,
  type KnowledgeSourceRecord,
  type TenantTransaction,
} from '@vyra/database';
import type { KnowledgeConfig } from './config';
import { embedChunks, EmbeddingFailedError } from './embedding';
import type { ObjectReader } from './object-reader';
import { chunkText, HtmlParseError, OoxmlParseError, parseByKind, PdfParseError, TextParseError } from './parsing';
import { guardedFetch, EgressDeniedError } from './security/egress-guard';
import { readBounded, UploadValidationError, validateUpload } from './security/upload-validation';

/**
 * The ingestion pipeline (P9.02, P9.03, P9.04, P9.09) — one job execution
 * covers parse → chunk → dedup → embed → persist for a single source,
 * inside the single `TenantContext` transaction the worker harness (P7.04)
 * already opened for this job.
 *
 * Every domain failure below (a bad upload, a hostile link, a text-layer-free
 * PDF, a tenant over its limit) is *caught* and turned into a committed
 * `status = 'failed'` row plus a `KnowledgeSourceFailed` event — the
 * transaction commits normally (FR-KN04: "a failed source never blocks the
 * tenant's other sources or content pipeline"). Only an unexpected error (a
 * bug, a lost connection, a *retryable* provider failure per P9.04 AC-3)
 * propagates, so the transaction rolls back and the P7.03 queue-retry policy
 * governs redelivery — a source left in that case sits at whatever status
 * was last actually committed, never half-ingested and reachable (P9.09 AC-5).
 */

export interface RunIngestionPipelineOptions {
  config: KnowledgeConfig;
  intelligenceProvider: IntelligenceProvider;
  /** `origin = 'upload'` byte source. Never used for `origin = 'link'` (P9.06's egress guard handles that). */
  objectReader: ObjectReader;
  correlationId: string;
  causationId?: string | null;
  /** P16.01 AC-1 — the `knowledge` metric domain (observability.md §3). */
  metricNamespace: string;
}

async function fail(
  tx: TenantTransaction,
  source: KnowledgeSourceRecord,
  reason: KnowledgeFailureReason,
  options: RunIngestionPipelineOptions,
): Promise<void> {
  await updateSourceStatus(tx, { id: source.id, status: 'failed', failureReason: reason });
  await writeDomainEvent(tx, {
    type: 'KnowledgeSourceFailed',
    payload: { sourceId: source.id, reason },
    correlationId: options.correlationId,
    causationId: options.causationId ?? null,
    schemaVersion: 1,
  });
  // observability.md §3 "failures by stage" — `reason` is the real stage this
  // failure occurred at (limit/parse/upload/egress/embedding), never invented.
  emitMetric(
    'knowledge.ingestion.failed.count',
    1,
    { tenantId: tx.tenantId, stage: reason },
    { namespace: options.metricNamespace },
  );
}

async function succeed(
  tx: TenantTransaction,
  source: KnowledgeSourceRecord,
  options: RunIngestionPipelineOptions,
): Promise<void> {
  await updateSourceStatus(tx, { id: source.id, status: 'ready' });
  await writeDomainEvent(tx, {
    type: 'KnowledgeSourceIngested',
    payload: { sourceId: source.id },
    correlationId: options.correlationId,
    causationId: options.causationId ?? null,
    schemaVersion: 1,
  });
  emitMetric('knowledge.ingestion.throughput.count', 1, { tenantId: tx.tenantId }, { namespace: options.metricNamespace });
}

/** P9.09 AC-4 — enforced from configuration, before any byte is fetched. */
async function checkTenantLimits(
  tx: TenantTransaction,
  config: KnowledgeConfig,
): Promise<KnowledgeFailureReason | null> {
  const [count, totalBytes] = await Promise.all([countActiveSources(tx), sumActiveDeclaredBytes(tx)]);
  if (count > config.maxSourcesPerTenant) return 'tenant_source_limit_exceeded';
  if (totalBytes > config.maxTotalBytesPerTenant) return 'tenant_storage_limit_exceeded';
  return null;
}

async function readSourceBytes(
  source: KnowledgeSourceRecord,
  options: RunIngestionPipelineOptions,
): Promise<Buffer> {
  if (source.origin === 'upload') {
    const stream = await options.objectReader(source.sourceUri);
    return stream;
  }

  // origin === 'link': the one path that reaches tenant-chosen network
  // destinations, so it is the one path the SSRF guard applies to (FF-25).
  const response = await guardedFetch(source.sourceUri, { config: options.config.egress });
  return response.body;
}

export async function runIngestionPipeline(
  tx: TenantTransaction,
  sourceId: string,
  options: RunIngestionPipelineOptions,
): Promise<void> {
  const source = await findSourceById(tx, sourceId);
  if (!source) {
    // The row vanished (e.g. deleted between enqueue and dequeue) — nothing
    // to ingest and nothing to fail; a no-op is the correct outcome.
    return;
  }

  const limitReason = await checkTenantLimits(tx, options.config);
  if (limitReason) {
    await fail(tx, source, limitReason, options);
    return;
  }

  await updateSourceStatus(tx, { id: source.id, status: 'parsing' });

  if (source.kind === 'audio') {
    // P9.02 "Out of scope": no transcription port exists yet. Accepted and
    // recorded, never silently dropped — but not a guessed implementation.
    await fail(tx, source, 'transcription_unavailable', options);
    return;
  }

  let bytes: Buffer;
  try {
    const raw = await readSourceBytes(source, options);
    bytes = await readBounded(
      (async function* () {
        yield raw;
      })(),
      options.config.maxUploadBytes,
    );
  } catch (error) {
    if (error instanceof EgressDeniedError || error instanceof UploadValidationError) {
      await fail(tx, source, error.reason, options);
      return;
    }
    throw error;
  }

  let sniffedContentType: string;
  try {
    const result = validateUpload({
      declaredContentType: source.declaredContentType,
      declaredByteSize: source.declaredByteSize,
      bytes,
      config: options.config.upload,
    });
    sniffedContentType = result.sniffedContentType;
  } catch (error) {
    if (error instanceof UploadValidationError) {
      await fail(tx, source, error.reason, options);
      return;
    }
    throw error;
  }

  const contentHash = createHash('sha256').update(bytes).digest('hex');

  // I-KN2 / P9.03 AC-3 — identical content is never re-embedded: the
  // existing active source's chunks are carried forward onto this row, and
  // the old row is retired. The order matters: superseding the old row
  // first is what makes writing the same hash onto the new row legal under
  // the partial unique index (`knowledge_source_tenant_hash_active_idx`).
  const existingActive = await findActiveSourceByHash(tx, contentHash);
  if (existingActive && existingActive.id !== source.id) {
    await reassignChunks(tx, { fromSourceId: existingActive.id, toSourceId: source.id });
    await supersedeSource(tx, { oldId: existingActive.id, newId: source.id });
    await recordContentHash(tx, { id: source.id, contentHash, actualByteSize: bytes.length });
    await succeed(tx, source, options);
    return;
  }

  await recordContentHash(tx, { id: source.id, contentHash, actualByteSize: bytes.length });
  await updateSourceStatus(tx, { id: source.id, status: 'chunking' });

  let parsed: { text: string };
  try {
    parsed = parseByKind(source.kind, sniffedContentType, bytes);
  } catch (error) {
    if (
      error instanceof PdfParseError ||
      error instanceof OoxmlParseError ||
      error instanceof TextParseError ||
      error instanceof HtmlParseError
    ) {
      await fail(tx, source, error.reason, options);
      return;
    }
    throw error;
  }

  const chunks = chunkText(parsed.text, {
    chunkSizeTokens: options.config.chunkSizeTokens,
    overlapTokens: options.config.chunkOverlapTokens,
  });

  if (chunks.length === 0) {
    await fail(tx, source, 'malformed_input', options);
    return;
  }

  await updateSourceStatus(tx, { id: source.id, status: 'embedding' });

  let vectors: number[][];
  const embeddingStartedAt = Date.now();
  try {
    vectors = await embedChunks({
      provider: options.intelligenceProvider,
      model: options.config.embeddingModel,
      texts: chunks.map((c) => c.text),
      expectedDimensions: options.config.embeddingDimensions,
    });
    emitMetric(
      'knowledge.embedding.duration_ms',
      Date.now() - embeddingStartedAt,
      { tenantId: tx.tenantId },
      { namespace: options.metricNamespace },
    );
  } catch (error) {
    if (error instanceof EmbeddingFailedError) {
      if (error.retryable) throw error; // P9.04 AC-3 — let the queue retry policy govern redelivery.
      await fail(tx, source, error.reason, options);
      return;
    }
    throw error;
  }

  await insertChunks(
    tx,
    source.id,
    chunks.map((chunk, i) => ({ ...chunk, embedding: vectors[i]! })),
  );

  await succeed(tx, source, options);
}
