import { Inject, Injectable } from '@nestjs/common';
import {
  getActiveBillingCycle,
  getEntitlement,
  getSubscription,
  getUsageBalance,
  isSubscriptionActiveState,
  reserveUsage,
  type TenantTransaction,
} from '@vyra/database';
import { CAPABILITY_UNSUPPORTED_REASON } from '@vyra/providers';
import { DigitalTwinService } from '../../digital-twin/application/digital-twin.service';
import { VoiceCloneService } from '../../voice-identity/application/voice-clone.service';
import { GenerationConsentGuard, type GenerationKind } from '../../governance/application/generation-consent-guard';
import { fail, ok, type PreconditionResult } from '../domain/transition';

/**
 * Guards G-1 to G-4 — `workflows-state-machines.md` §2.3 (P8.08). Each is
 * referenced by transition declarations (AC-2), never duplicated inside an
 * effect; each returns a stable `ErrorCode` on failure (AC-3).
 */
@Injectable()
export class WorkflowGuards {
  constructor(
    @Inject(GenerationConsentGuard) private readonly consentGuard: GenerationConsentGuard,
    @Inject(DigitalTwinService) private readonly digitalTwin: DigitalTwinService,
    @Inject(VoiceCloneService) private readonly voiceClone: VoiceCloneService,
  ) {}

  /**
   * G-1 — consent guard. T08, T10 re-check active consent immediately before
   * provider submission (I-GV1). AC-4: this calls the exact primitive FF-30
   * enumerates (`GenerationConsentGuard.assertGenerationAllowed`) — no second
   * consent check exists. A revoked consent (or an un-ready kind-specific
   * provider state) diverts the caller to T22, per §2.3's "must divert."
   */
  async checkConsent(
    tenantId: string,
    identityOwnerId: string,
    kind: GenerationKind,
    requestedUse: string,
  ): Promise<PreconditionResult> {
    try {
      await this.consentGuard.assertGenerationAllowed(tenantId, identityOwnerId, kind, requestedUse);
      return ok();
    } catch (error) {
      // `GenerationConsentGuard` throws `governance`'s own domain errors
      // (`ConsentInactiveError`, `GenerationBlockedError`); catching by
      // `instanceof` would mean importing another module's `domain/`
      // internals (`architecture.md` §4.1 rule 2), which FF-04 forbids. Any
      // rejection from the sanctioned primitive is G-1 failing — the reason
      // string still carries the specific cause via `error.message`.
      const reason = error instanceof Error ? error.message : 'consent guard rejected the request';
      return fail('consent_revoked', reason);
    }
  }

  /**
   * G-2 — entitlement guard. T08 acquires a usage reservation or diverts to
   * T22 (`entitlement_exhausted`). Resolves the active subscription and
   * billing cycle first — an inactive subscription is a distinct failure
   * from an exhausted balance, both surfaced with their own stable code.
   */
  async checkEntitlementAndReserve(
    tx: TenantTransaction,
    params: { contentItemId: string; estimatedDurationSeconds: number; createdBy: string },
  ): Promise<
    | { ok: true; reservationId: string; cycleId: string }
    | { ok: false; code: 'entitlement_exhausted' | 'conflict'; reason: string }
  > {
    const subscription = await this.findTenantSubscription(tx);
    if (!subscription) return { ok: false, code: 'conflict', reason: 'no subscription on file' };
    if (!isSubscriptionActiveState(subscription)) {
      return { ok: false, code: 'entitlement_exhausted', reason: `subscription is ${subscription.paymentStatus}` };
    }

    const cycle = await getActiveBillingCycle(tx, subscription.id);
    if (!cycle) return { ok: false, code: 'entitlement_exhausted', reason: 'no active billing cycle' };

    const entitlement = await getEntitlement(tx, cycle.id);
    if (!entitlement) return { ok: false, code: 'entitlement_exhausted', reason: 'entitlement not yet derived for this cycle' };

    const balance = await getUsageBalance(tx, cycle.id);
    if (!balance || balance.remainingSeconds < params.estimatedDurationSeconds) {
      return { ok: false, code: 'entitlement_exhausted', reason: 'insufficient remaining capacity' };
    }

    const { reservation } = await reserveUsage(tx, {
      cycleId: cycle.id,
      contentItemId: params.contentItemId,
      estimatedDurationSeconds: params.estimatedDurationSeconds,
      minimumBillableSeconds: 1,
      createdBy: params.createdBy,
    });
    return { ok: true, reservationId: reservation.id, cycleId: cycle.id };
  }

  /**
   * G-3 — capability guard. T10 reads the *stored* capability snapshot;
   * Avatar V is never assumed (I-TW2). Delegates to `DigitalTwinService`,
   * which owns the snapshot (module 5).
   */
  async checkCapability(tenantId: string, requirement: string): Promise<PreconditionResult> {
    const result = await this.digitalTwin.assertSupportsCapability(tenantId, requirement);
    if (!result.ok) return fail('capability_unsupported', result.reason ?? CAPABILITY_UNSUPPORTED_REASON);
    return ok();
  }

  /** T08's "voice clone ready" precondition half — reuses P5.05's own readiness check. */
  async checkVoiceCloneReady(tenantId: string): Promise<PreconditionResult> {
    const result = await this.voiceClone.assertReadyForGeneration(tenantId);
    if (!result.ok) return fail('capability_unsupported', result.reason ?? 'voice clone not ready');
    return ok();
  }

  private async findTenantSubscription(tx: TenantTransaction) {
    // `subscription` is one row per tenant in MVP (brief §21) — no listing
    // primitive exists because none is needed; read it directly.
    const result = await tx.client.query<{ id: string }>(
      'SELECT id FROM subscription WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1',
      [tx.tenantId],
    );
    const id = result.rows[0]?.id;
    return id ? getSubscription(tx, id) : null;
  }
}
