import { Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common';
import {
  API_BASE_PATH,
  contentItemSchema,
  contentRequestSchema,
  createContentRequestSchema,
  downloadUrlResponseSchema,
  mediaAssetViewSchema,
  qaVerdictRequestSchema,
  rejectRequestSchema,
  qaClaimRequestSchema,
  qaClaimStateSchema,
  scheduleContentItemRequestSchema,
  studioContentItemMediaQuerySchema,
  studioIngestionRetryRequestSchema,
  studioScheduleContentItemRequestSchema,
  studioCancelScheduleQuerySchema,
  studioRescheduleRequestSchema,
  type ContentItemView,
  type ContentRequestView,
  type CreateContentRequest,
  type DownloadUrlResponse,
  type MediaAssetView,
  type QaClaimRequest,
  type QaVerdictRequest,
  type RejectRequest,
  type StudioContentItemMediaQuery,
  type ScheduleContentItemRequest,
  type StudioIngestionRetryRequest,
  type StudioScheduleContentItemRequest,
  type StudioCancelScheduleQuery,
  type StudioRescheduleRequest,
  type ErrorCode,
} from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import { findSocialConnectionById, isConnectionHealthy, withTenant, type VyraDatabase } from '@vyra/database';
import type { StorageProvider } from '@vyra/providers';
import { ContractBody, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { DATABASE } from '../../../common/database/database.tokens';
import { WorkflowEngine } from '../application/engine';
import { WorkflowCatalog } from '../application/catalog';
import type { T01Input, T05Input, T06Input } from '../application/t01-t07';
import type { T11cInput } from '../application/t08-t12';
import type { T13Input, T14Input, T15Input, T16Input } from '../application/t13-t16';
import type { T17Input, T21Input } from '../application/t17-t23';
import { PgPublicationRepository } from './publication-repository';
import { PgWorkflowAuditWriter } from './workflow-audit-writer';
import type { TransitionActor } from '../domain/actor';
import type { ContentItemRow } from '../domain/content-item';
import { AppError } from '../../../common/errors/app-error';
import { mapWorkflowError } from './error-mapping';

/** Every literal error code below is typo-checked against the canonical set (`packages/contracts/test/error-codes.test.ts` AC-2). */
const CONFLICT: ErrorCode = 'conflict';
const FORBIDDEN: ErrorCode = 'forbidden';
const STATE_TRANSITION_NOT_ALLOWED: ErrorCode = 'state_transition_not_allowed';

/**
 * `api-contracts.md` §3.1/§3.2 — the resource sub-action routes. Each maps to
 * exactly one state-machine transition, triggered through `WorkflowEngine`
 * (never a bare repository write — that is the whole point of P8).
 *
 * The small pre-lookups below (which script/attempt "current" means for this
 * item) are read-only and run outside the engine's own transaction — reading
 * `content_item` is unrestricted; only the `state` write is FF-06's target.
 */
/** P11.07 — signed URL issuance for `media_asset` access; ADR-0016, `security-architecture.md` §6. */
export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');
export const SIGNED_URL_TTL_SECONDS = Symbol('SIGNED_URL_TTL_SECONDS');

@Controller(`${API_BASE_PATH}`)
export class WorkflowController {
  constructor(
    @Inject(WorkflowEngine) private readonly engine: WorkflowEngine,
    @Inject(WorkflowCatalog) private readonly catalog: WorkflowCatalog,
    @Inject(DATABASE) private readonly database: VyraDatabase,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(SIGNED_URL_TTL_SECONDS) private readonly signedUrlTtlSeconds: number,
  ) {}

  @Post('content-requests')
  @HttpCode(201)
  @Guard(authenticatedRoute(['portal_user', 'CONTENT_STRATEGIST'], { note: 'T01 — request + item creation.' }))
  async createRequest(
    @CurrentActor() actor: CurrentActorType,
    @ContractBody(createContentRequestSchema) body: CreateContentRequest,
  ): Promise<ContentRequestView> {
    try {
      const correlationId = currentCorrelationId() ?? 'unknown';
      const item = await this.engine.trigger<T01Input>(this.catalog.get('T01'), {
        tenantId: actor.tenantId!,
        actor: toTransitionActor(actor),
        contentItemId: null,
        correlationId,
        input: {
          objective: body.objective,
          channel: body.channel,
          subject: body.subject,
          campaignId: body.campaignId,
          references: body.references,
          guidance: body.guidance,
          format: body.format,
          priority: body.priority,
          desiredDate: body.desiredDate,
          requestedBy: actor.userId,
          idempotencyKeyHeader: correlationId,
        },
      });
      const request = await this.loadRequestView(actor.tenantId!, item.requestId);
      return contentRequestSchema.parse(request);
    } catch (error) {
      mapWorkflowError(error);
    }
  }

  @Post('content-items/:id/script/approve')
  @HttpCode(200)
  @Guard(authenticatedRoute(['portal_user'], { note: 'T05.' }))
  async approveScript(@CurrentActor() actor: CurrentActorType, @Param('id') id: string) {
    return this.runScriptDecision('T05', actor, id, { scriptId: await this.currentScriptId(actor.tenantId!, id) });
  }

  @Post('content-items/:id/script/reject')
  @HttpCode(200)
  @Guard(authenticatedRoute(['portal_user'], { note: 'T06.' }))
  async rejectScript(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(rejectRequestSchema) body: RejectRequest,
  ) {
    const scriptId = await this.currentScriptId(actor.tenantId!, id);
    return this.runScriptDecision('T06', actor, id, { scriptId, reason: body.reason });
  }

  @Post('content-items/:id/video/approve')
  @HttpCode(200)
  @Guard(authenticatedRoute(['portal_user'], { note: 'T15.' }))
  async approveVideo(@CurrentActor() actor: CurrentActorType, @Param('id') id: string) {
    const attemptId = await this.currentVideoAttemptId(actor.tenantId!, id);
    return this.runVideoDecision('T15', actor, id, { attemptId });
  }

  @Post('content-items/:id/video/reject')
  @HttpCode(200)
  @Guard(authenticatedRoute(['portal_user'], { note: 'T16.' }))
  async rejectVideo(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(rejectRequestSchema) body: RejectRequest,
  ) {
    const attemptId = await this.currentVideoAttemptId(actor.tenantId!, id);
    return this.runVideoDecision('T16', actor, id, { attemptId, reason: body.reason });
  }

  @Post('content-items/:id/cancel')
  @HttpCode(200)
  @Guard(authenticatedRoute(['portal_user', 'OPERATIONS_MANAGER'], { note: 'T21.' }))
  async cancel(@CurrentActor() actor: CurrentActorType, @Param('id') id: string): Promise<ContentItemView> {
    try {
      const item = await this.engine.trigger<T21Input>(this.catalog.get('T21'), {
        tenantId: actor.tenantId!,
        actor: toTransitionActor(actor),
        contentItemId: id,
        correlationId: currentCorrelationId() ?? 'unknown',
        input: {},
      });
      return contentItemSchema.parse(toItemView(item));
    } catch (error) {
      mapWorkflowError(error);
    }
  }

  /**
   * `POST /content-items/{id}/schedule` — `api-contracts.md` §3.3 (T17,
   * P13.05). `channelConnected` is the real fact P8's own comment on T17
   * names as this epic's responsibility: resolved here, from
   * `social_connection`'s actual health (P13.04), rather than the
   * caller-asserted stand-in T17's precondition originally accepted.
   */
  @Post('content-items/:id/schedule')
  @HttpCode(200)
  @Guard(authenticatedRoute(['portal_user', 'PUBLISHER'], { note: 'T17 — schedule.' }))
  async schedule(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(scheduleContentItemRequestSchema) body: ScheduleContentItemRequest,
  ): Promise<ContentItemView> {
    const channelConnected = await withTenant(this.database, { tenantId: actor.tenantId! }, async (tx) => {
      const connection = await findSocialConnectionById(tx.client, actor.tenantId!, body.channelId);
      return connection !== null && isConnectionHealthy(connection);
    });
    try {
      const item = await this.engine.trigger<T17Input>(this.catalog.get('T17'), {
        tenantId: actor.tenantId!,
        actor: toTransitionActor(actor),
        contentItemId: id,
        correlationId: currentCorrelationId() ?? 'unknown',
        input: {
          channelId: body.channelId,
          scheduledFor: body.scheduledFor,
          mode: body.mode,
          channelConnected,
        },
      });
      return contentItemSchema.parse(toItemView(item));
    } catch (error) {
      mapWorkflowError(error);
    }
  }

  /**
   * `DELETE /scheduled-publications/{id}` — `api-contracts.md` §3.3,
   * P13.05 AC-4. A `scheduled_publication.status` write, not a
   * `content_item.state` transition (FF-06's target is the latter only) —
   * the content item stays wherever it was; only the schedule row is
   * cancelled, freeing `scheduled_publication_live` for a later reschedule.
   */
  @Delete('scheduled-publications/:id')
  @HttpCode(204)
  @Guard(authenticatedRoute(['portal_user', 'PUBLISHER'], { note: 'P13.05 — cancel schedule.' }))
  async cancelSchedule(@CurrentActor() actor: CurrentActorType, @Param('id') id: string): Promise<void> {
    await withTenant(this.database, { tenantId: actor.tenantId! }, async (tx) => {
      const repo = new PgPublicationRepository(tx.client);
      const publication = await repo.findById(actor.tenantId!, id);
      if (!publication) throw AppError.notFound();
      await repo.cancel(actor.tenantId!, id);
    });
  }

  /**
   * `POST /studio/content-items/{id}/schedule` — ADR-0037 (P22.08). An
   * internal actor's own session has `tenantId: null` (`ADR-0036`'s P15.15
   * audit note), so `schedule` above is unusable from Studio despite its
   * guard already naming `PUBLISHER` — this is the same T17 dispatch with
   * the target named explicitly in the body instead.
   */
  @Post('studio/content-items/:id/schedule')
  @HttpCode(200)
  @Guard(authenticatedRoute(['PUBLISHER', 'OPERATIONS_MANAGER'], { note: 'ADR-0037 — T17, explicit tenantId.' }))
  async studioSchedule(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(studioScheduleContentItemRequestSchema) body: StudioScheduleContentItemRequest,
  ): Promise<ContentItemView> {
    const channelConnected = await withTenant(this.database, { tenantId: body.tenantId }, async (tx) => {
      const connection = await findSocialConnectionById(tx.client, body.tenantId, body.channelId);
      return connection !== null && isConnectionHealthy(connection);
    });
    try {
      const item = await this.engine.trigger<T17Input>(this.catalog.get('T17'), {
        tenantId: body.tenantId,
        actor: toTransitionActor(actor),
        contentItemId: id,
        correlationId: currentCorrelationId() ?? 'unknown',
        input: {
          channelId: body.channelId,
          scheduledFor: body.scheduledFor,
          mode: body.mode,
          channelConnected,
        },
      });
      return contentItemSchema.parse(toItemView(item));
    } catch (error) {
      mapWorkflowError(error);
    }
  }

  /** `DELETE /studio/scheduled-publications/{id}?tenantId=` — ADR-0037 (P22.07/P22.08). Same as `cancelSchedule` above, explicit `tenantId`. */
  @Delete('studio/scheduled-publications/:id')
  @HttpCode(204)
  @Guard(authenticatedRoute(['PUBLISHER', 'OPERATIONS_MANAGER'], { note: 'ADR-0037 — cancel schedule, explicit tenantId.' }))
  async studioCancelSchedule(
    @Param('id') id: string,
    @ContractQuery(studioCancelScheduleQuerySchema) query: StudioCancelScheduleQuery,
  ): Promise<void> {
    await withTenant(this.database, { tenantId: query.tenantId }, async (tx) => {
      const repo = new PgPublicationRepository(tx.client);
      const publication = await repo.findById(query.tenantId, id);
      if (!publication) throw AppError.notFound();
      await repo.cancel(query.tenantId, id);
    });
  }

  /**
   * `PATCH /studio/scheduled-publications/{id}` — ADR-0037 (P22.08 AC-4):
   * drag-to-reschedule's server authority. Only a row still `scheduled`
   * (not yet dispatched) may move — `PgPublicationRepository.reschedule`'s
   * own `WHERE status = 'scheduled'` guard, never a client-side mutation.
   */
  @Patch('studio/scheduled-publications/:id')
  @HttpCode(200)
  @Guard(authenticatedRoute(['PUBLISHER', 'OPERATIONS_MANAGER'], { note: 'ADR-0037 — reschedule, explicit tenantId.' }))
  async studioReschedule(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(studioRescheduleRequestSchema) body: StudioRescheduleRequest,
  ) {
    return withTenant(this.database, { tenantId: body.tenantId }, async (tx) => {
      const repo = new PgPublicationRepository(tx.client);
      const existing = await repo.findById(body.tenantId, id);
      if (!existing) throw AppError.notFound();
      const updated = await repo.reschedule(body.tenantId, id, new Date(body.scheduledFor));
      if (!updated) {
        throw new AppError(STATE_TRANSITION_NOT_ALLOWED, { detail: `publication is ${existing.status}, not reschedulable` });
      }
      // P22.01/P22.09 AC-7 — this route is Studio-only (explicit tenantId, no
      // portal counterpart), always acting on the tenant's behalf.
      await new PgWorkflowAuditWriter(tx.client).write({
        tenantId: body.tenantId,
        actorUserId: actor.userId,
        actorType: 'internal',
        action: 'content_item.publication_rescheduled_on_behalf',
        subjectId: updated.contentItemId,
        correlationId: currentCorrelationId() ?? null,
        metadata: { publicationId: updated.id, scheduledFor: updated.scheduledFor.toISOString() },
      });
      return { id: updated.id, scheduledFor: updated.scheduledFor.toISOString(), status: updated.status };
    });
  }

  private async runScriptDecision(
    transitionId: 'T05' | 'T06',
    actor: CurrentActorType,
    contentItemId: string,
    input: T05Input | T06Input,
  ): Promise<ContentItemView> {
    try {
      const item = await this.engine.trigger(this.catalog.get(transitionId), {
        tenantId: actor.tenantId!,
        actor: toTransitionActor(actor),
        contentItemId,
        correlationId: currentCorrelationId() ?? 'unknown',
        input,
      });
      return contentItemSchema.parse(toItemView(item));
    } catch (error) {
      mapWorkflowError(error);
    }
  }

  private async runVideoDecision(
    transitionId: 'T15' | 'T16',
    actor: CurrentActorType,
    contentItemId: string,
    input: T15Input | T16Input,
  ): Promise<ContentItemView> {
    try {
      const item = await this.engine.trigger(this.catalog.get(transitionId), {
        tenantId: actor.tenantId!,
        actor: toTransitionActor(actor),
        contentItemId,
        correlationId: currentCorrelationId() ?? 'unknown',
        input,
      });
      return contentItemSchema.parse(toItemView(item));
    } catch (error) {
      mapWorkflowError(error);
    }
  }

  /**
   * P11.07 — "access is by expiring signed URL... never a public object."
   * AC-4: the same `authenticatedRoute` guard every other route uses (the
   * P3 guards) — an unauthorised actor never reaches `createSignedRead`.
   */
  @Get('content-items/:id/media/signed-url')
  @Guard(authenticatedRoute(['portal_user', 'OPERATIONS_MANAGER', 'QA_REVIEWER'], { note: 'P11.07 — media access.' }))
  async signedMediaUrl(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
  ): Promise<{ url: string; expiresAt: string }> {
    return withTenant(this.database, { tenantId: actor.tenantId! }, async (tx) => {
      const item = await tx.client.query<{ media_asset_id: string | null }>(
        'SELECT media_asset_id FROM content_item WHERE tenant_id = $1 AND id = $2',
        [actor.tenantId, id],
      );
      const mediaAssetId = item.rows[0]?.media_asset_id;
      if (!mediaAssetId) throw AppError.notFound('the item has no media asset yet');

      const asset = await tx.client.query<{ s3_key: string }>(
        'SELECT s3_key FROM media_asset WHERE tenant_id = $1 AND id = $2',
        [actor.tenantId, mediaAssetId],
      );
      const s3Key = asset.rows[0]?.s3_key;
      if (!s3Key) throw AppError.notFound();

      // NG1 — PROVIDER_MODE=mock only until a live storage adapter exists;
      // `vendor` does not affect `createSignedRead`'s mock behaviour
      // (packages/providers/src/mock/adapters.ts).
      const signed = await this.storage.createSignedRead({
        asset: { vendor: 'mock', externalId: s3Key },
        ttlSeconds: this.signedUrlTtlSeconds,
      });
      return signed;
    });
  }

  /**
   * `GET /studio/content-items/{id}/media/signed-url?tenantId=` — ADR-0037
   * (P22.06 AC-1). Same signed-read issuance as `signedMediaUrl` above,
   * explicit `tenantId` — an internal `QA_REVIEWER` session has none of its
   * own to derive from.
   */
  @Get('studio/content-items/:id/media/signed-url')
  @Guard(authenticatedRoute(['QA_REVIEWER', 'OPERATIONS_MANAGER'], { note: 'ADR-0037 — media access, explicit tenantId.' }))
  async studioSignedMediaUrl(
    @Param('id') id: string,
    @ContractQuery(studioContentItemMediaQuerySchema) query: StudioContentItemMediaQuery,
  ): Promise<{ url: string; expiresAt: string }> {
    return withTenant(this.database, { tenantId: query.tenantId }, async (tx) => {
      const item = await tx.client.query<{ media_asset_id: string | null }>(
        'SELECT media_asset_id FROM content_item WHERE tenant_id = $1 AND id = $2',
        [query.tenantId, id],
      );
      const mediaAssetId = item.rows[0]?.media_asset_id;
      if (!mediaAssetId) throw AppError.notFound('the item has no media asset yet');

      const asset = await tx.client.query<{ s3_key: string }>(
        'SELECT s3_key FROM media_asset WHERE tenant_id = $1 AND id = $2',
        [query.tenantId, mediaAssetId],
      );
      const s3Key = asset.rows[0]?.s3_key;
      if (!s3Key) throw AppError.notFound();

      const signed = await this.storage.createSignedRead({
        asset: { vendor: 'mock', externalId: s3Key },
        ttlSeconds: this.signedUrlTtlSeconds,
      });
      return signed;
    });
  }

  /** `GET /media-assets/{id}` — `api-contracts.md` §3.4, metadata only; bytes are never proxied. */
  @Get('media-assets/:id')
  @Guard(authenticatedRoute(['portal_user', 'OPERATIONS_MANAGER', 'QA_REVIEWER'], { note: 'P11.07 — media metadata.' }))
  async mediaAsset(@CurrentActor() actor: CurrentActorType, @Param('id') id: string): Promise<MediaAssetView> {
    return withTenant(this.database, { tenantId: actor.tenantId! }, async (tx) => {
      const asset = await tx.client.query<{
        kind: 'audio' | 'video' | 'thumbnail'; bytes: string; duration_seconds: number | null; created_at: Date;
      }>('SELECT kind, bytes, duration_seconds, created_at FROM media_asset WHERE tenant_id = $1 AND id = $2', [
        actor.tenantId,
        id,
      ]);
      const row = asset.rows[0];
      if (!row) throw AppError.notFound();
      return mediaAssetViewSchema.parse({
        id,
        kind: row.kind,
        bytes: Number(row.bytes),
        durationSeconds: row.duration_seconds,
        createdAt: row.created_at.toISOString(),
      });
    });
  }

  /** `POST /media-assets/{id}/download-url` — `api-contracts.md` §3.4, short-lived signed URL (ADR-0016). */
  @Post('media-assets/:id/download-url')
  @HttpCode(201)
  @Guard(authenticatedRoute(['portal_user', 'OPERATIONS_MANAGER', 'QA_REVIEWER'], { note: 'P11.07 — media access.' }))
  async mediaDownloadUrl(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
  ): Promise<DownloadUrlResponse> {
    return withTenant(this.database, { tenantId: actor.tenantId! }, async (tx) => {
      const asset = await tx.client.query<{ s3_key: string }>(
        'SELECT s3_key FROM media_asset WHERE tenant_id = $1 AND id = $2',
        [actor.tenantId, id],
      );
      const s3Key = asset.rows[0]?.s3_key;
      if (!s3Key) throw AppError.notFound();
      // Same NG1 mock-only note as `signedMediaUrl` above.
      const signed = await this.storage.createSignedRead({
        asset: { vendor: 'mock', externalId: s3Key },
        ttlSeconds: this.signedUrlTtlSeconds,
      });
      return downloadUrlResponseSchema.parse(signed);
    });
  }

  /**
   * `POST /studio/content-items/{id}/qa` — `api-contracts.md` §4 (T13/T14,
   * P12.02). §2.5's VYRA-QA gate: `QA_REVIEWER` only, `HUMAN_REQUIRED`
   * (ADR-0033) — never a tenant approval-policy actor, and never bypassed by
   * one (FF-33, P12.05). A Studio route: `tenantId` is explicit in the body
   * rather than derived from the caller's own session, since a reviewer
   * works across tenants.
   */
  @Post('studio/content-items/:id/qa')
  @HttpCode(200)
  @Guard(authenticatedRoute(['QA_REVIEWER'], { note: 'P12.02 — T13/T14, VYRA QA verdict.' }))
  async submitQaVerdict(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(qaVerdictRequestSchema) body: QaVerdictRequest,
  ): Promise<ContentItemView> {
    await this.assertChecklistConfirmed(body.tenantId, body.findings);
    const attemptId = await this.currentVideoAttemptId(body.tenantId, id);
    try {
      if (body.verdict === 'pass') {
        const item = await this.engine.trigger<T13Input>(this.catalog.get('T13'), {
          tenantId: body.tenantId, actor: toTransitionActor(actor), contentItemId: id,
          correlationId: currentCorrelationId() ?? 'unknown',
          input: { attemptId, findings: body.findings },
        });
        await this.clearQaClaim(body.tenantId, id);
        return contentItemSchema.parse(toItemView(item));
      }

      // AC — "verdict* (pass|fail), findings? -- human verdict, always
      // required." T14's own precondition requires a non-empty reason; for
      // a fail verdict, `findings.reason` supplies it — the same field T14's
      // effect already persists into `qa_record.findings`.
      const reason = typeof body.findings?.reason === 'string' ? (body.findings.reason as string) : '';
      const item = await this.engine.trigger<T14Input>(this.catalog.get('T14'), {
        tenantId: body.tenantId, actor: toTransitionActor(actor), contentItemId: id,
        correlationId: currentCorrelationId() ?? 'unknown',
        input: { attemptId, reason, marks: body.findings?.marks },
      });
      await this.clearQaClaim(body.tenantId, id);
      return contentItemSchema.parse(toItemView(item));
    } catch (error) {
      mapWorkflowError(error);
    }
  }

  /**
   * ADR-0037 (P22.06 AC-3) — "submitting requires the reviewer to confirm
   * each [checklist] item rather than the form as a whole": server-side, not
   * merely a disabled button — a client that skips the checklist UI entirely
   * still cannot record a verdict once the tenant has configured items. A
   * tenant with none configured (the shipped default — no seeded catalog)
   * imposes no gate at all.
   */
  private async assertChecklistConfirmed(tenantId: string, findings: Record<string, unknown> | undefined): Promise<void> {
    const activeIds = await withTenant(this.database, { tenantId }, async (tx) => {
      const result = await tx.client.query<{ id: string }>(
        `SELECT id FROM qa_checklist_item WHERE tenant_id = $1 AND active = true`,
        [tenantId],
      );
      return result.rows.map((r) => r.id);
    });
    if (activeIds.length === 0) return;

    const rawAnswers = findings?.checklistAnswers;
    const answers = Array.isArray(rawAnswers) ? rawAnswers : [];
    const confirmedIds = new Set(
      answers
        .filter(
          (a): a is { itemId: string; confirmed: boolean } =>
            typeof a === 'object' && a !== null && typeof (a as { itemId?: unknown }).itemId === 'string' && (a as { confirmed?: unknown }).confirmed === true,
        )
        .map((a) => a.itemId),
    );
    const missing = activeIds.filter((itemId) => !confirmedIds.has(itemId));
    if (missing.length > 0) {
      throw AppError.validationFailed(
        missing.map((itemId) => ({ pointer: `/findings/checklistAnswers/${itemId}`, reason: 'checklist_item_not_confirmed' })),
      );
    }
  }

  /**
   * ADR-0037 (P22.06 AC-6) — "the reviewer's own verdict submission is
   * itself the release": clears `qa_claimed_by`/`qa_claimed_at` once T13/T14
   * has already moved the item out of `QA`. Not a `content_item.state`
   * write (FF-06 unaffected) — a plain follow-up column clear, same shape
   * as the P22.02 script-edit closure.
   */
  private async clearQaClaim(tenantId: string, contentItemId: string): Promise<void> {
    await withTenant(this.database, { tenantId }, (tx) =>
      tx.client.query(
        `UPDATE content_item SET qa_claimed_by = NULL, qa_claimed_at = NULL WHERE tenant_id = $1 AND id = $2`,
        [tenantId, contentItemId],
      ),
    );
  }

  /**
   * `POST /studio/content-items/{id}/qa-claim` — ADR-0037 (P22.06 AC-6).
   * Exclusive: only succeeds when the item is in `QA` and currently
   * unclaimed. Not a `content_item.state` write (FF-06 unaffected).
   */
  @Post('studio/content-items/:id/qa-claim')
  @HttpCode(200)
  @Guard(authenticatedRoute(['QA_REVIEWER'], { note: 'ADR-0037 — exclusive QA claim.' }))
  async claimQa(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(qaClaimRequestSchema) body: QaClaimRequest,
  ) {
    return withTenant(this.database, { tenantId: body.tenantId }, async (tx) => {
      const existing = await tx.client.query<{ state: string; qa_claimed_by: string | null }>(
        `SELECT state, qa_claimed_by FROM content_item WHERE tenant_id = $1 AND id = $2`,
        [body.tenantId, id],
      );
      const row = existing.rows[0];
      if (!row) throw AppError.notFound();
      if (row.state !== 'QA') {
        throw new AppError(STATE_TRANSITION_NOT_ALLOWED, { detail: `content_item is in ${row.state}, not QA` });
      }
      if (row.qa_claimed_by && row.qa_claimed_by !== actor.userId) {
        throw new AppError(CONFLICT, { detail: 'already claimed by another reviewer' });
      }
      const result = await tx.client.query<{ qa_claimed_by: string; qa_claimed_at: Date }>(
        `UPDATE content_item SET qa_claimed_by = $3, qa_claimed_at = now()
           WHERE tenant_id = $1 AND id = $2
         RETURNING qa_claimed_by, qa_claimed_at`,
        [body.tenantId, id, actor.userId],
      );
      const claimed = result.rows[0]!;
      // P22.06 AC-6 — "claim and release are audited."
      await new PgWorkflowAuditWriter(tx.client).write({
        tenantId: body.tenantId,
        actorUserId: actor.userId,
        actorType: 'internal',
        action: 'qa.claimed',
        subjectId: id,
        correlationId: currentCorrelationId() ?? null,
        metadata: {},
      });
      return qaClaimStateSchema.parse({
        claimedBy: claimed.qa_claimed_by,
        claimedAt: claimed.qa_claimed_at.toISOString(),
      });
    });
  }

  /**
   * `POST /studio/content-items/{id}/qa-release` — ADR-0037 (P22.06 AC-6).
   * Only the reviewer holding the claim may release it explicitly — the
   * same exclusivity guarantee in reverse.
   */
  @Post('studio/content-items/:id/qa-release')
  @HttpCode(200)
  @Guard(authenticatedRoute(['QA_REVIEWER'], { note: 'ADR-0037 — release an exclusive QA claim.' }))
  async releaseQa(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(qaClaimRequestSchema) body: QaClaimRequest,
  ) {
    return withTenant(this.database, { tenantId: body.tenantId }, async (tx) => {
      const existing = await tx.client.query<{ qa_claimed_by: string | null }>(
        `SELECT qa_claimed_by FROM content_item WHERE tenant_id = $1 AND id = $2`,
        [body.tenantId, id],
      );
      const row = existing.rows[0];
      if (!row) throw AppError.notFound();
      if (row.qa_claimed_by !== actor.userId) {
        throw new AppError(FORBIDDEN, { detail: 'not held by this reviewer' });
      }
      await tx.client.query(
        `UPDATE content_item SET qa_claimed_by = NULL, qa_claimed_at = NULL WHERE tenant_id = $1 AND id = $2`,
        [body.tenantId, id],
      );
      await new PgWorkflowAuditWriter(tx.client).write({
        tenantId: body.tenantId,
        actorUserId: actor.userId,
        actorType: 'internal',
        action: 'qa.released',
        subjectId: id,
        correlationId: currentCorrelationId() ?? null,
        metadata: {},
      });
      return qaClaimStateSchema.parse({ claimedBy: null, claimedAt: null });
    });
  }

  /**
   * `POST /studio/content-items/{id}/requeue` — ADR-0036 (P15.13
   * dependency closure). A dispatcher over the one already-declared
   * recovery transition (T11c) that fits "requeue" — never a new
   * transition. `BLOCKED` has seven distinct `blockedReasonCode`s
   * (`content-item.ts`'s `CONTENT_ITEM_BLOCKED_REASONS`); T11c's own
   * precondition already restricts itself to `ingestion_failed`, so
   * requeue is honest, not silently narrower, about the other six: it
   * reports `state_transition_not_allowed` (an existing stable code) rather
   * than inventing a new transition for a case no recovery path covers yet.
   */
  @Post('studio/content-items/:id/requeue')
  @HttpCode(200)
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0036 — dispatches to T11c when applicable.' }))
  async requeue(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(studioIngestionRetryRequestSchema) body: StudioIngestionRetryRequest,
  ): Promise<ContentItemView> {
    const item = await withTenant(this.database, { tenantId: body.tenantId }, async (tx) => {
      const result = await tx.client.query<{ state: string; blocked_reason_code: string | null }>(
        'SELECT state, blocked_reason_code FROM content_item WHERE tenant_id = $1 AND id = $2',
        [body.tenantId, id],
      );
      return result.rows[0] ?? null;
    });
    if (!item) throw AppError.notFound();
    if (item.state !== 'BLOCKED' || item.blocked_reason_code !== 'ingestion_failed') {
      throw new AppError(STATE_TRANSITION_NOT_ALLOWED, {
        detail: 'requeue only dispatches the ingestion-retry recovery path (T11c); no other recovery transition exists yet for this item’s state/reason.',
      });
    }
    return this.retryIngestion(actor, id, body);
  }

  /**
   * `POST /studio/content-items/{id}/ingestion/retry` — `api-contracts.md`
   * §4 (T11c, ADR-0034). "Retries asset copy only; never triggers a render
   * (G-5)" — the transition's own `from: ['BLOCKED']` / `to: 'INGESTING'`
   * (never `RENDERING`) is what enforces that, not this controller.
   */
  @Post('studio/content-items/:id/ingestion/retry')
  @HttpCode(200)
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'T11c — retry ingestion, never a render (G-5).' }))
  async retryIngestion(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(studioIngestionRetryRequestSchema) body: StudioIngestionRetryRequest,
  ): Promise<ContentItemView> {
    const attemptId = await this.currentBlockedIngestionAttemptId(body.tenantId, id);
    try {
      const item = await this.engine.trigger<T11cInput>(this.catalog.get('T11c'), {
        tenantId: body.tenantId,
        actor: toTransitionActor(actor),
        contentItemId: id,
        correlationId: currentCorrelationId() ?? 'unknown',
        input: { attemptId },
      });
      return contentItemSchema.parse(toItemView(item));
    } catch (error) {
      mapWorkflowError(error);
    }
  }

  /** The most recent `asset_ingestion` row in `failed` state for this item — the one T11c retries. */
  private async currentBlockedIngestionAttemptId(tenantId: string, contentItemId: string): Promise<string> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const result = await tx.client.query<{ attempt_id: string }>(
        `SELECT ai.attempt_id
           FROM asset_ingestion ai
           JOIN generation_attempt ga ON ga.id = ai.attempt_id AND ga.tenant_id = ai.tenant_id
          WHERE ai.tenant_id = $1 AND ga.content_item_id = $2 AND ai.state = 'failed'
          ORDER BY ga.created_at DESC LIMIT 1`,
        [tenantId, contentItemId],
      );
      const attemptId = result.rows[0]?.attempt_id;
      if (!attemptId) throw AppError.notFound('the item has no failed ingestion to retry');
      return attemptId;
    });
  }

  private async currentScriptId(tenantId: string, contentItemId: string): Promise<string> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const result = await tx.client.query<{ current_script_id: string | null }>(
        'SELECT current_script_id FROM content_item WHERE tenant_id = $1 AND id = $2',
        [tenantId, contentItemId],
      );
      const scriptId = result.rows[0]?.current_script_id;
      if (!scriptId) throw AppError.notFound('the item has no current script');
      return scriptId;
    });
  }

  private async currentVideoAttemptId(tenantId: string, contentItemId: string): Promise<string> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const result = await tx.client.query<{ id: string }>(
        `SELECT id FROM generation_attempt
          WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'video'
          ORDER BY attempt_number DESC LIMIT 1`,
        [tenantId, contentItemId],
      );
      const attemptId = result.rows[0]?.id;
      if (!attemptId) throw AppError.notFound('the item has no video generation attempt');
      return attemptId;
    });
  }

  private async loadRequestView(tenantId: string, requestId: string): Promise<ContentRequestView> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const result = await tx.client.query<{
        id: string; objective: string; channel: string; subject: string | null;
        campaign_id: string | null; references: string[]; guidance: string | null;
        format: string | null; priority: string | null; desired_date: string | null;
        requested_by: string; created_at: Date;
      }>('SELECT * FROM content_request WHERE tenant_id = $1 AND id = $2', [tenantId, requestId]);
      const row = result.rows[0];
      if (!row) throw AppError.notFound();
      return {
        id: row.id,
        objective: row.objective,
        channel: row.channel,
        subject: row.subject,
        campaignId: row.campaign_id,
        references: row.references,
        guidance: row.guidance,
        format: row.format,
        priority: row.priority,
        desiredDate: row.desired_date,
        requestedBy: row.requested_by,
        createdAt: row.created_at.toISOString(),
      };
    });
  }
}

function toTransitionActor(actor: CurrentActorType): TransitionActor {
  return {
    kind: 'user',
    userId: actor.userId,
    type: actor.type,
    roles: actor.roles,
    tenantId: actor.tenantId,
  };
}

function toItemView(i: ContentItemRow) {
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
