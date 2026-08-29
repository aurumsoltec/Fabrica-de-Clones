import { randomUUID } from 'node:crypto';
import { releaseUsage, type TenantTransaction } from '@vyra/database';
import type { ContentItemBlockedReason, ErrorCode } from '@vyra/contracts';
import { assertTransitionDeclarationComplete, fail, ok, type TransitionDeclaration } from './transition-types';

/**
 * T17-T23 — scheduling, publication and terminal states (P8.07). "channel
 * connected" (T17) and "token valid" (T18) are `social_connection` facts —
 * that table is P13's (out of scope here, `social-publishing`); both are
 * asserted booleans on the trigger input, the same stand-in shape T04/T05
 * use for a precondition whose real implementation belongs to a later epic.
 */

/** Every precondition failure below resolves to one of these — a typo'd code fails to compile. */
const CONNECTION_INVALID: ErrorCode = 'connection_invalid';
const VALIDATION_FAILED: ErrorCode = 'validation_failed';
const CONFLICT: ErrorCode = 'conflict';
const NOT_FOUND: ErrorCode = 'not_found';

export interface T17Input {
  channelId: string;
  scheduledFor: string;
  mode?: 'auto' | 'manual';
  channelConnected: boolean;
}

export interface T18Input {
  publicationId: string;
  tokenValid: boolean;
}

export interface T19Input {
  publicationId: string;
  externalPostId: string;
}

export interface T20Input {
  publicationId: string;
  errorClass: string;
}

export type T21Input = Record<string, never>;

export interface T22Input {
  reasonCode: Exclude<ContentItemBlockedReason, 'ingestion_failed' | 'script_revision_limit_exceeded'>;
}

export type T23Input = Record<string, never>;

async function releaseHeldReservationIfAny(tx: TenantTransaction, contentItemId: string, reasonCode: string): Promise<void> {
  const held = await tx.client.query<{ id: string; cycle_id: string }>(
    `SELECT id, cycle_id FROM usage_reservation WHERE tenant_id = $1 AND content_item_id = $2 AND status = 'held'`,
    [tx.tenantId, contentItemId],
  );
  const row = held.rows[0];
  if (!row) return; // Never touches a committed reservation — releaseUsage itself would refuse it (UsageCommitIsFinalError).
  await releaseUsage(tx, { reservationId: row.id, cycleId: row.cycle_id, reasonCode, createdBy: 'system' });
}

const T17: TransitionDeclaration<T17Input> = {
  id: 'T17',
  from: ['READY'],
  to: 'SCHEDULED',
  actor: (actor) =>
    actor.kind === 'user' && (actor.roles.includes('portal_user') || actor.roles.includes('PUBLISHER')),
  precondition: async (ctx) => {
    if (!ctx.input.channelConnected) return fail(CONNECTION_INVALID, 'channel is not connected');
    if (new Date(ctx.input.scheduledFor).getTime() <= Date.now()) {
      return fail(VALIDATION_FAILED, 'scheduledFor must be in the future');
    }
    const live = await ctx.repos.publication.findLiveByItemAndChannel(ctx.tx.tenantId, ctx.item!.id, ctx.input.channelId);
    if (live) return fail(CONFLICT, 'a live schedule already exists for this item and channel');
    return ok();
  },
  effect: async (ctx) => {
    const publication = await ctx.repos.publication.insert({
      id: randomUUID(),
      tenantId: ctx.tx.tenantId,
      contentItemId: ctx.item!.id,
      channelId: ctx.input.channelId,
      scheduledFor: new Date(ctx.input.scheduledFor),
      mode: ctx.input.mode ?? 'manual',
    });
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'SCHEDULED' });
    // P22.01/P22.09 AC-7 — an internal actor scheduling on a tenant's behalf
    // (PUBLISHER, via the Studio dispatcher) is exactly what the client-
    // scope banner gates; a portal user's own self-service schedule is not
    // "on behalf of" anyone and writes nothing here.
    if (ctx.actor.kind === 'user' && ctx.actor.type === 'internal') {
      await ctx.repos.audit.write({
        tenantId: ctx.tx.tenantId,
        actorUserId: ctx.actor.userId,
        actorType: 'internal',
        action: 'content_item.scheduled_on_behalf',
        subjectId: ctx.item!.id,
        correlationId: ctx.correlationId,
        metadata: { channelId: ctx.input.channelId, scheduledFor: ctx.input.scheduledFor, publicationId: publication.id },
      });
    }
    return { item, data: { publicationId: publication.id } };
  },
  events: (ctx, result) => [
    { type: 'PublicationScheduled', payload: { contentItemId: ctx.item!.id, publicationId: result.data!.publicationId, channelId: ctx.input.channelId, scheduledFor: ctx.input.scheduledFor } },
  ],
  retry: { kind: 'n/a' },
  compensation: { kind: 'action', description: 'cancel the schedule' },
  idempotencyKey: (input, item) => `${item!.id}+${input.channelId}`,
};

