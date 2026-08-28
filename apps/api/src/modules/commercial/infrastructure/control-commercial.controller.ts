import { Controller, Get, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common';
import {
  API_BASE_PATH,
  contributionViewSchema,
  controlProviderBalanceResponseSchema,
  controlProviderCostsQuerySchema,
  controlProviderHealthResponseSchema,
  controlUsageQuerySchema,
  controlUsageResponseSchema,
  createSubscriptionRequestSchema,
  planViewSchema,
  providerCostEntryViewSchema,
  providerOperationalSnapshotSchema,
  setContractedRevenueRequestSchema,
  subscriptionViewSchema,
  updatePaymentStatusRequestSchema,
  usageAdjustmentRequestSchema,
  type ContributionView,
  type ControlProviderBalanceResponse,
  type ControlProviderCostsQuery,
  type ControlProviderHealthResponse,
  type ControlUsageQuery,
  type ControlUsageResponse,
  type CreateSubscriptionRequest,
  type PlanView,
  type ProviderCostEntryView,
  type SetContractedRevenueRequest,
  type SubscriptionView,
  type UpdatePaymentStatusRequest,
  type UsageAdjustmentRequest,
} from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import {
  PLATFORM_TENANT_ID,
  adjustUsage,
  computeContribution,
  createSubscription,
  getActiveBillingCycle,
  getCurrentSubscriptionForTenant,
  getUsageBalance,
  listLedgerEntries,
  listPlans,
  listProviderCosts,
  recordPaymentStatus,
  refreshProviderSnapshots,
  setContractedRevenue,
  withClient,
  withTenant,
  type ContributionResult,
  type TenantTransaction,
  type VyraDatabase,
} from '@vyra/database';
import { ContractBody, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { DATABASE } from '../../../common/database/database.tokens';
import { AppError } from '../../../common/errors/app-error';

function toPlanView(p: { id: string; code: string; name: string; minutesPerCycle: number | null; minimumBillableSeconds: number; features: Record<string, unknown> }): PlanView {
  return planViewSchema.parse(p);
}

function toSnapshotView(s: {
  provider: string;
  providerMode: 'mock' | 'live';
  status: string;
  observedAt: Date;
  balanceMicros: bigint | null;
  balanceCurrency: string | null;
  balanceReason: string | null;
  capabilityNote: string;
}) {
  return providerOperationalSnapshotSchema.parse({
    provider: s.provider,
    providerMode: s.providerMode,
    status: s.status,
    observedAt: s.observedAt.toISOString(),
    balanceMicros: s.balanceMicros === null ? null : s.balanceMicros.toString(),
    balanceCurrency: s.balanceCurrency,
    balanceReason: s.balanceReason,
    capabilityNote: s.capabilityNote,
  });
}

function toContributionView(c: ContributionResult): ContributionView {
  if (!c.available) return contributionViewSchema.parse({ available: false, cycleId: c.cycleId, reason: c.reason });
  return contributionViewSchema.parse({
    available: true,
    cycleId: c.cycleId,
    currency: c.currency,
    revenueMicros: c.revenueMicros.toString(),
    providerCostMicros: c.providerCostMicros.toString(),
    infrastructureCostMicros: c.infrastructureCostMicros.toString(),
    contributionMicros: c.contributionMicros.toString(),
    hasEstimatedCost: c.hasEstimatedCost,
  });
}

function toSubscriptionView(s: {
  id: string; planId: string; status: string; paymentStatus: string;
  customMinutesPerCycle: number | null; externalPaymentRef: string | null; notes: string | null; createdAt: Date;
}): SubscriptionView {
  return subscriptionViewSchema.parse({ ...s, createdAt: s.createdAt.toISOString() });
}

/**
 * `api-contracts.md` §5's commercial routes — plans, subscriptions, usage,
 * provider costs. Every write here reuses the module 16/17 domain layer
 * (`packages/database/src/subscription/operations.ts`,
 * `src/usage/operations.ts`) exactly as `workflow` reuses the engine — this
 * controller adds no ledger or entitlement rule of its own.
 */
/** ADR-0036 (P15.18) — `provider_operational_snapshot`'s `status` signal (`packages/config`'s `PROVIDER_MODE`). */
export const PROVIDER_MODE = Symbol('PROVIDER_MODE');

@Controller(`${API_BASE_PATH}/control`)
export class ControlCommercialController {
  constructor(
    @Inject(DATABASE) private readonly database: VyraDatabase,
    @Inject(PROVIDER_MODE) private readonly providerMode: 'mock' | 'live',
  ) {}

  /** `plan` is platform-owned with no RLS (database-schema.md §2) — readable from any tenant context. */
  @Get('plans')
  @Guard(authenticatedRoute(['ADMIN']))
  async plans(): Promise<{ data: PlanView[] }> {
    return withTenant(this.database, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, async (tx) => {
      const rows = await listPlans(tx.client);
      return { data: rows.map(toPlanView) };
    });
  }

  @Post('subscriptions')
  @HttpCode(201)
  @Guard(authenticatedRoute(['ADMIN'], { note: 'api-contracts.md §5.' }))
  async createSubscriptionRoute(
    @ContractBody(createSubscriptionRequestSchema) body: CreateSubscriptionRequest,
  ): Promise<SubscriptionView> {
    return withTenant(this.database, { tenantId: body.tenantId }, async (tx) => {
      const subscription = await createSubscription(tx, {
        planId: body.planId,
        customMinutesPerCycle: body.customMinutesPerCycle,
        externalPaymentRef: body.externalPaymentRef,
        notes: body.notes,
      });
      return toSubscriptionView(subscription);
    });
  }

  /** FR-BL01..FR-BL04 — payment status is set by an administrator only; no gateway is ever called from here. */
  @Patch('subscriptions/:id/payment')
  @Guard(authenticatedRoute(['ADMIN'], { note: 'api-contracts.md §5; audited by recordPaymentStatus itself.' }))
  async updatePayment(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(updatePaymentStatusRequestSchema) body: UpdatePaymentStatusRequest,
  ): Promise<SubscriptionView> {
    return withTenant(this.database, { tenantId: body.tenantId }, async (tx) => {
      try {
        const updated = await recordPaymentStatus(tx, {
          subscriptionId: id,
          newStatus: body.paymentStatus,
          actorUserId: actor.userId,
          correlationId: currentCorrelationId() ?? undefined,
        });
        return toSubscriptionView(updated);
      } catch {
        throw AppError.notFound();
      }
    });
  }

  /** FF-11 read-only view; the ledger has no UPDATE/DELETE grant (usage-ledger.md §1). */
  @Get('usage')
  @Guard(authenticatedRoute(['ADMIN']))
  async usage(@ContractQuery(controlUsageQuerySchema) query: ControlUsageQuery): Promise<ControlUsageResponse> {
    return withTenant(this.database, { tenantId: query.tenantId }, async (tx) => {
      const cycleId = query.cycleId ?? (await currentCycleIdOrNull(tx));
      const balance = cycleId ? await getUsageBalance(tx, cycleId) : null;
      const page = cycleId
        ? await listLedgerEntries(tx, { cycleId, cursor: query.cursor, limit: query.limit })
        : { entries: [], nextCursor: null };
      const contribution = cycleId ? await computeContribution(tx, cycleId) : null;
      return controlUsageResponseSchema.parse({
        balance: {
          cycleId: cycleId ?? null,
          entitlementSeconds: balance?.entitlementSeconds ?? null,
          remainingSeconds: balance?.remainingSeconds ?? null,
          cycleStart: null,
          cycleEnd: null,
        },
        entries: page.entries.map((e) => ({
          id: e.id, cycleId: e.cycleId, entryType: e.entryType, seconds: e.seconds,
          direction: e.direction, reasonCode: e.reasonCode, createdAt: e.createdAt.toISOString(), createdBy: e.createdBy,
          // P23.06 — already computed by mapEntry; simply projected through now.
          generationAttemptId: e.generationAttemptId, reservationId: e.reservationId,
        })),
        nextCursor: page.nextCursor,
        contribution: contribution ? toContributionView(contribution) : null,
      });
    });
  }

  /**
   * `PATCH /control/billing-cycles/{id}/revenue` — ADR-0036 (P15.17). The
   * only write path for `contracted_revenue_*`: manual, ADMIN-only, audited
   * by `setContractedRevenue` itself. Never a gateway, never inferred.
   */
  @Patch('billing-cycles/:id/revenue')
  @Guard(authenticatedRoute(['ADMIN'], { note: 'ADR-0036 — manual contracted revenue, audited.' }))
  async setRevenue(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') id: string,
    @ContractBody(setContractedRevenueRequestSchema) body: SetContractedRevenueRequest,
  ) {
    return withTenant(this.database, { tenantId: body.tenantId }, async (tx) => {
      try {
        const cycle = await setContractedRevenue(tx, {
          cycleId: id,
          amountMicros: BigInt(body.amountMicros),
          currency: body.currency,
          actorUserId: actor.userId,
          correlationId: currentCorrelationId() ?? undefined,
        });
        return {
          cycleId: cycle.id,
          contractedRevenueMicros: cycle.contractedRevenueMicros?.toString() ?? null,
          contractedRevenueCurrency: cycle.contractedRevenueCurrency,
        };
      } catch {
        throw AppError.notFound();
      }
    });
  }

  /** api-contracts.md §5 — "the only write path into the usage ledger outside the workflow engine", audited and idempotent (via Idempotency-Key). */
  @Post('usage/adjustments')
  @HttpCode(201)
  @Guard(authenticatedRoute(['ADMIN'], { note: 'api-contracts.md §5; Idempotency-Key, reason*, audited.' }))
  async adjustment(
    @CurrentActor() actor: CurrentActorType,
    @ContractBody(usageAdjustmentRequestSchema) body: UsageAdjustmentRequest,
  ) {
    const idempotencyKey = currentCorrelationId() ?? 'unknown';
    return withTenant(this.database, { tenantId: body.tenantId }, async (tx) => {
      const result = await adjustUsage(tx, {
        cycleId: body.cycleId, seconds: body.seconds, direction: body.direction,
        reasonCode: body.reasonCode, idempotencyKey, createdBy: actor.userId,
      });
      return { id: result.entry.id, created: result.created };
    });
  }

  /**
   * `provider_cost_entry` is nullable-tenant_id, client-cost rows alongside
   * platform-level (unallocable) ones (database-schema.md §2.1) — `platform`
   * scope legitimately spans both, unlike `subscription`'s hard tenant
   * isolation (see `PortalCommercialController`).
   */
  /**
   * `GET /control/provider-health` — ADR-0036 (P15.18). `refreshProviderSnapshots`
   * is a cheap, purely local upsert (reads `PROVIDER_MODE`, writes one row per
   * provider) — never a call to a provider itself, so this still satisfies
   * "no provider call on screen open" (`performance.md`/FF-16's same
   * principle: only a *vendor* call is forbidden synchronously here).
   */
  @Get('provider-health')
  @Guard(authenticatedRoute(['ADMIN'], { note: 'ADR-0036 — generic operational projection, no vendor call.' }))
  async providerHealth(): Promise<ControlProviderHealthResponse> {
    const rows = await withClient(this.database, (client) => refreshProviderSnapshots(client, this.providerMode));
    return controlProviderHealthResponseSchema.parse({ data: rows.map(toSnapshotView) });
  }

  /** `GET /control/provider-balance` — ADR-0036 (P15.18). Same projection as `providerHealth`, balance-focused read. */
  @Get('provider-balance')
  @Guard(authenticatedRoute(['ADMIN'], { note: 'ADR-0036 — generic operational projection, no vendor call.' }))
  async providerBalance(): Promise<ControlProviderBalanceResponse> {
    const rows = await withClient(this.database, (client) => refreshProviderSnapshots(client, this.providerMode));
    return controlProviderBalanceResponseSchema.parse({ data: rows.map(toSnapshotView) });
  }

  @Get('provider-costs')
  @Guard(authenticatedRoute(['ADMIN']))
  async providerCosts(
    @ContractQuery(controlProviderCostsQuerySchema) query: ControlProviderCostsQuery,
  ): Promise<{ data: ProviderCostEntryView[]; nextCursor: string | null }> {
    return withTenant(this.database, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, async (tx) => {
      const page = await listProviderCosts(tx.client, {
        tenantId: query.tenantId, cursor: query.cursor, limit: query.limit,
      });
      return {
        data: page.entries.map((e) =>
          providerCostEntryViewSchema.parse({
            id: e.id, tenantId: e.tenantId, provider: e.provider, costType: e.costType,
            amountMicros: e.amountMicros === null ? null : e.amountMicros.toString(),
            currency: e.currency, source: e.source, costUnavailableReason: e.costUnavailableReason,
            recordedAt: e.recordedAt.toISOString(),
          }),
        ),
        nextCursor: page.nextCursor,
      };
    });
  }
}

/** Mirrors `PortalCommercialController.currentCycle`'s subscription → cycle chain, for when `?cycleId=` is omitted. */
async function currentCycleIdOrNull(tx: TenantTransaction): Promise<string | null> {
  const subscription = await getCurrentSubscriptionForTenant(tx);
  if (!subscription) return null;
  const cycle = await getActiveBillingCycle(tx, subscription.id);
  return cycle?.id ?? null;
}
