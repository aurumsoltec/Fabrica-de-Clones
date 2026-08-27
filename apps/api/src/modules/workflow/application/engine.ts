import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { writeDomainEvent, withIdempotencyKey } from '@vyra/database';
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
  constructor(@Inject(WORKFLOW_UNIT_OF_WORK) private readonly uow: WorkflowUnitOfWorkWithTx) {}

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
