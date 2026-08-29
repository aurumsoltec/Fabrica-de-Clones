import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { createNotification, writeDomainEvent, withIdempotencyKey, type TenantTransaction } from '@vyra/database';
import { emitMetric } from '@vyra/observability';
import { METRIC_NAMESPACE } from '../../../common/metrics/metrics.tokens';
import type { TransitionActor } from '../domain/actor';
import type { ContentItemRow } from '../domain/content-item';
import {
  TransitionActorDeniedError,
  TransitionPreconditionFailedError,
  TransitionStateMismatchError,
} from '../domain/errors';
import { WORKFLOW_UNIT_OF_WORK } from '../domain/ports';
import type {
  TransitionContext,
  TransitionDeclaration,
  TransitionEffectResult,
  WorkflowUnitOfWorkWithTx,
} from './transition-types';

/**
 * The transition engine core (P8.03) — `workflows-state-machines.md` §1.
 *
 * `trigger` is the **only** way any caller (a controller, a reconciler, a
 * queue consumer) applies a transition. It enforces the ordering AC-2
 * requires — actor authorization, then preconditions, then effects — and
 * wraps the whole attempt in `withIdempotencyKey` (P7.05, ADR-0030) so a
 * replayed trigger with the same declared key is a no-op returning the
 * original outcome (AC-4), never a second effect.
 *
 * A denied actor or a failed precondition throws *before* the idempotency
 * reservation's effect runs — inside `withIdempotencyKey`'s callback, so the
 * whole transaction (including the reservation) rolls back and a retry
 * re-evaluates from scratch, exactly as a rejected attempt should: it is not
 * "an outcome" the key should memoize.
 */

export interface TriggerParams<TInput> {
  tenantId: string;
  actor: TransitionActor;
  /** `null` only for a transition with `from: null` (T01). */
  contentItemId: string | null;
  input: TInput;
  correlationId: string;
  causationId?: string | null;
}

@Injectable()
export class WorkflowEngine {
  constructor(
    @Inject(WORKFLOW_UNIT_OF_WORK) private readonly uow: WorkflowUnitOfWorkWithTx,
    @Inject(METRIC_NAMESPACE) private readonly metricNamespace: string,
  ) {}

  async trigger<TInput>(
    declaration: TransitionDeclaration<TInput>,
    params: TriggerParams<TInput>,
  ): Promise<ContentItemRow> {
    return this.uow.runWithTx(params.tenantId, async (tx, repos) => {
      const item = params.contentItemId
        ? await repos.items.findByIdForUpdate(params.tenantId, params.contentItemId)
        : null;

      const actorId = params.actor.kind === 'user' ? params.actor.userId : 'system';
      const key = declaration.idempotencyKey(params.input, item);
      // A plain `JSON.stringify` throws on a `bigint` (T11's `cost.amountMicros`,
      // ADR-0018 style), so every T11 call would fail before ever reaching its
      // precondition — the replacer stringifies it instead, which is fine: this
      // hash only detects "same key, different request", never parsed back.
      const requestHash = createHash('sha256')
        .update(
          JSON.stringify(
            { id: declaration.id, item: params.contentItemId, input: params.input },
            (_key, value) => (typeof value === 'bigint' ? value.toString() : value),
          ),
        )
        .digest('hex');

      const outcome = await withIdempotencyKey(
        tx,
        { key, actorId, route: declaration.id, requestHash },
        async (): Promise<ContentItemRow> => {
          // AC-2 — actor, then preconditions, then effect.
          const authorized = await declaration.actor(params.actor, { tx, repos, item, input: params.input });
          if (!authorized) throw new TransitionActorDeniedError(declaration.id);

          assertFromStateEligible(declaration, item);

          const ctx: TransitionContext<TInput> = {
            tx,
            repos,
            actor: params.actor,
            input: params.input,
            item,
            correlationId: params.correlationId,
            causationId: params.causationId ?? null,
          };

          const precondition = await declaration.precondition(ctx);
          if (!precondition.ok) {
            throw new TransitionPreconditionFailedError(declaration.id, precondition.code, precondition.reason);
          }

          // AC-3 — effect and event writes share this transaction with the state change.
          const result: TransitionEffectResult = await declaration.effect(ctx);
          for (const event of declaration.events(ctx, result)) {
            await writeDomainEvent(tx, {
              type: event.type,
              payload: event.payload,
              correlationId: params.correlationId,
              causationId: params.causationId ?? null,
              schemaVersion: 1,
            });
          }

          // P16.06 AC-1 — four of FR-NT01's eight triggers are content-item
          // transitions; every one routes through `NotificationProvider`
          // (`createNotification` writes the row plus its own outbox event)
          // rather than any transition file constructing one itself, so the
          // dispatch rule lives once, here, at the one place every trigger
          // already passes through.
          const notificationTrigger = NOTIFICATION_TRIGGERS[declaration.id];
          if (notificationTrigger) {
            const recipient = await resolveContentRequester(tx, result.item.requestId);
            if (recipient) {
              await createNotification(tx, {
                kind: notificationTrigger.kind,
                recipientRef: recipient,
                payload: notificationTrigger.payload(result.item),
                correlationId: params.correlationId,
                causationId: params.causationId ?? null,
              });
            }
          }

          // P16.01 AC-1/AC-2 — every content-item transition is the one
          // choke point every generation/ingestion/QA/publication/usage
          // signal in `observability.md` §3 actually passes through; a
          // per-transition emitter here is real emission under exercise,
          // not a catalog entry nobody calls.
          const metricEmitter = TRANSITION_METRICS[declaration.id];
          if (metricEmitter) {
            await metricEmitter(ctx, result, this.metricNamespace);
          }

          return result.item;
        },
      );

      // On a replayed trigger, `outcome` is `withIdempotencyKey`'s cached
      // `response_snapshot` — round-tripped through jsonb, so `Date` fields
      // (updatedAt, stateEnteredAt, createdAt) arrive as plain ISO strings,
      // not `Date` instances. A fresh read of the same row gives every
      // caller (this method's own return type, controllers calling
      // `.toISOString()`, tests calling `.getTime()`) a real `ContentItemRow`
      // either way, at the cost of one extra SELECT only on the replay path.
      const fresh = await repos.items.findById(params.tenantId, outcome.id);
      return fresh ?? outcome;
    });
  }
}

