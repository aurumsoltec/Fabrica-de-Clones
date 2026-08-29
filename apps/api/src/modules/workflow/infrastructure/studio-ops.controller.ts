import { Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  API_BASE_PATH,
  CONTENT_ITEM_STATES,
  contentItemSchema,
  studioListContentItemsQuerySchema,
  studioQaQueueResponseSchema,
  studioQaChecklistQuerySchema,
  studioQaChecklistResponseSchema,
  studioQueuesResponseSchema,
  studioGenerationJobsResponseSchema,
  STUDIO_GENERATION_JOB_STATES,
  studioQueueNameSchema,
  studioDlqMessagesResponseSchema,
  studioUnscheduledItemsResponseSchema,
  type StudioGenerationJobLegalAction,
  type StudioQueueName,
  type StudioUnscheduledItemsResponse,
  studioReconcileGenerationAttemptRequestSchema,
  studioReconcileResponseSchema,
  studioTenantViewSchema,
  type ContentItemState,
  type ContentItemView,
  type StudioListContentItemsQuery,
  type StudioQaQueueResponse,
  type StudioQaChecklistQuery,
  type StudioQaChecklistResponse,
  type StudioQueuesResponse,
  type StudioReconcileGenerationAttemptRequest,
  type StudioReconcileResponse,
  type StudioTenantView,
  type StudioGenerationJobsResponse,
} from '@vyra/contracts';
import { currentCorrelationId, emitMetric } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import { queue, reconcileOneAttempt, withClient, withTenant, type VyraDatabase } from '@vyra/database';
import type { VideoProvider } from '@vyra/providers';
import { ContractBody, ContractParam, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { DATABASE } from '../../../common/database/database.tokens';
import { METRIC_NAMESPACE } from '../../../common/metrics/metrics.tokens';
import { AppError } from '../../../common/errors/app-error';
import { WorkflowEngine } from '../application/engine';
import { WorkflowCatalog } from '../application/catalog';
import type { T12Input } from '../application/t08-t12';
import { SYSTEM_ACTOR } from '../domain/actor';
import { mapWorkflowError } from './error-mapping';

/**
 * ADR-0036 — SQS client for `GET /studio/queues`'s in-flight/DLQ-depth
 * metrics. Typed off `queue.createSqsClient`'s own return type rather than
 * importing `@aws-sdk/client-sqs` directly — that package is `packages/
 * database`'s own dependency (it owns the sanctioned SQS client
 * construction, ADR-0009), not `apps/api`'s.
 */
export const SQS_CLIENT = Symbol('SQS_CLIENT');
export type SqsClient = ReturnType<typeof queue.createSqsClient>;

/** ADR-0036 — `POST /studio/generation-attempts/{id}/reconcile`'s poll-only video provider (GATE-HG02: mock only). */
export const VIDEO_PROVIDER = Symbol('VIDEO_PROVIDER');

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'closed';
}

interface ContentItemRow {
  id: string;
  request_id: string;
  state: ContentItemState;
  current_script_id: string | null;
  current_render_job_id: string | null;
  media_asset_id: string | null;
  campaign_id: string | null;
  blocked_reason_code: string | null;
  state_entered_at: Date;
  created_at: Date;
  updated_at: Date;
}

function toItemView(r: ContentItemRow): ContentItemView {
  return contentItemSchema.parse({
    id: r.id,
    requestId: r.request_id,
    state: r.state,
    currentScriptId: r.current_script_id,
    currentRenderJobId: r.current_render_job_id,
    mediaAssetId: r.media_asset_id,
    campaignId: r.campaign_id,
    blockedReasonCode: r.blocked_reason_code,
    stateEnteredAt: r.state_entered_at.toISOString(),
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  });
}

/**
 * ADR-0037 (P22.05, AE3, FF-32, G-5) — the single, exhaustive mapping from
 * `(state, blockedReasonCode)` to the *only* legal next actions. `BLOCKED`
 * with any reason other than `ingestion_failed` (consent/twin/voice
 * revocation, subscription suspension — T22's other reasons) offers no
 * action at all: those require the underlying condition to clear, not an
 * operator retry. No branch here can ever return an action that creates a
 * new `GenerationAttempt`.
 */
