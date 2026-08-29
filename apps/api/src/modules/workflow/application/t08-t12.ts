import { createHash, randomUUID } from 'node:crypto';
import {
  commitUsage,
  getActiveBillingCycle,
  getEntitlement,
  getPlanById,
  getSubscription,
  getUsageBalance,
  isSubscriptionActiveState,
  recordTenantProviderCost,
  releaseUsage,
  reserveUsage,
  type TenantTransaction,
} from '@vyra/database';
import type { ErrorCode } from '@vyra/contracts';
import { WorkflowGuards } from './guards';
import { assertTransitionDeclarationComplete, fail, ok, type TransitionDeclaration } from './transition-types';

/**
 * T08-T12 — generation and ingestion (P8.05). The consumption rule
 * (`workflows-state-machines.md` §2.4): T08 reserves, T11 commits (final,
 * no compensation — ADR-0034), T12 releases. Nothing here calls a real
 * provider (NG1) — attempts are created and their outcome is asserted by the
 * caller (a future P11 adapter, or a test fixture standing in for one), the
 * same boundary `provider-architecture.md`'s "attempts vs. execution" draws.
 */

/** Every precondition failure below resolves to one of these — a typo'd code fails to compile. */
const ENTITLEMENT_EXHAUSTED: ErrorCode = 'entitlement_exhausted';
const NOT_FOUND: ErrorCode = 'not_found';
const CONFLICT: ErrorCode = 'conflict';
const STATE_TRANSITION_NOT_ALLOWED: ErrorCode = 'state_transition_not_allowed';

export interface T08Input {
  scriptVersionId: string;
  voiceCloneId: string;
  identityOwnerId: string;
  requestedUse: string;
  estimatedDurationSeconds: number;
  params: Record<string, unknown>;
}

export interface T09Input {
  voiceAttemptId: string;
}

export interface T10Input {
  videoAttemptId: string;
  engine: string;
  identityOwnerId: string;
  requestedUse: string;
}

export interface T11Input {
  attemptId: string;
  producedDurationSeconds: number;
  providerAssetRef: string;
  provider: string;
  cost: { amountMicros: bigint; currency: string } | { costUnavailableReason: string; currency: string };
}

export interface T11aInput {
  attemptId: string;
  s3Key: string;
  bytes: number;
  checksum: string;
  durationSeconds: number | null;
}

export interface T11bInput {
  attemptId: string;
  error: string;
}

export interface T11cInput {
  attemptId: string;
}

export interface T12Input {
  attemptId: string;
  failureClass: string;
}

async function findHeldReservation(tx: TenantTransaction, contentItemId: string): Promise<string | null> {
  const result = await tx.client.query<{ id: string }>(
    `SELECT id FROM usage_reservation WHERE tenant_id = $1 AND content_item_id = $2 AND status = 'held'`,
    [tx.tenantId, contentItemId],
  );
  return result.rows[0]?.id ?? null;
}

/**
 * `usage-ledger.md` §4 — "minimumBillableSeconds defaults to 60 and is
 * configuration per plan, not a constant." Used only as the fallback when a
 * tenant's plan cannot be resolved (P11.08 AC-3) — every real path resolves
 * the tenant's own plan via `resolveMinimumBillableSeconds`.
 */
const DEFAULT_MINIMUM_BILLABLE_SECONDS = 60;

/** P11.08 AC-3 — the plan's `minimum_billable_seconds`, never a literal at the reserve/commit call site. */
async function resolveMinimumBillableSeconds(tx: TenantTransaction): Promise<number> {
  const result = await tx.client.query<{ id: string }>(
    'SELECT id FROM subscription WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1',
    [tx.tenantId],
  );
  const subscriptionId = result.rows[0]?.id;
  if (!subscriptionId) return DEFAULT_MINIMUM_BILLABLE_SECONDS;
  const subscription = await getSubscription(tx, subscriptionId);
  if (!subscription) return DEFAULT_MINIMUM_BILLABLE_SECONDS;
  const plan = await getPlanById(tx.client, subscription.planId);
  return plan?.minimumBillableSeconds ?? DEFAULT_MINIMUM_BILLABLE_SECONDS;
}