/**
 * `prd.md` FR-NT01's content-item-transition triggers. The four not listed
 * here (low provider balance, social integration expiring, Voice Clone
 * ready, Digital Twin active) have no content item to key off and are
 * dispatched from their own owning module (`P16.05`'s balance sync,
 * `worker-social`'s token refresh, and governance's voice/twin lifecycles).
 */
const NOTIFICATION_TRIGGERS: Partial<
  Record<string, { kind: 'script_awaiting_approval' | 'video_awaiting_approval' | 'generation_failed' | 'content_published'; payload: (item: ContentItemRow) => Record<string, unknown> }>
> = {
  T04: { kind: 'script_awaiting_approval', payload: (item) => ({ contentItemId: item.id }) },
  T13: { kind: 'video_awaiting_approval', payload: (item) => ({ contentItemId: item.id }) },
  T12: { kind: 'generation_failed', payload: (item) => ({ contentItemId: item.id }) },
  T19: { kind: 'content_published', payload: (item) => ({ contentItemId: item.id }) },
};

/**
 * `content_request.requested_by` for the item's own request — the recipient
 * every content-item-shaped notification goes to (the portal user who asked
 * for the content in the first place). A raw query rather than a new
 * repository method: `tx` is already the transition's own transaction,
 * RLS-scoped to this tenant, and this is the only caller that needs it.
 */
async function resolveContentRequester(tx: TenantTransaction, requestId: string): Promise<string | null> {
  const result = await tx.client.query<{ requested_by: string }>(
    'SELECT requested_by FROM content_request WHERE id = $1',
    [requestId],
  );
  return result.rows[0]?.requested_by ?? null;
}

/**
 * `publication`'s metric dimension is `platform` (`observability.md` §3),
 * which lives on the channel (`social_connection.platform`), not on
 * `scheduled_publication` itself — the same join `T17`'s own connectivity
 * check implies but does not need to materialize.
 */
async function resolvePlatform(tx: TenantTransaction, channelId: string | null): Promise<string> {
  if (!channelId) return 'unknown';
  const result = await tx.client.query<{ platform: string }>(
    'SELECT platform FROM social_connection WHERE id = $1',
    [channelId],
  );
  return result.rows[0]?.platform ?? 'unknown';
}

/**
 * P16.01 AC-1/AC-2 — the `generation`, `ingestion`, `qa`, `usage`, `cost`
 * and `publication` metric domains (`observability.md` §3), emitted at the
 * one place every transition already passes through, exactly like
 * `NOTIFICATION_TRIGGERS` above. Each entry reads only `ctx`/`result`, never
 * a new query the transition itself did not already need — except the two
 * genuinely metric-only reads (`resolvePlatform`), which cost one SELECT on
 * the publication path only.
 */
const TRANSITION_METRICS: Partial<
  Record<string, (ctx: TransitionContext<unknown>, result: TransitionEffectResult, namespace: string) => Promise<void>>
