import { Inject, Injectable } from '@nestjs/common';
import {
  countChunksForSource,
  deleteSource,
  findChunksByIds,
  findRetrievalTraceById,
  findSourceById,
  listChunksForSource,
  listSourcesByTenant,
  listStatusHistory,
  registerAndEnqueueSource,
  withTenant,
  type ChunkRecord,
  type KnowledgeSourceRecord,
  type RetrievalTraceRecord,
  type SourceStatusHistoryEntry,
  type VyraDatabase,
} from '@vyra/database';
import type { KnowledgeSourceStatus, RegisterKnowledgeSourceRequest } from '@vyra/contracts';
import { AppError } from '../../../common/errors/app-error';
import { DATABASE } from '../../../common/database/database.tokens';

/**
 * `knowledge` — the HTTP-facing orchestration `api-contracts.md` §3.6/§4
 * fixes over module 9's already-built repository layer
 * (`packages/database/src/knowledge/*`). A thin pass-through only: the
 * per-tenant quota gate (P9.09 AC-4) already lives in `apps/worker-ai`'s
 * ingestion pipeline (`src/knowledge/pipeline.ts`, `checkTenantLimits`) —
 * `KNOWLEDGE_MAX_SOURCES_PER_TENANT` / `KNOWLEDGE_MAX_TOTAL_BYTES_PER_TENANT`
 * are declared on `workerShape` in `packages/config`, not the API's own
 * config shape, and a submission over budget is rejected there
 * (`knowledge_source.status = 'failed'`, `failureReason:
 * 'tenant_source_limit_exceeded' | 'tenant_storage_limit_exceeded'`), not
 * re-checked a second time here.
 */
@Injectable()
export class KnowledgeService {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async registerSource(
    tenantId: string,
    userId: string,
    correlationId: string,
    body: RegisterKnowledgeSourceRequest,
  ): Promise<{ id: string }> {
    return withTenant(this.database, { tenantId }, (tx) =>
      registerAndEnqueueSource(
        tx,
        {
          kind: body.kind,
          origin: body.origin,
          declaredContentType: body.declaredContentType,
          declaredByteSize: body.declaredByteSize,
          sourceUri: body.sourceRef,
          uploadedBy: userId,
        },
        correlationId,
      ),
    );
  }

  async listSources(
    tenantId: string,
    options: { status?: KnowledgeSourceStatus; limit: number },
  ): Promise<KnowledgeSourceRecord[]> {
    return withTenant(this.database, { tenantId }, (tx) => listSourcesByTenant(tx, options));
  }

  async deleteSource(tenantId: string, id: string): Promise<void> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const existing = await findSourceById(tx, id);
      if (!existing) throw AppError.notFound();
      await deleteSource(tx, id);
    });
  }

  /**
   * ADR-0036 — `GET /studio/retrieval-traces/{id}` (P15.12 dependency
   * closure). Resolves `chunkIds`/`scores` back to chunk text; a chunk
   * missing from the join (its source was later deleted) renders `text:
   * null`, never fabricated or silently dropped from the response.
   */
  async getRetrievalTrace(tenantId: string, id: string): Promise<{ trace: RetrievalTraceRecord; chunks: ChunkRecord[] }> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const trace = await findRetrievalTraceById(tx, id);
      if (!trace) throw AppError.notFound();
      const chunks = await findChunksByIds(tx, trace.chunkIds);
      return { trace, chunks };
    });
  }

  /** ADR-0037 (P22.04 AC-4) — the source drawer's chunk preview, total count (the "coverage summary") and processing history. */
  async getSourceChunks(
    tenantId: string,
    sourceId: string,
  ): Promise<{ chunks: ChunkRecord[]; totalChunks: number; processingHistory: SourceStatusHistoryEntry[] }> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const existing = await findSourceById(tx, sourceId);
      if (!existing) throw AppError.notFound();
      const [chunks, totalChunks, processingHistory] = await Promise.all([
        listChunksForSource(tx, sourceId),
        countChunksForSource(tx, sourceId),
        listStatusHistory(tx, sourceId),
      ]);
      return { chunks, totalChunks, processingHistory };
    });
  }
}
