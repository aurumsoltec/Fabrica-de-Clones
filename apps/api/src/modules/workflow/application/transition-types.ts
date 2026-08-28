import type { ContentItemState, DomainEventName, ErrorCode } from '@vyra/contracts';
import type { TenantTransaction } from '@vyra/database';
import type { TransitionActor } from '../domain/actor';
import type { ContentItemRow } from '../domain/content-item';
import type { WorkflowRepositories, WorkflowUnitOfWork } from '../domain/ports';

/**
 * The engine (`engine.ts`) needs the raw `TenantTransaction` itself — not
 * only the repositories — for `withIdempotencyKey` (P7.05) and
 * `writeDomainEvent` (P7.01), both of which take `tx` directly. This extends
 * the pure domain `WorkflowUnitOfWork` (`run` only) rather than living on it,
 * since `TenantTransaction` is a `@vyra/database` type and `domain/` may not
 * import that package (FF-04's `domain-is-pure` check) — `PgWorkflowUnitOfWork`
 * (`infrastructure/`) implements both; the engine injects the same
 * `WORKFLOW_UNIT_OF_WORK` token, typed at this richer shape.
 */
export interface WorkflowUnitOfWorkWithTx extends WorkflowUnitOfWork {
  runWithTx<T>(
    tenantId: string,
    fn: (tx: TenantTransaction, repos: WorkflowRepositories) => Promise<T>,
  ): Promise<T>;
}

/**
 * The transition engine's core structural contract — `workflows-state-machines.md`
 * §1, FR-WF04 (P8.03 AC-1): "Every transition defines authorized actor,
 * preconditions, effects, emitted events, retry policy, compensation and
 * idempotency." All seven are non-optional properties of
 * `TransitionDeclaration`, so a literal that omits one **fails to compile**
 * when assigned to this type — the structural guarantee AC-1 asks for.
 * `assertTransitionDeclarationComplete` (below) adds a runtime check on top,
 * for the "or fails a schema check" half of the same AC and as a backstop
 * against an `as` cast defeating the compile-time guarantee.
 */

export interface PreconditionOk {
  readonly ok: true;
}

export interface PreconditionFailure {
  readonly ok: false;
  /** A stable code from `api-contracts.md` §1.1 (P8.08 AC-3) — never a generic denial. */
  readonly code: ErrorCode;
  readonly reason: string;
}

export type PreconditionResult = PreconditionOk | PreconditionFailure;

export const ok = (): PreconditionOk => ({ ok: true });
export const fail = (code: ErrorCode, reason: string): PreconditionFailure => ({ ok: false, code, reason });

export interface EventToEmit {
  readonly type: DomainEventName;
  readonly payload: Record<string, unknown>;
}

/** `workflows-state-machines.md` §2.2's "R" column, and §5's per-class policy. */
export type RetryPolicy =
  | { readonly kind: 'n/a' }
  | { readonly kind: 'manual-only' }
  | { readonly kind: 'fixed'; readonly maxAttempts: number }
  | { readonly kind: 'exponential-backoff'; readonly maxAttempts: number; readonly baseMs: number }
  | {
      readonly kind: 'jittered-backoff';
      readonly maxAttempts: number;
      readonly baseMs: number;
      readonly capMs: number;
    };

/** `workflows-state-machines.md` §2.2's "C" column. */
export type CompensationPolicy =
  | { readonly kind: 'none'; readonly reason: string }
  | { readonly kind: 'n/a' }
  | { readonly kind: 'transition'; readonly to: ContentItemState; readonly description: string }
  | { readonly kind: 'action'; readonly description: string };

export interface TransitionContext<TInput> {
  readonly tx: TenantTransaction;
  /** The same repositories `WorkflowUnitOfWork.run`/`runWithTx` build — an effect never instantiates a `Pg*` repository itself (application/ may not import infrastructure/). */
  readonly repos: WorkflowRepositories;
  readonly actor: TransitionActor;
  readonly input: TInput;
  /** `null` only for a transition with `from: null` (T01 — the item does not exist yet). */
  readonly item: ContentItemRow | null;
  readonly correlationId: string;
  readonly causationId: string | null;
}

export interface TransitionEffectResult {
  /** The item row after the effect — reflects `to` when this transition writes `content_item.state`. */
  readonly item: ContentItemRow;
  /** Extra data an event builder needs beyond the item row (e.g. an inserted script's id). */
  readonly data?: Record<string, unknown>;
}

export interface TransitionDeclaration<TInput = unknown> {
  /** `T01`..`T23`, including `T11a`/`T11b`/`T11c`. */
  readonly id: string;
  /** `null` only for T01. `'any'` for T21/T22, which apply from every non-terminal state. */
  readonly from: readonly ContentItemState[] | 'any' | null;
  readonly to: ContentItemState;
  /**
   * The "A" column. Evaluated before `precondition` (AC-2). Takes the same
   * `tx`/`repos` a precondition gets — some actor rules are policy-dependent
   * (T05/T15: "portal user; or system when policy = AUTO"), which needs a
   * read, not only the trigger's own input.
   */
  readonly actor: (
    actor: TransitionActor,
    ctx: {
      readonly tx: TenantTransaction;
      readonly repos: WorkflowRepositories;
      readonly item: ContentItemRow | null;
      readonly input: TInput;
    },
  ) => boolean | Promise<boolean>;
  /** The "P" column. Evaluated after `actor`, before `effect` (AC-2). */
  readonly precondition: (ctx: TransitionContext<TInput>) => Promise<PreconditionResult>;
  /** The "E" column. Runs in the same transaction as the state write (AC-3). */
  readonly effect: (ctx: TransitionContext<TInput>) => Promise<TransitionEffectResult>;
  /** The "Ev" column. */
  readonly events: (
    ctx: TransitionContext<TInput>,
    result: TransitionEffectResult,
  ) => readonly EventToEmit[];
  /** The "R" column. */
  readonly retry: RetryPolicy;
  /** The "C" column. */
  readonly compensation: CompensationPolicy;
  /** The "I" column. Computed from the trigger input, not a fixed string. */
  readonly idempotencyKey: (input: TInput, item: ContentItemRow | null) => string;
}

const REQUIRED_FIELDS = [
  'id', 'from', 'to', 'actor', 'precondition', 'effect', 'events', 'retry', 'compensation', 'idempotencyKey',
] as const;

export class IncompleteTransitionDeclarationError extends Error {
  constructor(id: string, missing: readonly string[]) {
    super(
      `Transition "${id}" is missing required field(s): ${missing.join(', ')}. FR-WF04 requires ` +
        `every transition to declare actor, preconditions, effects, emitted events, retry policy, ` +
        `compensation and idempotency.`,
    );
    this.name = 'IncompleteTransitionDeclarationError';
  }
}

/**
 * Runtime backstop for AC-1's "or fails a schema check": TypeScript already
 * rejects an incomplete literal at compile time, but a value built via
 * `Object.assign`/spread/`as` could defeat that. Called once per declaration
 * at catalog-build time (`transitions/index.ts`), so an incomplete transition
 * fails at process start, not on first trigger.
 */
export function assertTransitionDeclarationComplete<TInput>(
  declaration: TransitionDeclaration<TInput>,
): TransitionDeclaration<TInput> {
  const missing = REQUIRED_FIELDS.filter((field) => declaration[field] === undefined);
  if (missing.length > 0) throw new IncompleteTransitionDeclarationError(declaration.id, missing);
  return declaration;
}