> = {
  T08: async (ctx, _result, namespace) => {
    const tenantId = ctx.tx.tenantId;
    emitMetric('usage.reservation.held.count', 1, { tenantId }, { namespace });
    emitMetric('generation.attempt.started.count', 1, { tenantId, kind: 'voice' }, { namespace });
  },
  T09: async (ctx, _result, namespace) => {
    emitMetric('generation.attempt.started.count', 1, { tenantId: ctx.tx.tenantId, kind: 'video' }, { namespace });
  },
  T11: async (ctx, result, namespace) => {
    const tenantId = ctx.tx.tenantId;
    const data = result.data as { amountMicros: string | null; provider?: string; usageCommitCreated: boolean | null } | undefined;
    emitMetric('generation.attempt.succeeded.count', 1, { tenantId, kind: 'video' }, { namespace });
    // `ctx.item` is the row as read *before* this effect applied T11 — its
    // `stateEnteredAt` is therefore when T10 moved the item to RENDERING,
    // i.e. submission time (observability.md §3 "duration").
    if (ctx.item) {
      emitMetric('generation.attempt.duration_ms', Date.now() - ctx.item.stateEnteredAt.getTime(), { tenantId, kind: 'video' }, { namespace });
    }
    if (data?.usageCommitCreated === true) {
      emitMetric('usage.commit.count', 1, { tenantId }, { namespace });
    } else if (data?.usageCommitCreated === false) {
      // `usage_commit_once` absorbed a repeat trigger/racer (ADR-0030) —
      // exactly the "usage commit constraint violation rate" alarm signal.
      emitMetric('usage.commit_violation.count', 1, {}, { namespace });
    }
    if (data?.amountMicros != null && data.provider) {
      const amount = Number(data.amountMicros);
      if (Number.isFinite(amount)) {
        emitMetric('cost.provider.amount_micros', amount, { provider: data.provider, costType: 'generation', tenantId, source: 'provider_api' }, { namespace });
      }
    }
  },
  T11a: async (ctx, _result, namespace) => {
    emitMetric('ingestion.succeeded.count', 1, { tenantId: ctx.tx.tenantId }, { namespace });
  },
  T11b: async (ctx, _result, namespace) => {
    emitMetric('ingestion.failed.count', 1, { tenantId: ctx.tx.tenantId }, { namespace });
  },
  T11c: async (ctx, _result, namespace) => {
    emitMetric('ingestion.retrying.count', 1, { tenantId: ctx.tx.tenantId }, { namespace });
  },
  T12: async (ctx, result, namespace) => {
    const tenantId = ctx.tx.tenantId;
    const input = ctx.input as { failureClass: string };
    const data = result.data as { released: boolean } | undefined;
    emitMetric('generation.attempt.failed.count', 1, { tenantId, kind: 'video', failureClass: input.failureClass }, { namespace });
    if (ctx.item) {
      emitMetric('generation.attempt.duration_ms', Date.now() - ctx.item.stateEnteredAt.getTime(), { tenantId, kind: 'video' }, { namespace });
    }
    if (data?.released) {
      emitMetric('usage.release.count', 1, { tenantId }, { namespace });
    }
  },
  T13: async (ctx, result, namespace) => {
    const tenantId = ctx.tx.tenantId;
    const data = result.data as { reviewerId: string } | undefined;
    emitMetric('qa.verdict.count', 1, { tenantId, verdict: 'pass' }, { namespace });
    if (data?.reviewerId) {
      emitMetric('qa.reviewer_throughput.count', 1, { tenantId, reviewerId: data.reviewerId }, { namespace });
    }
  },
  T14: async (ctx, result, namespace) => {
    const tenantId = ctx.tx.tenantId;
    const data = result.data as { reviewerId: string } | undefined;
    emitMetric('qa.verdict.count', 1, { tenantId, verdict: 'fail' }, { namespace });
    if (data?.reviewerId) {
      emitMetric('qa.reviewer_throughput.count', 1, { tenantId, reviewerId: data.reviewerId }, { namespace });
    }
  },
  T17: async (ctx, _result, namespace) => {
    const tenantId = ctx.tx.tenantId;
    const input = ctx.input as { channelId: string };
    const platform = await resolvePlatform(ctx.tx, input.channelId);
    emitMetric('publication.scheduled.count', 1, { tenantId, platform }, { namespace });
  },
  T19: async (ctx, result, namespace) => {
    const tenantId = ctx.tx.tenantId;
    const data = result.data as { channelId: string | null } | undefined;
    const platform = await resolvePlatform(ctx.tx, data?.channelId ?? null);
    emitMetric('publication.published.count', 1, { tenantId, platform }, { namespace });
  },
  T20: async (ctx, result, namespace) => {
    const tenantId = ctx.tx.tenantId;
    const input = ctx.input as { errorClass: string };
    const data = result.data as { channelId: string | null } | undefined;
    const platform = await resolvePlatform(ctx.tx, data?.channelId ?? null);
    emitMetric('publication.failed.count', 1, { tenantId, platform, errorClass: input.errorClass }, { namespace });
  },
};

function assertFromStateEligible(
  declaration: Pick<TransitionDeclaration<unknown>, 'id' | 'from'>,
  item: ContentItemRow | null,
): void {
  if (declaration.from === null) {
    // T01 — no existing item is expected or consulted.
    return;
  }
  if (!item) throw new TransitionStateMismatchError(declaration.id, null);
  if (declaration.from === 'any') return;
  if (!declaration.from.includes(item.state)) {
    throw new TransitionStateMismatchError(declaration.id, item.state);
  }
}