function legalActionsFor(
  state: (typeof STUDIO_GENERATION_JOB_STATES)[number],
  blockedReasonCode: string | null,
): StudioGenerationJobLegalAction[] {
  if (state === 'BLOCKED' && blockedReasonCode === 'ingestion_failed') return ['retry_ingestion'];
  // A bare `FAILED` state (T12's terminal provider failure) has no legal
  // manual recovery transition anywhere in the catalog — `POST .../requeue`
  // itself only ever dispatches T11c (`from: ['BLOCKED']`) and refuses a
  // truly `FAILED` item with `state_transition_not_allowed`. Claiming
  // `'requeue'` as legal here was a fabricated action a click would always
  // 400 on (found during the P22 AC-by-AC reaudit) — corrected to no action,
  // matching G-5's "never offer a control the engine will refuse" rule.
  return [];
}

/**
 * `api-contracts.md` §4 — the Studio slice of internal routes not already
 * covered by `WorkflowController`'s QA/ingestion-retry routes: tenant/
 * content-item listing (explicit `tenantId`, §4's own convention) and the
 * cross-tenant queue-depth view.
 */
@Controller(`${API_BASE_PATH}/studio`)
export class StudioOpsController {
  constructor(
    @Inject(DATABASE) private readonly database: VyraDatabase,
    @Inject(SQS_CLIENT) private readonly sqs: SqsClient,
    @Inject(VIDEO_PROVIDER) private readonly videoProvider: VideoProvider,
    @Inject(WorkflowEngine) private readonly engine: WorkflowEngine,
    @Inject(WorkflowCatalog) private readonly catalog: WorkflowCatalog,
    @Inject(METRIC_NAMESPACE) private readonly metricNamespace: string,
  ) {}

  @Get('tenants')
  @Guard(authenticatedRoute(['ADMIN', 'OPERATIONS_MANAGER']))
  async tenants(): Promise<{ data: StudioTenantView[] }> {
    return withClient(this.database, async (client) => {
      const result = await client.query<TenantRow>('SELECT id, name, slug, status FROM tenant ORDER BY name ASC');
      return { data: result.rows.map((r) => studioTenantViewSchema.parse(r)) };
    });
  }

