import { Controller, Get, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common';
import {
  API_BASE_PATH,
  contentItemDetailSchema,
  contentItemSchema,
  contentRequestSchema,
  cursorPaginationQuerySchema,
  listContentItemsQuerySchema,
  scriptDetailSchema,
  scriptLockRequestSchema,
  scriptLockStateSchema,
  studioScriptQuerySchema,
  studioUpdateScriptRequestSchema,
  studioListContentRequestsQuerySchema,
  studioGenerationAttemptsQuerySchema,
  studioGenerationAttemptsResponseSchema,
  type ScriptLockRequest,
  type StudioScriptQuery,
  type StudioUpdateScriptRequest,
  type StudioListContentRequestsQuery,
  type StudioGenerationAttemptsQuery,
  type StudioGenerationAttemptsResponse,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import { currentCorrelationId } from '@vyra/observability';
import { ContractBody, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { ContentService } from '../application/content.service';
import { mapContentError } from './error-mapping';

/** OQ-PX-02/ASM-P22-02 — `config.SCRIPT_WORDS_PER_MINUTE` (P22.02 AC-3). */
export const SCRIPT_WORDS_PER_MINUTE = Symbol('SCRIPT_WORDS_PER_MINUTE');
/** T07/`config.MAX_SCRIPT_REVISIONS` — read-only for the version rail (P22.03 AC-4). */
export const MAX_SCRIPT_REVISIONS = Symbol('MAX_SCRIPT_REVISIONS');

/**
 * `api-contracts.md` §3.1/§3.2 — read routes only. `POST /content-requests`
 * is T01, wired through `workflow`'s controller (creation is a transition,
 * not a bare insert — `workflows-state-machines.md` T01: "create
 * ContentRequest + ContentItem").
 */
@Controller(`${API_BASE_PATH}`)
export class ContentController {
  constructor(
    @Inject(ContentService) private readonly content: ContentService,
    @Inject(SCRIPT_WORDS_PER_MINUTE) private readonly scriptWordsPerMinute: number,
    @Inject(MAX_SCRIPT_REVISIONS) private readonly maxScriptRevisions: number,
  ) {}

  @Get('content-requests')
  @Guard(authenticatedRoute(['portal_user']))
  async listRequests(
    @CurrentActor() actor: CurrentActorType,
    @ContractQuery(cursorPaginationQuerySchema) query: { cursor?: string; limit: number },
  ) {
    const page = await this.content.listRequests(actor.tenantId!, {
      cursor: query.cursor ?? null,
      limit: query.limit,
    });
    return {
      data: page.items.map((r) => contentRequestSchema.parse(toRequestView(r))),
      nextCursor: page.nextCursor,
    };
  }

  /** `GET /studio/content-requests?tenantId=` — ADR-0037 (P22.09). Same read/shape as `GET /content-requests` above, explicit `tenantId`. */
  @Get('studio/content-requests')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — request list, explicit tenantId.' }))
  async listStudioRequests(@ContractQuery(studioListContentRequestsQuerySchema) query: StudioListContentRequestsQuery) {
    const page = await this.content.listRequests(query.tenantId, {
      cursor: query.cursor ?? null,
      limit: query.limit,
    });
    return {
      data: page.items.map((r) => contentRequestSchema.parse(toRequestView(r))),
      nextCursor: page.nextCursor,
    };
  }

  @Get('content-requests/:id')
  @Guard(authenticatedRoute(['portal_user']))
  async getRequest(@CurrentActor() actor: CurrentActorType, @Param('id') id: string) {
    try {
      const record = await this.content.getRequest(actor.tenantId!, id);
      return contentRequestSchema.parse(toRequestView(record));
    } catch (error) {
      mapContentError(error);
    }
  }

  /** P15.08 AC-1 — the three allowlisted filters: `state`, `campaignId`, `channel` (`content_request.channel`, FR-CR03). */
  @Get('content-items')
  @Guard(authenticatedRoute(['portal_user']))
  async listItems(
    @CurrentActor() actor: CurrentActorType,
    @ContractQuery(listContentItemsQuerySchema) query: {
      cursor?: string;
      limit: number;
      state?: string;
      campaignId?: string;
      channel?: string;
    },
  ) {
    const page = await this.content.listItems(actor.tenantId!, {
      cursor: query.cursor ?? null,
      limit: query.limit,
      state: query.state,
      campaignId: query.campaignId,
      channel: query.channel,
    });
    return {
      data: page.items.map((i) => contentItemSchema.parse(toItemView(i))),
      nextCursor: page.nextCursor,
    };
  }

  @Get('content-items/:id')
  @Guard(authenticatedRoute(['portal_user']))
  async getItem(@CurrentActor() actor: CurrentActorType, @Param('id') id: string) {
    try {
      const [record, tenantVideoApprovalMode] = await Promise.all([
        this.content.getItem(actor.tenantId!, id),
        this.content.getVideoApprovalMode(actor.tenantId!),
      ]);
      return contentItemDetailSchema.parse({ ...toItemView(record), tenantVideoApprovalMode });
    } catch (error) {
      mapContentError(error);
    }
  }

  /**
   * ADR-0036 — `GET /content-items/{id}/script` (P15.06 dependency
   * closure): the current script's full text, provenance and revision
   * history. Not a new resource — `script`/`context_snapshot` have existed
   * since P8/P10; this is the read route P15.06's own screen needs and
   * `api-contracts.md` never contracted.
   */
  @Get('content-items/:id/script')
  @Guard(authenticatedRoute(['portal_user'], { note: 'ADR-0036 — script text + provenance.' }))
  async getScript(@CurrentActor() actor: CurrentActorType, @Param('id') id: string) {
    try {
      return await this.loadScriptDetail(actor.tenantId!, id);
    } catch (error) {
      mapContentError(error);
    }
  }

  /**
   * `GET /studio/content-items/{id}/script?tenantId=` — ADR-0036 (P15.15).
   * Same read as `getScript` above; a Studio operator has no session tenant
   * (an internal actor's is always `null`), so the target is the explicit
   * `tenantId` a role-gated route requires — `api-contracts.md` §4's own
   * convention, matching the sibling `GET /studio/content-items?tenantId=`.
   */
  @Get('studio/content-items/:id/script')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0036 — script text + provenance, explicit tenantId.' }))
  async getStudioScript(
    @Param('id') id: string,
    @ContractQuery(studioScriptQuerySchema) query: StudioScriptQuery,
  ) {
    try {
      return await this.loadScriptDetail(query.tenantId, id);
    } catch (error) {
      mapContentError(error);
    }
  }

  /**
   * `PATCH /studio/content-items/{id}/script` — ADR-0037 (P22.02 AC-2). Not
   * a `WorkflowEngine` transition (FF-06's target, `content_item.state`, is
   * untouched) — a plain, audited content update, so this file writes the
   * `audit_record` itself rather than relying on a transition's own audit
   * write (mirrors `control-admin.controller.ts`'s `updateTenantStatus`).
   */
  @Patch('studio/content-items/:id/script')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — script edit, explicit tenantId.' }))
  async updateStudioScript(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(studioUpdateScriptRequestSchema) body: StudioUpdateScriptRequest,
  ) {
    try {
      const script = await this.content.updateScriptBody(
        body.tenantId,
        id,
        body.body,
        this.scriptWordsPerMinute,
        { userId: actor.userId, type: actor.type },
        currentCorrelationId() ?? null,
      );
      return scriptDetailSchema.pick({
        id: true, contentItemId: true, versionNumber: true, body: true, wordCount: true, estimatedDurationSeconds: true,
      }).parse(script);
    } catch (error) {
      mapContentError(error);
    }
  }

  /**
   * `POST /studio/content-items/{id}/script/lock` — ADR-0037 (P22.02 AC-6).
   * Acquires if free or already held by this operator; refuses with
   * `conflict` (naming the holder) otherwise — the workspace then renders
   * read-only rather than ever attempting to write.
   */
  @Post('studio/content-items/:id/script/lock')
  @HttpCode(200)
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — single-writer script lock, explicit tenantId.' }))
  async lockScript(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(scriptLockRequestSchema) body: ScriptLockRequest,
  ) {
    try {
      const lock = await this.content.acquireScriptLock(body.tenantId, id, { userId: actor.userId, type: actor.type }, currentCorrelationId() ?? null);
      return scriptLockStateSchema.parse({ lockedBy: lock.lockedBy, lockedAt: lock.lockedAt?.toISOString() ?? null });
    } catch (error) {
      mapContentError(error);
    }
  }

  /** `POST /studio/content-items/{id}/script/take-over` — ASM-P22-03: force-transfers the lock, always audited with the previous holder. */
  @Post('studio/content-items/:id/script/take-over')
  @HttpCode(200)
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — audited lock take-over, explicit tenantId.' }))
  async takeOverScript(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(scriptLockRequestSchema) body: ScriptLockRequest,
  ) {
    try {
      const lock = await this.content.takeOverScriptLock(body.tenantId, id, { userId: actor.userId, type: actor.type }, currentCorrelationId() ?? null);
      return scriptLockStateSchema.parse({ lockedBy: lock.lockedBy, lockedAt: lock.lockedAt?.toISOString() ?? null });
    } catch (error) {
      mapContentError(error);
    }
  }

  /** `POST /studio/content-items/{id}/script/release` — ADR-0037 (P22.02 AC-6): only the current holder may release explicitly. */
  @Post('studio/content-items/:id/script/release')
  @HttpCode(200)
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — release the script lock, explicit tenantId.' }))
  async releaseScript(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(scriptLockRequestSchema) body: ScriptLockRequest,
  ) {
    try {
      await this.content.releaseScriptLock(body.tenantId, id, { userId: actor.userId, type: actor.type }, currentCorrelationId() ?? null);
      return scriptLockStateSchema.parse({ lockedBy: null, lockedAt: null });
    } catch (error) {
      mapContentError(error);
    }
  }

  /**
   * `GET /studio/content-items/{id}/generation-attempts?tenantId=` —
   * ADR-0037 (P22.03 AC-5). Makes the script version -> generation attempt
   * -> media/result chain traceable end to end: `scriptVersionNumber`
   * (from the new `generation_attempt.script_version_id`) and
   * `mediaAssetId` (the existing `asset_ingestion` link). A thin read,
   * `ContentService.listGenerationAttempts` unchanged in shape of call.
   */
  @Get('studio/content-items/:id/generation-attempts')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — generation attempt provenance, explicit tenantId.' }))
  async studioGenerationAttempts(
    @Param('id') id: string,
    @ContractQuery(studioGenerationAttemptsQuerySchema) query: StudioGenerationAttemptsQuery,
  ): Promise<StudioGenerationAttemptsResponse> {
    const attempts = await this.content.listGenerationAttempts(query.tenantId, id);
    return studioGenerationAttemptsResponseSchema.parse({
      data: attempts.map((a) => ({
        id: a.id,
        attemptNumber: a.attemptNumber,
        kind: a.kind,
        status: a.status,
        startedAt: a.startedAt.toISOString(),
        completedAt: a.completedAt?.toISOString() ?? null,
        scriptVersionNumber: a.scriptVersionNumber,
        mediaAssetId: a.mediaAssetId,
      })),
    });
  }

  private async loadScriptDetail(tenantId: string, id: string) {
    const [script, revisions, tenantScriptApprovalMode, lock] = await Promise.all([
      this.content.getCurrentScript(tenantId, id),
      this.content.listScriptVersions(tenantId, id),
      this.content.getScriptApprovalMode(tenantId),
      this.content.getScriptLock(tenantId, id),
    ]);
    return scriptDetailSchema.parse({
      id: script.id,
      contentItemId: script.contentItemId,
      versionNumber: script.versionNumber,
      body: script.body,
      wordCount: script.wordCount,
      estimatedDurationSeconds: script.estimatedDurationSeconds,
      status: script.status,
      createdAt: script.createdAt.toISOString(),
      provenance: script.provenance,
      revisions: revisions.map((r) => ({
        id: r.id,
        versionNumber: r.versionNumber,
        status: r.status,
        wordCount: r.wordCount,
        estimatedDurationSeconds: r.estimatedDurationSeconds,
        createdAt: r.createdAt.toISOString(),
        body: r.body,
        rejectionReason: r.rejectionReason,
      })),
      tenantScriptApprovalMode,
      wordsPerMinute: this.scriptWordsPerMinute,
      maxScriptRevisions: this.maxScriptRevisions,
      scriptLockedBy: lock.lockedBy,
      scriptLockedAt: lock.lockedAt?.toISOString() ?? null,
    });
  }
}

function toRequestView(r: Awaited<ReturnType<ContentService['getRequest']>>) {
  return {
    id: r.id,
    objective: r.objective,
    channel: r.channel,
    subject: r.subject,
    campaignId: r.campaignId,
    references: r.references,
    guidance: r.guidance,
    format: r.format,
    priority: r.priority,
    desiredDate: r.desiredDate,
    requestedBy: r.requestedBy,
    createdAt: r.createdAt.toISOString(),
  };
}

function toItemView(i: Awaited<ReturnType<ContentService['getItem']>>) {
  return {
    id: i.id,
    requestId: i.requestId,
    state: i.state,
    currentScriptId: i.currentScriptId,
    currentRenderJobId: i.currentRenderJobId,
    mediaAssetId: i.mediaAssetId,
    campaignId: i.campaignId,
    blockedReasonCode: i.blockedReasonCode,
    stateEnteredAt: i.stateEnteredAt.toISOString(),
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}
