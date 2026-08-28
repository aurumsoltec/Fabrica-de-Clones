import { Controller, Get, Inject } from '@nestjs/common';
import {
  API_BASE_PATH,
  portalSubscriptionResponseSchema,
  usageCycleResponseSchema,
  type PortalSubscriptionResponse,
  type UsageCycleResponse,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import {
  getActiveBillingCycle,
  getCurrentSubscriptionForTenant,
  getPlanById,
  getUsageBalance,
  withTenant,
  type VyraDatabase,
} from '@vyra/database';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { DATABASE } from '../../../common/database/database.tokens';
import { AppError } from '../../../common/errors/app-error';

/**
 * `GET /usage/current-cycle`, `GET /subscription` — `api-contracts.md` §3.5.
 * Materializes module 16 `plans` / module 17 `subscription`'s already-built
 * read layer (`packages/database/src/subscription/operations.ts`,
 * `src/usage/balance.ts`) — no new domain logic, only the HTTP surface
 * `api-contracts.md` already fixed.
 */
@Controller(`${API_BASE_PATH}`)
export class PortalCommercialController {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  /** FR-UC05/FF-07 — derived from the ledger fold; no `remainingSeconds` is ever a stored, mutable counter. */
  @Get('usage/current-cycle')
  @Guard(authenticatedRoute(['portal_user']))
  async currentCycle(@CurrentActor() actor: CurrentActorType): Promise<UsageCycleResponse> {
    if (!actor.tenantId) throw AppError.forbidden();
    return withTenant(this.database, { tenantId: actor.tenantId }, async (tx) => {
      const subscription = await getCurrentSubscriptionForTenant(tx);
      if (!subscription) {
        return usageCycleResponseSchema.parse({
          cycleId: null, entitlementSeconds: null, remainingSeconds: null, cycleStart: null, cycleEnd: null,
        });
      }
      const cycle = await getActiveBillingCycle(tx, subscription.id);
      if (!cycle) {
        return usageCycleResponseSchema.parse({
          cycleId: null, entitlementSeconds: null, remainingSeconds: null, cycleStart: null, cycleEnd: null,
        });
      }
      const balance = await getUsageBalance(tx, cycle.id);
      return usageCycleResponseSchema.parse({
        cycleId: cycle.id,
        entitlementSeconds: balance?.entitlementSeconds ?? null,
        remainingSeconds: balance?.remainingSeconds ?? null,
        cycleStart: cycle.cycleStart.toISOString(),
        cycleEnd: cycle.cycleEnd.toISOString(),
      });
    });
  }

  /** FR-BL01 — read-only; no payment action is offered on this route (payment is Control's `PATCH /control/subscriptions/{id}/payment`). */
  @Get('subscription')
  @Guard(authenticatedRoute(['portal_user']))
  async subscription(@CurrentActor() actor: CurrentActorType): Promise<PortalSubscriptionResponse> {
    if (!actor.tenantId) throw AppError.forbidden();
    return withTenant(this.database, { tenantId: actor.tenantId }, async (tx) => {
      const subscription = await getCurrentSubscriptionForTenant(tx);
      if (!subscription) return portalSubscriptionResponseSchema.parse({ plan: null, subscription: null });
      const plan = await getPlanById(tx.client, subscription.planId);
      return portalSubscriptionResponseSchema.parse({
        plan: plan
          ? {
              id: plan.id, code: plan.code, name: plan.name, minutesPerCycle: plan.minutesPerCycle,
              minimumBillableSeconds: plan.minimumBillableSeconds, features: plan.features,
            }
          : null,
        subscription: {
          id: subscription.id, planId: subscription.planId, status: subscription.status,
          paymentStatus: subscription.paymentStatus, customMinutesPerCycle: subscription.customMinutesPerCycle,
          externalPaymentRef: subscription.externalPaymentRef, notes: subscription.notes,
          createdAt: subscription.createdAt.toISOString(),
        },
      });
    });
  }
}
