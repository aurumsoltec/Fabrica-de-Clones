import { randomUUID } from 'node:crypto';
import type { ErrorCode } from '@vyra/contracts';
import { videoApprovalActorAllowed } from './approval-actor';
import { assertTransitionDeclarationComplete, fail, ok, type TransitionDeclaration } from './transition-types';

/**
 * T13-T16 — QA and approval (P8.06). §2.5's two distinct gates: VYRA QA
 * (T13/T14, `QA_REVIEWER` only, `HUMAN_REQUIRED` — ADR-0033) and client
 * acceptance (T15/T16, portal user or system-when-AUTO — P8.09). Only
 * `VIDEO_REVIEW`'s single entry, T13, ever writes a `qa_record`, so the
 * state machine's own topology already makes "no path to READY without a
 * passing T13" structural; T15's precondition still re-checks a passing
 * record explicitly (AC-4), as defence in depth against a future edge added
 * carelessly to this catalog.
 */

/** Every precondition failure below resolves to one of these — a typo'd code fails to compile. */
const CONFLICT: ErrorCode = 'conflict';
const VALIDATION_FAILED: ErrorCode = 'validation_failed';
const STATE_TRANSITION_NOT_ALLOWED: ErrorCode = 'state_transition_not_allowed';

export interface T13Input {
  attemptId: string;
  findings?: Record<string, unknown>;
}

export interface T14Input {
  attemptId: string;
  reason: string;
  /** ADR-0037 (P22.06 AC-4/AC-5) — timestamp marks travel with the QA record on a fail verdict too, not only pass. */
  marks?: unknown;
}

export interface T15Input {
  attemptId: string;
}

export interface T16Input {
  attemptId: string;
  reason: string;
}

const T13: TransitionDeclaration<T13Input> = {
  id: 'T13',
  from: ['QA'],
  to: 'VIDEO_REVIEW',
  actor: (actor) => actor.kind === 'user' && actor.roles.includes('QA_REVIEWER'),
  precondition: async (ctx) => {
    const existing = await ctx.repos.generation.findQaRecordByAttempt(ctx.tx.tenantId, ctx.input.attemptId);
    if (existing && existing.verdict === 'fail') {
      return fail(CONFLICT, 'this attempt already has a recorded fail verdict');
    }
    return ok();
  },
  effect: async (ctx) => {
    const reviewerId = ctx.actor.kind === 'user' ? ctx.actor.userId : 'system';
    const record = await ctx.repos.generation.insertQaRecord({
      id: randomUUID(),
      tenantId: ctx.tx.tenantId,
      contentItemId: ctx.item!.id,
      attemptId: ctx.input.attemptId,
      reviewerId,
      verdict: 'pass',
      findings: ctx.input.findings ?? {},
    });
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'VIDEO_REVIEW' });
    // api-contracts.md §4 — every Studio (internal-role) mutation writes an
    // audit record; T13/T14 are QA_REVIEWER-only Studio actions (P12.02).
    if (ctx.actor.kind === 'user') {
      await ctx.repos.audit.write({
        tenantId: ctx.tx.tenantId, actorUserId: ctx.actor.userId, actorType: 'internal',
        action: 'qa.pass', subjectId: ctx.item!.id, correlationId: ctx.correlationId,
        metadata: { attemptId: ctx.input.attemptId },
      });
    }
    return { item, data: { reviewerId: record.reviewerId } };
  },
  events: (ctx, result) => [
    { type: 'QAPassed', payload: { contentItemId: ctx.item!.id, attemptId: ctx.input.attemptId, reviewerId: result.data!.reviewerId } },
  ],
  retry: { kind: 'n/a' },
  compensation: { kind: 'transition', to: 'QA', description: 'revert to QA' },
  idempotencyKey: (input) => `${input.attemptId}+qa`,
};