const T18: TransitionDeclaration<T18Input> = {
  id: 'T18',
  from: ['SCHEDULED'],
  to: 'PUBLISHING',
  actor: (actor) => actor.kind === 'system',
  precondition: async (ctx) => {
    const publication = await ctx.repos.publication.findById(ctx.tx.tenantId, ctx.input.publicationId);
    if (!publication) return fail(NOT_FOUND, 'scheduled publication not found');
    if (publication.scheduledFor.getTime() > Date.now()) return fail(CONFLICT, 'schedule is not yet due');
    if (!ctx.input.tokenValid) return fail(CONNECTION_INVALID, 'social connection token is not valid');
    return ok();
  },
  effect: async (ctx) => {
    await ctx.repos.publication.markPublishing(ctx.tx.tenantId, ctx.input.publicationId);
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'PUBLISHING' });
    return { item };
  },
  events: () => [],
  retry: { kind: 'n/a' },
  compensation: { kind: 'transition', to: 'SCHEDULED', description: 'revert to SCHEDULED' },
  idempotencyKey: (input) => input.publicationId,
};

const T19: TransitionDeclaration<T19Input> = {
  id: 'T19',
  from: ['PUBLISHING'],
  to: 'PUBLISHED',
  actor: (actor) => actor.kind === 'system',
  precondition: async (ctx) => {
    const publication = await ctx.repos.publication.findById(ctx.tx.tenantId, ctx.input.publicationId);
    if (!publication) return fail(NOT_FOUND, 'scheduled publication not found');
    return ok();
  },
  effect: async (ctx) => {
    await ctx.repos.publication.markPublished(ctx.tx.tenantId, ctx.input.publicationId, ctx.input.externalPostId);
    // "schedule metric windows" — P14 performance module (out of scope here).
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'PUBLISHED' });
    // P16.01 — the `publication` metric domain is dimensioned by platform
    // (`observability.md` §3), which lives on the channel, not the item.
    const publication = await ctx.repos.publication.findById(ctx.tx.tenantId, ctx.input.publicationId);
    return { item, data: { channelId: publication?.channelId ?? null } };
  },
  events: (ctx) => [
    { type: 'PublicationCompleted', payload: { contentItemId: ctx.item!.id, publicationId: ctx.input.publicationId, externalPostId: ctx.input.externalPostId } },
  ],
  retry: { kind: 'n/a' },
  compensation: { kind: 'n/a' },
  idempotencyKey: (input) => input.publicationId,
};

const T20: TransitionDeclaration<T20Input> = {
  id: 'T20',
  from: ['PUBLISHING'],
  to: 'FAILED',
  actor: (actor) => actor.kind === 'system',
  precondition: async (ctx) => {
    const publication = await ctx.repos.publication.findById(ctx.tx.tenantId, ctx.input.publicationId);
    if (!publication) return fail(NOT_FOUND, 'scheduled publication not found');
    return ok();
  },
  effect: async (ctx) => {
    await ctx.repos.publication.markFailed(ctx.tx.tenantId, ctx.input.publicationId, ctx.input.errorClass);
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'FAILED' });
    const publication = await ctx.repos.publication.findById(ctx.tx.tenantId, ctx.input.publicationId);
    return { item, data: { channelId: publication?.channelId ?? null } };
  },
  events: (ctx) => [
    { type: 'PublicationFailed', payload: { contentItemId: ctx.item!.id, publicationId: ctx.input.publicationId, errorClass: ctx.input.errorClass } },
  ],
  retry: { kind: 'fixed', maxAttempts: 3 },
  compensation: { kind: 'action', description: 'revert to READY on operator action' },
  idempotencyKey: (input) => input.publicationId,
};