  @Get('content-items')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'api-contracts.md §4 — explicit tenantId.' }))
  async contentItems(
    @ContractQuery(studioListContentItemsQuerySchema) query: StudioListContentItemsQuery,
  ): Promise<{ data: ContentItemView[]; nextCursor: string | null }> {
    return withTenant(this.database, { tenantId: query.tenantId }, async (tx) => {
      const conditions = ['tenant_id = $1'];
      const values: unknown[] = [query.tenantId];
      if (query.state) {
        values.push(query.state);
        conditions.push(`state = $${values.length}`);
      }
      if (query.cursor) {
        const decoded = Buffer.from(query.cursor, 'base64url').toString('utf8');
        const [createdAt, id] = decoded.split('|');
        values.push(createdAt, id);
        conditions.push(`(created_at, id) < ($${values.length - 1}, $${values.length})`);
      }
      values.push(query.limit + 1);

      const result = await tx.client.query<ContentItemRow>(
        `SELECT * FROM content_item WHERE ${conditions.join(' AND ')}
          ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
        values,
      );
      const rows = result.rows.slice(0, query.limit);
      const hasMore = result.rows.length > query.limit;
      const last = rows[rows.length - 1];
      const nextCursor =
        hasMore && last ? Buffer.from(`${last.created_at.toISOString()}|${last.id}`).toString('base64url') : null;
      return { data: rows.map(toItemView), nextCursor };
    });
  }

  /**
   * `GET /studio/queues` — `observability.md` §3, read over the content-item
   * view of the pipeline rather than the raw SQS layer. No `tenantId` in the
   * contract's own signature (unlike every other Studio route): this is a
   * platform-wide operational view. `content_item.tenant_id` is `NOT NULL`
   * and RLS-forced (`database-schema.md` §2) — `platform` scope only widens
   * visibility on the two/three nullable-tenant_id tables
   * (`packages/database/src/tenant-context.ts`), so a genuine cross-tenant
   * aggregate here is built by folding one already-authorized per-tenant
   * query per known tenant, not by a broader bypass.
   */
  @Get('queues')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'observability.md §3.' }))
  async queues(): Promise<StudioQueuesResponse> {
    const tenantIds = await withClient(this.database, async (client) => {
      const result = await client.query<{ id: string }>('SELECT id FROM tenant');
      return result.rows.map((r) => r.id);
    });

    const depth = new Map<ContentItemState, number>();
    const oldest = new Map<ContentItemState, Date>();
    for (const state of CONTENT_ITEM_STATES) {
      depth.set(state, 0);
    }

    for (const tenantId of tenantIds) {
      await withTenant(this.database, { tenantId }, async (tx) => {
        const result = await tx.client.query<{ state: ContentItemState; count: string; oldest: Date }>(
          `SELECT state, count(*)::text AS count, min(state_entered_at) AS oldest
             FROM content_item GROUP BY state`,
        );
        for (const row of result.rows) {
          depth.set(row.state, (depth.get(row.state) ?? 0) + Number(row.count));
          const current = oldest.get(row.state);
          if (!current || row.oldest < current) oldest.set(row.state, row.oldest);
        }
      });
    }

    const sqsQueues = await queue.getAllQueueDepthMetrics(this.sqs, queue.QUEUE_NAMES);
    // P16.01 AC-1/AC-2 — the `queues` metric domain, emitted with the exact
    // numbers this same read already computed for the Studio queue view
    // (P7.03 AC-4's oldest-message-age deferral, closed via `queueAgeMs`).
    for (const result of sqsQueues) {
      if (!result.available) continue;
      emitMetric('queue.depth', result.depth, { queue: result.queue }, { namespace: this.metricNamespace });
      emitMetric('queue.in_flight', result.inFlight, { queue: result.queue }, { namespace: this.metricNamespace });
      emitMetric('queue.dlq_depth', result.dlqDepth, { queue: result.queue }, { namespace: this.metricNamespace });
      if (result.oldestMessageAgeMs !== null) {
        emitMetric(
          'queue.oldest_message_age_seconds',
          result.oldestMessageAgeMs / 1000,
          { queue: result.queue },
          { namespace: this.metricNamespace },
        );
      }
    }

    return studioQueuesResponseSchema.parse({
      data: CONTENT_ITEM_STATES.map((state) => ({
        state,
        depth: depth.get(state) ?? 0,
        oldestEnteredAt: oldest.get(state)?.toISOString() ?? null,
      })),
      sqsQueues,
    });
  }

  /**
   * `GET /studio/queues/{queue}/dlq` — ADR-0037 (P22.05 AC-5). A safe,
   * redacted per-message DLQ read (`queue.peekDlqMessages`) — never the raw
   * message body, only SQS's own envelope metadata plus, when present, the
   * `correlationId` field. `:queue` is validated against the nine canonical
   * names (`aws-topology.md` §6) before it ever reaches SQS.
   */
  @Get('queues/:queue/dlq')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — DLQ message-level read, redacted.' }))
  async dlqMessages(@ContractParam('queue', studioQueueNameSchema) queueName: StudioQueueName) {
    const result = await queue.peekDlqMessages(this.sqs, queueName);
    if (result.available) {
      // `observability.md` §3's "receive count distribution" — per-message,
      // so this DLQ peek (the one place individual messages are read) is
      // where a real distribution point actually exists.
      for (const message of result.messages) {
        emitMetric('queue.receive_count', message.receiveCount, { queue: queueName }, { namespace: this.metricNamespace });
      }
    }
    return studioDlqMessagesResponseSchema.parse(
      result.available
        ? { available: true, data: result.messages }
        : { available: false, reason: result.reason },
    );
  }

  /**
   * `GET /studio/qa-queue` — ADR-0036 (P15.14 dependency closure, FR-S06).
   * Not a new entity: a projection of `content_item` rows in the `QA`
   * state, the same "fold one already-authorized per-tenant query" pattern
   * `queues()` above uses for the same RLS reason (`content_item.tenant_id`
   * is `NOT NULL`, no `platform`-scope shortcut). `QA_REVIEWER`, matching
   * `POST /studio/content-items/{id}/qa`'s own role.
   */
  @Get('qa-queue')
  @Guard(authenticatedRoute(['QA_REVIEWER'], { note: 'ADR-0036, FR-S06 — QA-eligible content items.' }))
  async qaQueue(): Promise<StudioQaQueueResponse> {
    const tenantIds = await withClient(this.database, async (client) => {
      const result = await client.query<{ id: string }>('SELECT id FROM tenant');
      return result.rows.map((r) => r.id);
    });

    const items: Array<{
      id: string; tenantId: string; campaignId: string | null; stateEnteredAt: string;
      claimedBy: string | null; claimedAt: string | null;
    }> = [];
    for (const tenantId of tenantIds) {
      await withTenant(this.database, { tenantId }, async (tx) => {
        const result = await tx.client.query<{
          id: string; campaign_id: string | null; state_entered_at: Date;
          qa_claimed_by: string | null; qa_claimed_at: Date | null;
        }>(
          `SELECT id, campaign_id, state_entered_at, qa_claimed_by, qa_claimed_at FROM content_item WHERE state = 'QA'`,
        );
        for (const row of result.rows) {
          items.push({
            id: row.id,
            tenantId,
            campaignId: row.campaign_id,
            stateEnteredAt: row.state_entered_at.toISOString(),
            claimedBy: row.qa_claimed_by,
            claimedAt: row.qa_claimed_at?.toISOString() ?? null,
          });
        }
        // P16.01 AC-1 — the `qa` domain's queue depth/oldest-age gauges
        // (RISK-18), emitted with the exact rows this same read already
        // fetched, per tenant (the catalog's own dimension).
        emitMetric('qa.queue_depth', result.rows.length, { tenantId }, { namespace: this.metricNamespace });
        const oldestRow = result.rows.reduce<Date | null>(
          (oldest, row) => (!oldest || row.state_entered_at < oldest ? row.state_entered_at : oldest),
          null,
        );
        if (oldestRow) {
          emitMetric(
            'qa.queue_oldest_age_seconds',
            (Date.now() - oldestRow.getTime()) / 1000,
            { tenantId },
            { namespace: this.metricNamespace },
          );
        }
      });
    }
    items.sort((a, b) => a.stateEnteredAt.localeCompare(b.stateEnteredAt));

    return studioQaQueueResponseSchema.parse({ data: items });
  }

  /**
   * `GET /studio/qa-checklist` — ADR-0037 (P22.06 AC-3). A tenant-configured,
   * generic checklist: `qa_checklist_item` (migration 0036) carries whatever
   * criteria the tenant configures, active-only, in `sort_order`. No catalog
   * is fixed here — a tenant with none configured returns an empty list,
   * which `QaForm` states plainly rather than inventing criteria. `QA_REVIEWER`,
   * matching this controller's other QA routes.
   */
  @Get('qa-checklist')
  @Guard(authenticatedRoute(['QA_REVIEWER'], { note: 'ADR-0037 (P22.06 AC-3) — tenant QA checklist configuration.' }))
  async qaChecklist(@ContractQuery(studioQaChecklistQuerySchema) query: StudioQaChecklistQuery): Promise<StudioQaChecklistResponse> {
    const items = await withTenant(this.database, { tenantId: query.tenantId }, async (tx) => {
      const result = await tx.client.query<{ id: string; label: string }>(
        `SELECT id, label FROM qa_checklist_item WHERE tenant_id = $1 AND active = true ORDER BY sort_order, id`,
        [query.tenantId],
      );
      return result.rows;
    });
    return studioQaChecklistResponseSchema.parse({ data: items });
  }

  /**
   * `GET /studio/generation-jobs` — ADR-0037 (P22.05). Row-grain sibling of
   * `queues()` above: same cross-tenant fold, but content-item rows rather
   * than per-state counts, and `legalActions` computed here from `state` +
   * `blocked_reason_code` — the one place `AE3`/`FF-32`'s no-rerender
   * guarantee is enforced for this route. `BLOCKED`/`ingestion_failed` maps
   * to `'retry_ingestion'` alone; nothing in this function can ever produce
   * a render-creating action for that case (guard G-5).
   */
  @Get('generation-jobs')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — cross-tenant job grid.' }))
  async generationJobs(): Promise<StudioGenerationJobsResponse> {
    const tenantIds = await withClient(this.database, async (client) => {
      const result = await client.query<{ id: string }>('SELECT id FROM tenant');
      return result.rows.map((r) => r.id);
    });

    const rows: Array<{
      id: string;
      tenantId: string;
      state: (typeof STUDIO_GENERATION_JOB_STATES)[number];
      blockedReasonCode: string | null;
      stateEnteredAt: string;
    }> = [];
    for (const tenantId of tenantIds) {
      await withTenant(this.database, { tenantId }, async (tx) => {
        const result = await tx.client.query<{
          id: string;
          state: ContentItemState;
          blocked_reason_code: string | null;
          state_entered_at: Date;
        }>(
          `SELECT id, state, blocked_reason_code, state_entered_at FROM content_item
            WHERE state = ANY($1::content_item_state[])`,
          [STUDIO_GENERATION_JOB_STATES],
        );
        for (const row of result.rows) {
          rows.push({
            id: row.id,
            tenantId,
            state: row.state as (typeof STUDIO_GENERATION_JOB_STATES)[number],
            blockedReasonCode: row.blocked_reason_code,
            stateEnteredAt: row.state_entered_at.toISOString(),
          });
        }
      });
    }
    rows.sort((a, b) => a.stateEnteredAt.localeCompare(b.stateEnteredAt));

    return studioGenerationJobsResponseSchema.parse({
      data: rows.map((r) => ({ ...r, legalActions: legalActionsFor(r.state, r.blockedReasonCode) })),
    });
  }

  /**
   * `GET /studio/unscheduled-items` — ADR-0037 (P22.08 AC-5). The
   * bulk-scheduling rail's own cross-tenant fold, exactly `queues()`/
   * `generationJobs()`'s "one already-authorized per-tenant query per known
   * tenant" pattern, at the single `READY` state a not-yet-scheduled item
   * sits in.
   */
  @Get('unscheduled-items')
  @Guard(authenticatedRoute(['PUBLISHER', 'OPERATIONS_MANAGER'], { note: 'ADR-0037 — cross-tenant bulk-scheduling rail.' }))
  async unscheduledItems(): Promise<StudioUnscheduledItemsResponse> {
    const tenantIds = await withClient(this.database, async (client) => {
      const result = await client.query<{ id: string }>('SELECT id FROM tenant');
      return result.rows.map((r) => r.id);
    });

    const rows: Array<{ id: string; tenantId: string; campaignId: string | null; stateEnteredAt: string }> = [];
    for (const tenantId of tenantIds) {
      await withTenant(this.database, { tenantId }, async (tx) => {
        const result = await tx.client.query<{ id: string; campaign_id: string | null; state_entered_at: Date }>(
          `SELECT id, campaign_id, state_entered_at FROM content_item WHERE state = 'READY'`,
        );
        for (const row of result.rows) {
          rows.push({ id: row.id, tenantId, campaignId: row.campaign_id, stateEnteredAt: row.state_entered_at.toISOString() });
        }
      });
    }
    rows.sort((a, b) => a.stateEnteredAt.localeCompare(b.stateEnteredAt));

    return studioUnscheduledItemsResponseSchema.parse({ data: rows });
  }

  /**
   * `POST /studio/generation-attempts/{id}/reconcile` — ADR-0036 (P15.13
   * dependency closure). Calls `reconcileOneAttempt` (`packages/database/
   * src/render-reconciliation.ts`) — the exact same authority `apps/worker-
   * media`'s own scheduled reconciliation pass uses, never a second
   * implementation. A resolved `failed` outcome drives T12 as `SYSTEM_ACTOR`
   * (T12's own `actor` predicate requires `kind === 'system'` — the operator
   * is asking the system to re-check and act on what the provider reports,
   * not personally asserting the outcome). A resolved `succeeded` outcome is
   * reported, never used to drive T11 — see the contract schema's own doc
   * comment for why.
   */
  @Post('generation-attempts/:id/reconcile')
  @HttpCode(200)
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0036 — poll-only, G-5/FF-32 (never submit).' }))
  async reconcile(
    @Param('id') attemptId: string,
    @ContractBody(studioReconcileGenerationAttemptRequestSchema) body: StudioReconcileGenerationAttemptRequest,
  ): Promise<StudioReconcileResponse> {
    const result = await withTenant(this.database, { tenantId: body.tenantId }, (tx) =>
      reconcileOneAttempt(tx, this.videoProvider, attemptId),
    );

    if (result.outcome === 'not_found') throw AppError.notFound();
    if (result.outcome === 'not_pending') {
      return studioReconcileResponseSchema.parse({ outcome: 'not_pending', attemptStatus: result.status });
    }
    if (result.outcome === 'still_pending') {
      return studioReconcileResponseSchema.parse({ outcome: 'still_pending', attemptStatus: null });
    }
    if (result.outcome === 'succeeded') {
      return studioReconcileResponseSchema.parse({ outcome: 'succeeded_detected', attemptStatus: null });
    }

    // 'failed' — drive T12, the same class-5-tested transition every other failure path already uses.
    try {
      await this.engine.trigger<T12Input>(this.catalog.get('T12'), {
        tenantId: body.tenantId,
        actor: SYSTEM_ACTOR,
        contentItemId: result.contentItemId,
        correlationId: currentCorrelationId() ?? 'unknown',
        input: { attemptId, failureClass: result.failureClass ?? 'ProviderError' },
      });
    } catch (error) {
      mapWorkflowError(error);
    }
    return studioReconcileResponseSchema.parse({ outcome: 'failed_and_transitioned', attemptStatus: null });
  }
}