async function findActiveCycleId(tx: TenantTransaction): Promise<string | null> {
  const result = await tx.client.query<{ id: string }>(
    'SELECT id FROM subscription WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1',
    [tx.tenantId],
  );
  const subscriptionId = result.rows[0]?.id;
  if (!subscriptionId) return null;
  const subscription = await getSubscription(tx, subscriptionId);
  if (!subscription || !isSubscriptionActiveState(subscription)) return null;
  const cycle = await getActiveBillingCycle(tx, subscriptionId);
  return cycle?.id ?? null;
}

export interface BuildT08ToT12Options {
  guards: WorkflowGuards;
  /** Ingestion retry budget (T11a/T11b) — configuration, never a literal (FF-13). */
  ingestionRetryBudget: number;
}

export function buildT08ToT12(options: BuildT08ToT12Options): TransitionDeclaration<unknown>[] {
  const { guards } = options;

  const t08: TransitionDeclaration<T08Input> = {
    id: 'T08',
    from: ['SCRIPT_APPROVED'],
    to: 'VOICE_GENERATION',
    actor: (actor) => actor.kind === 'system',
    precondition: async (ctx) => {
      const voiceReady = await guards.checkVoiceCloneReady(ctx.tx.tenantId);
      if (!voiceReady.ok) return voiceReady;
      // G-1 — consent re-checked immediately before provider submission.
      const consent = await guards.checkConsent(ctx.tx.tenantId, ctx.input.identityOwnerId, 'voice', ctx.input.requestedUse);
      if (!consent.ok) return consent;

      const cycleId = await findActiveCycleId(ctx.tx);
      if (!cycleId) return fail(ENTITLEMENT_EXHAUSTED, 'no active subscription/billing cycle');
      const entitlement = await getEntitlement(ctx.tx, cycleId);
      if (!entitlement) return fail(ENTITLEMENT_EXHAUSTED, 'entitlement not yet derived for this cycle');
      const balance = await getUsageBalance(ctx.tx, cycleId);
      if (!balance || balance.remainingSeconds < ctx.input.estimatedDurationSeconds) {
        return fail(ENTITLEMENT_EXHAUSTED, 'insufficient remaining capacity');
      }

      // G-2 — the reservation itself, written here so precondition failure and the
      // reservation write are atomic: a subsequent precondition re-evaluation (a
      // replay under the same idempotency key) observes the same held row.
      await reserveUsage(ctx.tx, {
        cycleId,
        contentItemId: ctx.item!.id,
        estimatedDurationSeconds: ctx.input.estimatedDurationSeconds,
        minimumBillableSeconds: await resolveMinimumBillableSeconds(ctx.tx),
        createdBy: ctx.actor.kind === 'user' ? ctx.actor.userId : 'system',
      });
      return ok();
    },
    effect: async (ctx) => {
      const reservationId = await findHeldReservation(ctx.tx, ctx.item!.id);
      if (!reservationId) throw new Error('T08 effect: no held reservation found after precondition reserved one');

      const attemptNumber = (await ctx.repos.generation.countGenerationAttempts(ctx.tx.tenantId, ctx.item!.id, 'voice')) + 1;
      const idempotencyKey = createHash('sha256')
        .update(`${ctx.input.scriptVersionId}${ctx.input.voiceCloneId}${JSON.stringify(ctx.input.params)}`)
        .digest('hex');
      const attempt = await ctx.repos.generation.insertGenerationAttempt({
        id: randomUUID(),
        tenantId: ctx.tx.tenantId,
        contentItemId: ctx.item!.id,
        attemptNumber,
        kind: 'voice',
        idempotencyKey,
        // P22.03 AC-5 — provenance only: never read by any precondition/guard,
        // never touches billing, idempotency or the no-auto-rerender guarantee.
        scriptVersionId: ctx.input.scriptVersionId,
      });
      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'VOICE_GENERATION' });
      return { item, data: { reservationId, attemptId: attempt.id } };
    },
    events: (ctx, result) => [
      { type: 'UsageReserved', payload: { contentItemId: ctx.item!.id, reservationId: result.data!.reservationId, seconds: ctx.input.estimatedDurationSeconds } },
    ],
    retry: { kind: 'n/a' },
    compensation: { kind: 'action', description: 'release the reservation (T08 creates no attempt if the reservation itself fails)' },
    idempotencyKey: (input) =>
      createHash('sha256').update(`${input.scriptVersionId}${input.voiceCloneId}${JSON.stringify(input.params)}`).digest('hex'),
  };

  const t09: TransitionDeclaration<T09Input> = {
    id: 'T09',
    from: ['VOICE_GENERATION'],
    to: 'RENDER_QUEUED',
    actor: (actor) => actor.kind === 'system',
    precondition: async (ctx) => {
      const attempt = await ctx.repos.generation.findGenerationAttempt(ctx.tx.tenantId, ctx.input.voiceAttemptId);
      if (!attempt || attempt.kind !== 'voice') return fail(NOT_FOUND, 'voice attempt not found');
      // "audio asset ingested to S3" — the voice attempt reports a completed,
      // asset-referenced generation (P8 has no separate audio-ingestion
      // sub-machine; the video path's INGESTING/T11a is what §2.1 names).
      if (attempt.status !== 'completed' || !attempt.providerAssetRef) {
        return fail(CONFLICT, 'voice attempt has no ingested audio asset yet');
      }
      return ok();
    },
    effect: async (ctx) => {
      const attemptNumber = (await ctx.repos.generation.countGenerationAttempts(ctx.tx.tenantId, ctx.item!.id, 'video')) + 1;
      // P22.03 AC-5 — the video attempt has no script version of its own in
      // its input (it derives from the completed voice attempt, per the
      // precondition above); carrying the voice attempt's own scriptVersionId
      // forward keeps the same provenance traceable one hop later, never a
      // second, independent fact about which version drove generation.
      const voiceAttempt = await ctx.repos.generation.findGenerationAttempt(ctx.tx.tenantId, ctx.input.voiceAttemptId);
      const attempt = await ctx.repos.generation.insertGenerationAttempt({
        id: randomUUID(),
        tenantId: ctx.tx.tenantId,
        contentItemId: ctx.item!.id,
        attemptNumber,
        kind: 'video',
        idempotencyKey: ctx.input.voiceAttemptId, // "I: attemptId" — the triggering (voice) attempt.
        scriptVersionId: voiceAttempt?.scriptVersionId ?? null,
      });
      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'RENDER_QUEUED' });
      return { item, data: { videoAttemptId: attempt.id } };
    },
    events: (ctx) => [{ type: 'VoiceGenerated', payload: { contentItemId: ctx.item!.id, attemptId: ctx.input.voiceAttemptId } }],
    retry: { kind: 'fixed', maxAttempts: 3 },
    compensation: { kind: 'transition', to: 'FAILED', description: 'release reservation, move to FAILED' },
    idempotencyKey: (input) => input.voiceAttemptId,
  };

  const t10: TransitionDeclaration<T10Input> = {
    id: 'T10',
    from: ['RENDER_QUEUED'],
    to: 'RENDERING',
    actor: (actor) => actor.kind === 'system',
    precondition: async (ctx) => {
      // G-3 — capability guard, reads the stored snapshot; Avatar V is never assumed.
      const capability = await guards.checkCapability(ctx.tx.tenantId, ctx.input.engine);
      if (!capability.ok) return capability;
      // G-1 — consent re-checked immediately before provider submission.
      return guards.checkConsent(ctx.tx.tenantId, ctx.input.identityOwnerId, 'video', ctx.input.requestedUse);
    },
    effect: async (ctx) => {
      const providerJobId = randomUUID(); // stand-in for the provider's own job id (P11 supplies the real one).
      await ctx.repos.generation.markGenerationAttemptSubmitted(ctx.tx.tenantId, ctx.input.videoAttemptId, providerJobId);
      const renderJob = await ctx.repos.generation.insertRenderJob({
        id: randomUUID(),
        tenantId: ctx.tx.tenantId,
        attemptId: ctx.input.videoAttemptId,
        providerRef: { vendor: 'mock', externalId: providerJobId },
        engine: ctx.input.engine,
      });
      // `content_item.current_render_job_id` FKs to render_job, not to the
      // generation_attempt it was submitted from — a distinct id.
      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, {
        state: 'RENDERING',
        currentRenderJobId: renderJob.id,
      });
      return { item, data: { providerJobId } };
    },
    events: (ctx, result) => [
      { type: 'RenderRequested', payload: { contentItemId: ctx.item!.id, attemptId: ctx.input.videoAttemptId, providerJobId: result.data!.providerJobId } },
    ],
    retry: { kind: 'jittered-backoff', maxAttempts: 5, baseMs: 2000, capMs: 60_000 },
    compensation: { kind: 'action', description: 'release the reservation' },
    idempotencyKey: (input) => createHash('sha256').update(input.videoAttemptId).digest('hex'),
  };

  const t11: TransitionDeclaration<T11Input> = {
    id: 'T11',
    from: ['RENDERING'],
    to: 'INGESTING',
    actor: (actor) => actor.kind === 'system',
    precondition: async (ctx) => {
      const attempt = await ctx.repos.generation.findGenerationAttempt(ctx.tx.tenantId, ctx.input.attemptId);
      if (!attempt) return fail(NOT_FOUND, 'generation attempt not found');
      if (attempt.status === 'completed') return ok(); // replay — idempotency key handles the no-op.
      if (attempt.status !== 'submitted') return fail(CONFLICT, `attempt is ${attempt.status}, not submitted`);
      return ok();
    },
    effect: async (ctx) => {
      const attempt = await ctx.repos.generation.markGenerationAttemptCompleted(ctx.tx.tenantId, ctx.input.attemptId, {
        producedDurationSeconds: ctx.input.producedDurationSeconds,
        providerAssetRef: ctx.input.providerAssetRef,
      });

      const reservationId = await findHeldReservation(ctx.tx, ctx.item!.id);
      const cycleId = (await findActiveCycleId(ctx.tx)) ?? (await currentReservationCycle(ctx.tx, reservationId));
      // P16.01 AC-1 — `created` distinguishes a fresh commit from the
      // `usage_commit_once` unique index absorbing a repeat trigger/racer
      // (ADR-0030); `observability.md` §4's "usage commit constraint
      // violation rate" alarm is exactly `created === false`.
      let usageCommitCreated: boolean | null = null;
      if (reservationId && cycleId) {
        const commitResult = await commitReservedUsage(ctx.tx, {
          reservationId,
          generationAttemptId: attempt.id,
          cycleId,
          producedDurationSeconds: ctx.input.producedDurationSeconds,
          createdBy: 'system',
        });
        usageCommitCreated = commitResult.created;
      }

      const costInput =
        'amountMicros' in ctx.input.cost
          ? {
              provider: ctx.input.provider,
              costType: 'generation',
              providerRef: ctx.input.providerAssetRef,
              generationAttemptId: attempt.id,
              amountMicros: ctx.input.cost.amountMicros,
              currency: ctx.input.cost.currency,
              source: 'provider_api' as const,
            }
          : {
              provider: ctx.input.provider,
              costType: 'generation',
              providerRef: ctx.input.providerAssetRef,
              generationAttemptId: attempt.id,
              currency: ctx.input.cost.currency,
              source: 'provider_api' as const,
              costUnavailableReason: ctx.input.cost.costUnavailableReason,
            };
      const cost = await recordTenantProviderCost(ctx.tx, costInput);

      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'INGESTING' });
      // A domain event payload is JSON (writeDomainEvent stringifies it) —
      // a raw `bigint` (what `recordTenantProviderCost` returns) throws
      // there, so it is carried through as a decimal string instead.
      return {
        item,
        data: {
          reservationId,
          amountMicros: cost.entry.amountMicros?.toString() ?? null,
          currency: cost.entry.currency,
          provider: ctx.input.provider,
          usageCommitCreated,
        },
      };
    },
    events: (ctx, result) => [
      { type: 'RenderCompleted', payload: { contentItemId: ctx.item!.id, attemptId: ctx.input.attemptId, producedDurationSeconds: ctx.input.producedDurationSeconds } },
      { type: 'UsageCommitted', payload: { generationAttemptId: ctx.input.attemptId, seconds: ctx.input.producedDurationSeconds } },
      { type: 'ProviderCostRecorded', payload: { generationAttemptId: ctx.input.attemptId, provider: ctx.input.provider, amountMicros: result.data!.amountMicros, currency: result.data!.currency } },
    ],
    retry: { kind: 'n/a' },
    compensation: { kind: 'none', reason: 'usage commit is final once written (ADR-0034) — no compensation path exists' },
    idempotencyKey: (input) => input.attemptId,
  };

  const t11a: TransitionDeclaration<T11aInput> = {
    id: 'T11a',
    from: ['INGESTING'],
    to: 'QA',
    actor: (actor) => actor.kind === 'system',
    precondition: async (ctx) => {
      const attempt = await ctx.repos.generation.findGenerationAttempt(ctx.tx.tenantId, ctx.input.attemptId);
      if (!attempt || attempt.status !== 'completed') return fail(CONFLICT, 'attempt is not a completed billable generation');
      // "asset copied into VYRA-owned S3 and checksum verified" — asserted by the caller (P11's ingestion worker).
      return ok();
    },
    effect: async (ctx) => {
      const media = await ctx.repos.generation.insertMediaAsset({
        id: randomUUID(),
        tenantId: ctx.tx.tenantId,
        kind: 'video',
        s3Key: ctx.input.s3Key,
        bytes: ctx.input.bytes,
        checksum: ctx.input.checksum,
        durationSeconds: ctx.input.durationSeconds,
      });
      let ingestion = await ctx.repos.generation.findAssetIngestionByAttempt(ctx.tx.tenantId, ctx.input.attemptId);
      if (!ingestion) {
        ingestion = await ctx.repos.generation.insertAssetIngestion({
          id: randomUUID(),
          tenantId: ctx.tx.tenantId,
          attemptId: ctx.input.attemptId,
          providerAssetRef: (await ctx.repos.generation.findGenerationAttempt(ctx.tx.tenantId, ctx.input.attemptId))!.providerAssetRef ?? '',
        });
      }
      await ctx.repos.generation.markAssetIngestionSucceeded(ctx.tx.tenantId, ingestion.id, media.id);
      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, {
        state: 'QA',
        mediaAssetId: media.id,
      });
      return { item, data: { mediaAssetId: media.id } };
    },
    events: (ctx, result) => [
      { type: 'MediaIngested', payload: { contentItemId: ctx.item!.id, attemptId: ctx.input.attemptId, mediaAssetId: result.data!.mediaAssetId } },
    ],
    retry: { kind: 'exponential-backoff', maxAttempts: options.ingestionRetryBudget, baseMs: 2000 },
    compensation: { kind: 'n/a' },
    idempotencyKey: (input) => `${input.attemptId}+ingest`,
  };

  const t11b: TransitionDeclaration<T11bInput> = {
    id: 'T11b',
    from: ['INGESTING'],
    to: 'BLOCKED',
    actor: (actor) => actor.kind === 'system',
    precondition: async (ctx) => {
      const ingestion = await ctx.repos.generation.findAssetIngestionByAttempt(ctx.tx.tenantId, ctx.input.attemptId);
      const attempts = ingestion?.attempts ?? 0;
      if (attempts < options.ingestionRetryBudget) {
        return fail(CONFLICT, `ingestion retry budget (${options.ingestionRetryBudget}) not yet exhausted (${attempts} so far)`);
      }
      return ok();
    },
    effect: async (ctx) => {
      let ingestion = await ctx.repos.generation.findAssetIngestionByAttempt(ctx.tx.tenantId, ctx.input.attemptId);
      if (!ingestion) {
        const attempt = await ctx.repos.generation.findGenerationAttempt(ctx.tx.tenantId, ctx.input.attemptId);
        ingestion = await ctx.repos.generation.insertAssetIngestion({
          id: randomUUID(),
          tenantId: ctx.tx.tenantId,
          attemptId: ctx.input.attemptId,
          providerAssetRef: attempt?.providerAssetRef ?? '',
        });
      }
      await ctx.repos.generation.markAssetIngestionFailed(ctx.tx.tenantId, ingestion.id, ctx.input.error);
      // Usage stays committed. No release. No automatic re-render (G-5).
      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, {
        state: 'BLOCKED',
        blockedReasonCode: 'ingestion_failed',
      });
      return { item };
    },
    events: (ctx) => [{ type: 'MediaIngestionFailed', payload: { contentItemId: ctx.item!.id, attemptId: ctx.input.attemptId, providerAssetRef: ctx.item!.mediaAssetId ?? '' } }],
    retry: { kind: 'manual-only' },
    compensation: { kind: 'n/a' },
    idempotencyKey: (input) => `${input.attemptId}+ingestfail`,
  };

  const t11c: TransitionDeclaration<T11cInput> = {
    id: 'T11c',
    from: ['BLOCKED'],
    to: 'INGESTING',
    actor: (actor) => actor.kind === 'user' && actor.roles.includes('OPERATIONS_MANAGER'),
    precondition: async (ctx) => {
      if (ctx.item!.blockedReasonCode !== 'ingestion_failed') {
        return fail(STATE_TRANSITION_NOT_ALLOWED, 'T11c only retries an ingestion_failed block');
      }
      return ok();
    },
    effect: async (ctx) => {
      let ingestion = await ctx.repos.generation.findAssetIngestionByAttempt(ctx.tx.tenantId, ctx.input.attemptId);
      if (!ingestion) throw new Error('T11c: no asset_ingestion row found to retry');
      ingestion = await ctx.repos.generation.incrementAssetIngestionAttempts(ctx.tx.tenantId, ingestion.id);
      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, {
        state: 'INGESTING',
        blockedReasonCode: null,
      });
      // P22.01/P22.09 AC-7 — T11c is reached only via the Studio dispatcher
      // (OPERATIONS_MANAGER, explicit tenantId) — always an internal actor
      // acting on the tenant's behalf, never a portal self-service path.
      if (ctx.actor.kind === 'user') {
        await ctx.repos.audit.write({
          tenantId: ctx.tx.tenantId,
          actorUserId: ctx.actor.userId,
          actorType: 'internal',
          action: 'content_item.ingestion_retry_on_behalf',
          subjectId: ctx.item!.id,
          correlationId: ctx.correlationId,
          metadata: { attemptId: ctx.input.attemptId },
        });
      }
      return { item };
    },
    events: () => [],
    retry: { kind: 'manual-only' },
    compensation: { kind: 'n/a' },
    idempotencyKey: (input) => `${input.attemptId}+ingestretry`,
  };

  const t12: TransitionDeclaration<T12Input> = {
    id: 'T12',
    from: ['RENDERING'],
    to: 'FAILED',
    actor: (actor) => actor.kind === 'system',
    precondition: async (ctx) => {
      const attempt = await ctx.repos.generation.findGenerationAttempt(ctx.tx.tenantId, ctx.input.attemptId);
      if (!attempt) return fail(NOT_FOUND, 'generation attempt not found');
      if (attempt.status === 'completed') {
        return fail(CONFLICT, 'attempt already reported a completed billable generation — use T11, never T12');
      }
      return ok();
    },
    effect: async (ctx) => {
      await ctx.repos.generation.markGenerationAttemptFailed(ctx.tx.tenantId, ctx.input.attemptId, ctx.input.failureClass);
      const reservationId = await findHeldReservation(ctx.tx, ctx.item!.id);
      let released = false;
      if (reservationId) {
        const cycleId = await findActiveCycleId(ctx.tx);
        if (cycleId) {
          await releaseUsage(ctx.tx, {
            reservationId,
            cycleId,
            reasonCode: 'provider_terminal_failure',
            generationAttemptId: ctx.input.attemptId,
            createdBy: 'system',
          });
          released = true;
        }
      }
      const item = await ctx.repos.items.applyTransition(ctx.tx.tenantId, ctx.item!.id, { state: 'FAILED' });
      return { item, data: { reservationId, released } };
    },
    events: (ctx, result) => [
      { type: 'RenderFailed', payload: { contentItemId: ctx.item!.id, attemptId: ctx.input.attemptId, failureClass: ctx.input.failureClass } },
      ...(result.data!.released ? [{ type: 'UsageReleased' as const, payload: { reservationId: result.data!.reservationId, reasonCode: 'provider_terminal_failure' } }] : []),
    ],
    retry: { kind: 'n/a' }, // T10's own retries (per §5's per-class policy) already ran before this terminal transition fires.
    compensation: { kind: 'n/a' },
    idempotencyKey: (input) => input.attemptId,
  };

  return [
    assertTransitionDeclarationComplete(t08),
    assertTransitionDeclarationComplete(t09),
    assertTransitionDeclarationComplete(t10),
    assertTransitionDeclarationComplete(t11),
    assertTransitionDeclarationComplete(t11a),
    assertTransitionDeclarationComplete(t11b),
    assertTransitionDeclarationComplete(t11c),
    assertTransitionDeclarationComplete(t12),
  ] as TransitionDeclaration<unknown>[];
}

async function commitReservedUsage(
  tx: TenantTransaction,
  input: { reservationId: string; generationAttemptId: string; cycleId: string; producedDurationSeconds: number; createdBy: string },
) {
  return commitUsage(tx, { ...input, minimumBillableSeconds: await resolveMinimumBillableSeconds(tx) });
}

async function currentReservationCycle(tx: TenantTransaction, reservationId: string | null): Promise<string | null> {
  if (!reservationId) return null;
  const result = await tx.client.query<{ cycle_id: string }>(
    'SELECT cycle_id FROM usage_reservation WHERE id = $1 AND tenant_id = $2',
    [reservationId, tx.tenantId],
  );
  return result.rows[0]?.cycle_id ?? null;
}