const T21: TransitionDeclaration<T21Input> = {
  id: 'T21',
  from: 'any',
  to: 'CANCELLED',
  actor: (actor) =>
    (actor.kind === 'user' && (actor.roles.includes('portal_user') || actor.roles.includes('OPERATIONS_MANAGER'))),
  precondition: async (ctx) => (ctx.item!.state === 'PUBLISHED' ? fail(CONFLICT, 'a published item cannot be cancelled') : ok()),
  effect: async (ctx) => {
    await releaseHeldReservationIfAny(ctx.tx, ctx.item!.id, 'cancelled');
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'CANCELLED' });
    return { item };
  },
  events: () => [],
  retry: { kind: 'n/a' },
  compensation: { kind: 'n/a' },
  idempotencyKey: (_input, item) => `${item!.id}+cancel`,
};

const T22: TransitionDeclaration<T22Input> = {
  id: 'T22',
  from: 'any',
  to: 'BLOCKED',
  actor: (actor) => actor.kind === 'system',
  precondition: async () => ok(), // the caller (a guard elsewhere diverting here) has already established the cause.
  effect: async (ctx) => {
    // "release *held* reservations only — never reverse a commit."
    await releaseHeldReservationIfAny(ctx.tx, ctx.item!.id, ctx.input.reasonCode);
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, {
      state: 'BLOCKED',
      blockedReasonCode: ctx.input.reasonCode,
    });
    return { item };
  },
  // The causing event (ConsentRevoked, TwinRevoked, VoiceRevoked, ...) was
  // already emitted by the module that raised the cause; T22 emits no event
  // of its own — table's "Ev" column names those upstream events ("etc."),
  // not a new one.
  events: () => [],
  retry: { kind: 'n/a' },
  compensation: { kind: 'action', description: 'manual unblock only' },
  idempotencyKey: (_input, item) => `${item!.id}+block`,
};

export interface BuildT23Options {
  /** Retention window before a PUBLISHED item may archive — configuration (FF-13). */
  retentionDays: number;
}

function buildT23(options: BuildT23Options): TransitionDeclaration<T23Input> {
  return {
    id: 'T23',
    from: ['PUBLISHED'],
    to: 'ARCHIVED',
    actor: (actor) => actor.kind === 'system' || (actor.kind === 'user' && actor.roles.includes('OPERATIONS_MANAGER')),
    precondition: async (ctx) => {
      const elapsedMs = Date.now() - ctx.item!.stateEnteredAt.getTime();
      const retentionMs = options.retentionDays * 24 * 60 * 60 * 1000;
      if (elapsedMs < retentionMs) return fail(CONFLICT, `retention window (${options.retentionDays}d) has not elapsed`);
      return ok();
    },
    effect: async (ctx) => {
      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'ARCHIVED' });
      return { item };
    },
    events: () => [],
    retry: { kind: 'n/a' },
    compensation: { kind: 'n/a' },
    idempotencyKey: (_input, item) => `${item!.id}+archive`,
  };
}

export type BuildT17ToT23Options = BuildT23Options;

export function buildT17ToT23(options: BuildT17ToT23Options): TransitionDeclaration<unknown>[] {
  return [
    assertTransitionDeclarationComplete(T17),
    assertTransitionDeclarationComplete(T18),
    assertTransitionDeclarationComplete(T19),
    assertTransitionDeclarationComplete(T20),
    assertTransitionDeclarationComplete(T21),
    assertTransitionDeclarationComplete(T22),
    assertTransitionDeclarationComplete(buildT23(options)),
  ] as TransitionDeclaration<unknown>[];
}
