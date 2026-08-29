import { Controller, Delete, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  API_BASE_PATH,
  knowledgeSourceViewSchema,
  listKnowledgeSourcesQuerySchema,
  registerKnowledgeSourceRequestSchema,
  retrievalTraceDetailSchema,
  studioListKnowledgeSourcesQuerySchema,
  studioRegisterKnowledgeSourceRequestSchema,
  studioRetrievalTraceQuerySchema,
  studioSourceChunksQuerySchema,
  studioSourceChunksResponseSchema,
  studioUploadUrlRequestSchema,
  uploadUrlRequestSchema,
  uploadUrlResponseSchema,
  type KnowledgeSourceView,
  type ListKnowledgeSourcesQuery,
  type RegisterKnowledgeSourceRequest,
  type StudioListKnowledgeSourcesQuery,
  type StudioRegisterKnowledgeSourceRequest,
  type StudioRetrievalTraceQuery,
  type StudioSourceChunksQuery,
  type StudioSourceChunksResponse,
  type StudioUploadUrlRequest,
  type UploadUrlRequest,
  type UploadUrlResponse,
} from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import type { KnowledgeSourceRecord } from '@vyra/database';
import type { StorageProvider } from '@vyra/providers';
import { ContractBody, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { KnowledgeService } from '../application/knowledge.service';
import { KNOWLEDGE_UPLOAD_TTL_SECONDS } from './knowledge.tokens';
import { STORAGE_PROVIDER } from './storage-provider.token';

function toView(r: KnowledgeSourceRecord): KnowledgeSourceView {
  return knowledgeSourceViewSchema.parse({
    id: r.id,
    kind: r.kind,
    origin: r.origin,
    status: r.status,
    version: r.version,
    declaredContentType: r.declaredContentType,
    declaredByteSize: r.declaredByteSize,
    failureReason: r.failureReason,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  });
}

/**
 * `knowledge` — `api-contracts.md` §3.6 (Portal) and the `GET
 * /studio/knowledge-sources` slice of §4 (Studio). Every write delegates to
 * `KnowledgeService`, which itself is a thin pass-through onto module 9's
 * repository layer (`packages/database/src/knowledge/*`) plus the one piece
 * of new logic P9.09 AC-4 requires (the quota gate).
 */
@Controller(`${API_BASE_PATH}`)
export class KnowledgeController {
  constructor(
    @Inject(KnowledgeService) private readonly knowledge: KnowledgeService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(KNOWLEDGE_UPLOAD_TTL_SECONDS) private readonly uploadTtlSeconds: number,
  ) {}

  /**
   * `POST /knowledge-sources/upload-url` — ADR-0016 presigned target;
   * `sourceRef` is echoed back verbatim by the client's `POST
   * /knowledge-sources` call. `maxByteLength` is passed straight through to
   * `createUploadTarget` — ADR-0016 fixes the byte cap into the presigned
   * policy itself (a real S3 adapter's `content-length-range` condition),
   * not a second check here; a submission over the tenant's own budget is
   * caught downstream by the ingestion pipeline (`KnowledgeService`'s own
   * doc comment).
   */
  @Post('knowledge-sources/upload-url')
  @HttpCode(201)
  @Guard(authenticatedRoute(['portal_user'], { note: 'P9.07/ADR-0016 — presigned upload target.' }))
  async uploadUrl(
    @CurrentActor() actor: CurrentActorType,
    @ContractBody(uploadUrlRequestSchema) body: UploadUrlRequest,
  ): Promise<UploadUrlResponse> {
    const target = await this.storage.createUploadTarget({
      kind: `knowledge-source/${actor.tenantId}`,
      contentType: body.contentType,
      maxByteLength: body.maxByteLength,
      ttlSeconds: this.uploadTtlSeconds,
    });
    return uploadUrlResponseSchema.parse({
      url: target.url,
      expiresAt: target.expiresAt,
      requiredHeaders: target.requiredHeaders,
      sourceRef: target.ref.externalId,
    });
  }

  @Post('knowledge-sources')
  @HttpCode(201)
  @Guard(authenticatedRoute(['portal_user'], { note: 'P9.01 — register uploaded/linked object.' }))
  async register(
    @CurrentActor() actor: CurrentActorType,
    @ContractBody(registerKnowledgeSourceRequestSchema) body: RegisterKnowledgeSourceRequest,
  ): Promise<{ id: string }> {
    return this.knowledge.registerSource(
      actor.tenantId!,
      actor.userId,
      currentCorrelationId() ?? 'unknown',
      body,
    );
  }

  @Get('knowledge-sources')
  @Guard(authenticatedRoute(['portal_user'], { note: 'P9.09 — list with processing status.' }))
  async list(
    @CurrentActor() actor: CurrentActorType,
    @ContractQuery(listKnowledgeSourcesQuerySchema) query: ListKnowledgeSourcesQuery,
  ): Promise<{ data: KnowledgeSourceView[] }> {
    const rows = await this.knowledge.listSources(actor.tenantId!, query);
    return { data: rows.map(toView) };
  }

  @Delete('knowledge-sources/:id')
  @HttpCode(204)
  @Guard(authenticatedRoute(['portal_user'], { note: 'P9.09 AC-3 — real delete incl. chunks.' }))
  async remove(@CurrentActor() actor: CurrentActorType, @Param('id') id: string): Promise<void> {
    await this.knowledge.deleteSource(actor.tenantId!, id);
  }

  /**
   * `GET /studio/knowledge-sources?tenantId=` — `api-contracts.md` §4,
   * `CONTENT_STRATEGIST` only. A Studio route: explicit `tenantId`, not the
   * caller's own session tenant (§4's own rule — a strategist works across
   * tenants).
   */
  @Get('studio/knowledge-sources')
  @Guard(authenticatedRoute(['CONTENT_STRATEGIST'], { note: 'api-contracts.md §4.' }))
  async studioList(
    @ContractQuery(studioListKnowledgeSourcesQuerySchema) query: StudioListKnowledgeSourcesQuery,
  ): Promise<{ data: KnowledgeSourceView[] }> {
    const rows = await this.knowledge.listSources(query.tenantId, query);
    return { data: rows.map(toView) };
  }

  /**
   * `POST /studio/knowledge-sources/upload-url` — ADR-0037 (P22.04 AC-3).
   * Same presigned target as the Portal route, targeting the request's
   * explicit `tenantId` (§4's own convention) rather than the caller's own
   * session (an internal actor has none). No parser runs in the browser —
   * this issues a presigned PUT the operator's browser uses directly; P9's
   * real ingestion pipeline is what parses the object once uploaded.
   */
  @Post('studio/knowledge-sources/upload-url')
  @HttpCode(201)
  @Guard(authenticatedRoute(['CONTENT_STRATEGIST'], { note: 'ADR-0037 — presigned upload target, explicit tenantId.' }))
  async studioUploadUrl(
    @ContractBody(studioUploadUrlRequestSchema) body: StudioUploadUrlRequest,
  ): Promise<UploadUrlResponse> {
    const target = await this.storage.createUploadTarget({
      kind: `knowledge-source/${body.tenantId}`,
      contentType: body.contentType,
      maxByteLength: body.maxByteLength,
      ttlSeconds: this.uploadTtlSeconds,
    });
    return uploadUrlResponseSchema.parse({
      url: target.url,
      expiresAt: target.expiresAt,
      requiredHeaders: target.requiredHeaders,
      sourceRef: target.ref.externalId,
    });
  }

  /** `POST /studio/knowledge-sources` — ADR-0037 (P22.04 AC-3). Same registration as the Portal route, explicit `tenantId`. */
  @Post('studio/knowledge-sources')
  @HttpCode(201)
  @Guard(authenticatedRoute(['CONTENT_STRATEGIST'], { note: 'ADR-0037 — register uploaded/linked object, explicit tenantId.' }))
  async studioRegister(
    @CurrentActor() actor: CurrentActorType,
    @ContractBody(studioRegisterKnowledgeSourceRequestSchema) body: StudioRegisterKnowledgeSourceRequest,
  ): Promise<{ id: string }> {
    const { tenantId, ...rest } = body;
    return this.knowledge.registerSource(tenantId, actor.userId, currentCorrelationId() ?? 'unknown', rest);
  }

  /** `GET /studio/knowledge-sources/{id}/chunks?tenantId=` — ADR-0037 (P22.04 AC-4): chunk preview, coverage summary and processing history for the source drawer. */
  @Get('studio/knowledge-sources/:id/chunks')
  @Guard(authenticatedRoute(['CONTENT_STRATEGIST'], { note: 'ADR-0037 — chunk preview, explicit tenantId.' }))
  async studioSourceChunks(
    @Param('id') id: string,
    @ContractQuery(studioSourceChunksQuerySchema) query: StudioSourceChunksQuery,
  ): Promise<StudioSourceChunksResponse> {
    const { chunks, totalChunks, processingHistory } = await this.knowledge.getSourceChunks(query.tenantId, id);
    return studioSourceChunksResponseSchema.parse({
      data: chunks.map((c) => ({ id: c.id, ordinal: c.ordinal, text: c.text })),
      totalChunks,
      processingHistory: processingHistory.map((h) => ({
        status: h.status,
        failureReason: h.failureReason,
        recordedAt: h.recordedAt.toISOString(),
      })),
    });
  }

  /**
   * ADR-0036 — `GET /studio/retrieval-traces/{id}?tenantId=` (P15.12
   * dependency closure). `CONTENT_STRATEGIST`-only, same role as `GET
   * /studio/knowledge-sources` — both read the same tenant's knowledge
   * domain.
   */
  @Get('studio/retrieval-traces/:id')
  @Guard(authenticatedRoute(['CONTENT_STRATEGIST'], { note: 'ADR-0036 — retrieval trace read.' }))
  async studioRetrievalTrace(
    @Param('id') id: string,
    @ContractQuery(studioRetrievalTraceQuerySchema) query: StudioRetrievalTraceQuery,
  ) {
    const { trace, chunks } = await this.knowledge.getRetrievalTrace(query.tenantId, id);
    const byId = new Map(chunks.map((c) => [c.id, c]));
    return retrievalTraceDetailSchema.parse({
      id: trace.id,
      contentItemId: trace.contentItemId,
      query: trace.query,
      retrievedAt: trace.retrievedAt.toISOString(),
      chunks: trace.chunkIds.map((chunkId, i) => {
        const chunk = byId.get(chunkId);
        return {
          chunkId,
          text: chunk?.text ?? null,
          ordinal: chunk?.ordinal ?? null,
          sourceId: chunk?.sourceId ?? null,
          score: trace.scores[i]!,
        };
      }),
    });
  }
}