const T14: TransitionDeclaration<T14Input> = {
  id: 'T14',
  from: ['QA'],
  to: 'REVISION_REQUESTED',
  actor: (actor) => actor.kind === 'user' && actor.roles.includes('QA_REVIEWER'),
  precondition: async (ctx) => (ctx.input.reason.trim().length > 0 ? ok() : fail(VALIDATION_FAILED, 'reason is required')),
  effect: async (ctx) => {
    const reviewerId = ctx.actor.kind === 'user' ? ctx.actor.userId : 'system';
    await ctx.repos.generation.insertQaRecord({
      id: randomUUID(),
      tenantId: ctx.tx.tenantId,
      contentItemId: ctx.item!.id,
      attemptId: ctx.input.attemptId,
      reviewerId,
      verdict: 'fail',
      findings: ctx.input.marks !== undefined ? { reason: ctx.input.reason, marks: ctx.input.marks } : { reason: ctx.input.reason },
    });
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'REVISION_REQUESTED' });
    if (ctx.actor.kind === 'user') {
      await ctx.repos.audit.write({
        tenantId: ctx.tx.tenantId, actorUserId: ctx.actor.userId, actorType: 'internal',
        action: 'qa.fail', subjectId: ctx.item!.id, correlationId: ctx.correlationId,
        metadata: { attemptId: ctx.input.attemptId, reason: ctx.input.reason },
      });
    }
    return { item, data: { reviewerId } };
  },
  events: (ctx, result) => [
    { type: 'QAFailed', payload: { contentItemId: ctx.item!.id, attemptId: ctx.input.attemptId, reviewerId: result.data!.reviewerId as string, reason: ctx.input.reason } },
  ],
  retry: { kind: 'n/a' },
  compensation: { kind: 'n/a' },
  idempotencyKey: (input) => `${input.attemptId}+qafail`,
};

const T15: TransitionDeclaration<T15Input> = {
  id: 'T15',
  from: ['VIDEO_REVIEW'],
  to: 'READY',
  // "portal user; or system when policy = AUTO" (P8.09).
  actor: (actor, ctx) => videoApprovalActorAllowed(actor, ctx.tx),
  precondition: async (ctx) => {
    if (!ctx.item!.mediaAssetId) return fail(CONFLICT, 'video asset is not present');
    // AC-4 — no path allows T15 to fire without T13 having occurred,
    // regardless of tenant policy: re-verified explicitly, not only implied
    // by VIDEO_REVIEW being reachable solely through T13.
    const qa = await ctx.repos.generation.findQaRecordByAttempt(ctx.tx.tenantId, ctx.input.attemptId);
    if (!qa || qa.verdict !== 'pass') {
      return fail(STATE_TRANSITION_NOT_ALLOWED, 'no passing human QA verdict (T13) exists for this attempt');
    }
    return ok();
  },
  effect: async (ctx) => {
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'READY' });
    return { item };
  },
  events: (ctx) => [
    { type: 'VideoApproved', payload: { contentItemId: ctx.item!.id, approvedBy: ctx.actor.kind === 'system' ? 'system' : 'portal_user' } },
  ],
  retry: { kind: 'n/a' },
  compensation: { kind: 'transition', to: 'VIDEO_REVIEW', description: 'revert to VIDEO_REVIEW' },
  idempotencyKey: (input) => `${input.attemptId}+approve`,
};

const T16: TransitionDeclaration<T16Input> = {
  id: 'T16',
  from: ['VIDEO_REVIEW'],
  to: 'REVISION_REQUESTED',
  actor: (actor) => actor.kind === 'user' && actor.roles.includes('portal_user'),
  precondition: async (ctx) => (ctx.input.reason.trim().length > 0 ? ok() : fail(VALIDATION_FAILED, 'reason is required')),
  effect: async (ctx) => {
    const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'REVISION_REQUESTED' });
    return { item };
  },
  events: (ctx) => [{ type: 'VideoRejected', payload: { contentItemId: ctx.item!.id, reason: ctx.input.reason } }],
  retry: { kind: 'n/a' },
  compensation: { kind: 'n/a' },
  idempotencyKey: (input) => `${input.attemptId}+reject`,
};

export function buildT13ToT16(): TransitionDeclaration<unknown>[] {
  return [
    assertTransitionDeclarationComplete(T13),
    assertTransitionDeclarationComplete(T14),
    assertTransitionDeclarationComplete(T15),
    assertTransitionDeclarationComplete(T16),
  ] as TransitionDeclaration<unknown>[];
}
