import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CAPABILITY_UNSUPPORTED_REASON, type AvatarProvider } from '@vyra/providers';
import { emitMetric } from '@vyra/observability';
import type { DigitalTwinStatus } from '@vyra/contracts';
import { METRIC_NAMESPACE } from '../../../common/metrics/metrics.tokens';
import { withProviderCallMetrics } from '../../../common/metrics/provider-call-metrics';
import {
  ConsentNotActiveError,
  InvalidTwinTransitionError,
  TwinAlreadyExistsForTenantError,
  TwinNotFoundError,
} from '../domain/errors';
import { isTwinTransitionAllowed } from '../domain/state';
import {
  AVATAR_PROVIDER,
  DIGITAL_TWIN_UNIT_OF_WORK,
  type DigitalTwinRecord,
  type DigitalTwinUnitOfWork,
} from '../domain/ports';

export interface TwinActor {
  userId: string | null;
  type: 'portal' | 'internal';
}

/**
 * `digital-twin` (module 5) — `workflows-state-machines.md` §3 (P5.04).
 *
 * Module invariant: a revoked twin can never start a generation. `provision`
 * folds `draft → provisioning → active` into one call because the mock
 * `AvatarProvider` resolves synchronously (GATE-HG02 — a real, asynchronous
 * HeyGen provisioning path is P11's job once the Enterprise contract is
 * signed; this module stops at the mock).
 */
@Injectable()
export class DigitalTwinService {
  constructor(
    @Inject(DIGITAL_TWIN_UNIT_OF_WORK) private readonly uow: DigitalTwinUnitOfWork,
    @Inject(AVATAR_PROVIDER) private readonly avatarProvider: AvatarProvider,
    @Inject(METRIC_NAMESPACE) private readonly metricNamespace: string,
  ) {}

  /**
   * `GET /studio/digital-twins?tenantId=` — ADR-0037 (P22.09). NG3 fixes at
   * most one *live* twin per tenant; this surfaces the tenant's most recent
   * one regardless of status (so a `revoked`/`failed` twin's history is
   * still visible), as a zero-or-one-element list rather than a bare
   * nullable — the shape the identity screen's grid actually renders.
   */
  async list(tenantId: string): Promise<DigitalTwinRecord[]> {
    const twin = await this.uow.run(tenantId, (repos) => repos.twins.findMostRecentForTenant(tenantId));
    return twin ? [twin] : [];
  }

  /**
   * P22.09 AC-4's "capability list" — reads the *stored* snapshot taken at
   * activation (`applyActivation`), the exact same read `assertSupportsCapability`
   * uses for T10's own precondition; this is a read for display, never a
   * live provider re-resolution.
   */
  async getCapabilities(
    tenantId: string,
    capabilitySnapshotId: string | null,
  ): Promise<Array<{ name: string; supported: boolean }> | null> {
    if (!capabilitySnapshotId) return null;
    const snapshot = await this.uow.run(tenantId, (repos) => repos.snapshots.findById(capabilitySnapshotId));
    return (snapshot?.capabilities as Array<{ name: string; supported: boolean }> | undefined) ?? null;
  }

  /** `POST /studio/digital-twins/{id}/provision` — OPERATIONS_MANAGER. */
  async provision(
    tenantId: string,
    actor: TwinActor,
    params: { twinId: string; consentId: string; displayName: string },
    correlationId: string | null,
  ): Promise<DigitalTwinRecord> {
    const created = await this.uow.run(tenantId, async (repos) => {
      const existing = await repos.twins.findById(tenantId, params.twinId);
      if (existing) return existing;

      const consentActive = await repos.twins.isConsentActive(tenantId, params.consentId);
      if (!consentActive) throw new ConsentNotActiveError();

      const live = await repos.twins.findLiveForTenant(tenantId);
      if (live) throw new TwinAlreadyExistsForTenantError();

      const twin = await repos.twins.insertDraft({
        id: params.twinId,
        tenantId,
        consentId: params.consentId,
      });
      await repos.audit.write({
        tenantId,
        actorUserId: actor.userId,
        actorType: actor.type,
        action: 'twin_draft_created',
        subjectId: twin.id,
        correlationId,
        metadata: { consentId: params.consentId },
      });
      return twin;
    });

    if (created.status === 'active') return created; // idempotent re-call
    if (created.status !== 'draft') {
      throw new InvalidTwinTransitionError(created.status, 'provisioning');
    }

    try {
      return await this.uow.run(tenantId, async (repos) => {
        const consentActive = await repos.twins.isConsentActive(tenantId, params.consentId);
        if (!consentActive) throw new ConsentNotActiveError();
        this.assertTransition(created.status, 'provisioning');

        const providerRef = await withProviderCallMetrics('heygen', this.metricNamespace, () =>
          this.avatarProvider.provision({
            displayName: params.displayName,
            consentRecordedAt: new Date().toISOString(),
          }),
        );
        await repos.twins.applyProvisioning(tenantId, created.id, {
          providerRef,
          status: 'provisioning',
        });

        // `workflows-state-machines.md` §3 — "provisioning → active | system |
        // provider ready AND capability snapshot stored." Folded into this call:
        // the mock resolves synchronously, so there is no async gap to poll.
        this.assertTransition('provisioning', 'active');
        const capabilitySet = await withProviderCallMetrics('heygen', this.metricNamespace, () =>
          this.avatarProvider.getCapabilities(providerRef),
        );
        const snapshotId = randomUUID();
        await repos.snapshots.insert({
          id: snapshotId,
          providerRef,
          capabilities: capabilitySet.capabilities,
        });
        const engine = capabilitySet.capabilities.find((c) => c.supported)?.name ?? 'unknown';
        await repos.twins.applyActivation(tenantId, created.id, { engine, capabilitySnapshotId: snapshotId });

        await repos.audit.write({
          tenantId,
          actorUserId: actor.userId,
          actorType: actor.type,
          action: 'twin_activated',
          subjectId: created.id,
          correlationId,
          metadata: { engine, capabilitySnapshotId: snapshotId },
        });
        // FR-NT01 "Digital Twin active" (P16.06 AC-1).
        await repos.notifications.notifyActive({ tenantId, twinId: created.id, correlationId });
        // observability.md §3 "active twins" — NG3 caps a tenant at one live
        // twin, so this gauge is exactly 0 or 1, accurate at the instant it
        // is emitted without a polling reconciler.
        emitMetric('identity.twin.active.count', 1, { tenantId }, { namespace: this.metricNamespace });

        const result = await repos.twins.findById(tenantId, created.id);
        if (!result) throw new TwinNotFoundError();
        return result;
      });
    } catch (error) {
      if (error instanceof ConsentNotActiveError || error instanceof InvalidTwinTransitionError) throw error;

      // `workflows-state-machines.md` §3 — "provisioning → failed | system |
      // terminal provider error." A domain-level guard rejection (above) is
      // never conflated with a real provider failure; only the latter moves
      // the twin to `failed`. A separate transaction: the one that attempted
      // provisioning already rolled back its own writes on this error.
      this.assertTransition('provisioning', 'failed');
      await this.uow.run(tenantId, async (repos) => {
        await repos.twins.setStatus(tenantId, created.id, 'failed');
        await repos.audit.write({
          tenantId,
          actorUserId: actor.userId,
          actorType: actor.type,
          action: 'twin_provisioning_failed',
          subjectId: created.id,
          correlationId,
          metadata: { errorClass: error instanceof Error ? error.name : 'unknown_error' },
        });
      });
      throw error;
    }
  }

  /** `active → suspended` / `suspended → active` — ADMIN (AC-4: distinct recovery path). */
  async setSuspended(
    tenantId: string,
    actor: TwinActor,
    twinId: string,
    suspended: boolean,
    correlationId: string | null,
  ): Promise<void> {
    await this.uow.run(tenantId, async (repos) => {
      const twin = await repos.twins.findById(tenantId, twinId);
      if (!twin) throw new TwinNotFoundError();
      const to: DigitalTwinStatus = suspended ? 'suspended' : 'active';
      this.assertTransition(twin.status, to);
      await repos.twins.setStatus(tenantId, twinId, to);
      await repos.audit.write({
        tenantId,
        actorUserId: actor.userId,
        actorType: actor.type,
        action: suspended ? 'twin_suspended' : 'twin_reactivated',
        subjectId: twinId,
        correlationId,
        metadata: {},
      });
      emitMetric('identity.twin.active.count', suspended ? 0 : 1, { tenantId }, { namespace: this.metricNamespace });
    });
  }

  /**
   * `any → revoked` — invoked by `governance`'s revocation cascade (module 21).
   * No-op if no twin is bound to this consent (AC not violated: nothing to
   * propagate). The audit write and the local status flip are one
   * transaction (P5.09 AC-3); the provider call happens after, outside it
   * (workflow engine rule 4), and its own follow-up write is a second,
   * separate transaction — matching AC-2's "own status and retry budget."
   */
  async markRevokedByConsent(
    tenantId: string,
    consentId: string,
    actor: TwinActor,
    correlationId: string | null,
  ): Promise<{ bound: boolean; propagationState: 'pending' | 'succeeded' | 'failed' | null }> {
    const twin = await this.uow.run(tenantId, async (repos) => {
      const found = await repos.twins.findByConsentId(tenantId, consentId);
      if (!found) return null;
      if (found.status === 'revoked') return found; // idempotent

      this.assertTransition(found.status, 'revoked');
      await repos.twins.setStatus(tenantId, found.id, 'revoked');
      await repos.twins.applyRevocationPropagation(tenantId, found.id, {
        revocationPropagationState: 'pending',
        revocationAttempts: 0,
        revocationLastError: null,
      });
      await repos.audit.write({
        tenantId,
        actorUserId: actor.userId,
        actorType: actor.type,
        action: 'twin_revoked',
        subjectId: found.id,
        correlationId,
        metadata: { consentId },
      });
      const refreshed = await repos.twins.findById(tenantId, found.id);
      return refreshed;
    });

    if (twin) {
      emitMetric('identity.twin.active.count', 0, { tenantId }, { namespace: this.metricNamespace });
    }
    if (!twin) return { bound: false, propagationState: null };
    if (!twin.providerRef) {
      // Never provisioned with a provider — nothing external to propagate to.
      await this.uow.run(tenantId, (repos) =>
        repos.twins.applyRevocationPropagation(tenantId, twin.id, {
          revocationPropagationState: 'succeeded',
          revocationAttempts: 0,
          revocationLastError: null,
        }),
      );
      return { bound: true, propagationState: 'succeeded' };
    }

    return { bound: true, propagationState: await this.propagateRevocation(tenantId, twin) };
  }

  /** Retryable, idempotent (AC-2): re-attempt provider propagation for an already-revoked twin. */
  async retryRevocationPropagation(
    tenantId: string,
    twinId: string,
  ): Promise<'pending' | 'succeeded' | 'failed' | null> {
    const twin = await this.uow.run(tenantId, (repos) => repos.twins.findById(tenantId, twinId));
    if (!twin || twin.status !== 'revoked' || !twin.providerRef) return null;
    if (twin.revocationPropagationState === 'succeeded') return 'succeeded';
    return this.propagateRevocation(tenantId, twin);
  }

  private async propagateRevocation(
    tenantId: string,
    twin: DigitalTwinRecord,
  ): Promise<'pending' | 'succeeded' | 'failed'> {
    try {
      const result = await this.avatarProvider.revoke(twin.providerRef!);
      const state = result.revoked ? 'succeeded' : 'failed';
      await this.uow.run(tenantId, (repos) =>
        repos.twins.applyRevocationPropagation(tenantId, twin.id, {
          revocationPropagationState: state,
          revocationAttempts: twin.revocationAttempts + 1,
          revocationLastError: state === 'failed' ? 'provider reported not revoked' : null,
        }),
      );
      return state;
    } catch (error) {
      await this.uow.run(tenantId, (repos) =>
        repos.twins.applyRevocationPropagation(tenantId, twin.id, {
          revocationPropagationState: 'failed',
          revocationAttempts: twin.revocationAttempts + 1,
          // Class only, never a raw provider payload/token (security-architecture.md §10, FF-20).
          revocationLastError: error instanceof Error ? error.name : 'unknown_error',
        }),
      );
      return 'failed';
    }
  }

  /** P5.04 AC-3, T10's precondition — read-only, for `governance`'s FF-30 guard. */
  async assertActiveForGeneration(tenantId: string): Promise<{ ok: boolean; reason?: string }> {
    const twin = await this.uow.run(tenantId, (repos) => repos.twins.findLiveForTenant(tenantId));
    if (!twin) return { ok: false, reason: 'no_digital_twin' };
    if (twin.status !== 'active') return { ok: false, reason: `twin_not_active:${twin.status}` };
    return { ok: true };
  }

  /**
   * G-3 / T10's capability precondition (P8.08) — `workflows-state-machines.md`
   * §2.3: "T10 reads the capability snapshot; Avatar V is never assumed
   * (I-TW2)." Reads the *stored* snapshot taken at activation
   * (`applyActivation`), never re-resolves live — a live re-resolution would
   * make this a provider call inside a transition's precondition, which rule
   * 4 (`workflows-state-machines.md` §1) forbids.
   *
   * An absent or unsupported capability is refused identically
   * (`provider-architecture.md` §2 AC-2), returning
   * `CAPABILITY_UNSUPPORTED_REASON` either way.
   */
  async assertSupportsCapability(
    tenantId: string,
    requirement: string,
  ): Promise<{ ok: boolean; reason?: string }> {
    const twin = await this.uow.run(tenantId, (repos) => repos.twins.findLiveForTenant(tenantId));
    if (!twin) return { ok: false, reason: 'no_digital_twin' };
    if (twin.status !== 'active') return { ok: false, reason: `twin_not_active:${twin.status}` };
    if (!twin.capabilitySnapshotId) return { ok: false, reason: CAPABILITY_UNSUPPORTED_REASON };

    const snapshot = await this.uow.run(tenantId, (repos) =>
      repos.snapshots.findById(twin.capabilitySnapshotId!),
    );
    // Stored exactly as `applyActivation` wrote it: `capabilitySet.capabilities`, a plain array.
    const capabilities = snapshot?.capabilities as Array<{ name: string; supported: boolean }> | undefined;
    const match = capabilities?.find((c) => c.name === requirement);
    if (!match || !match.supported) return { ok: false, reason: CAPABILITY_UNSUPPORTED_REASON };
    return { ok: true };
  }

  /** `GET /digital-twin/status` (portal-facing, composed with voice-identity). */
  async getStatus(tenantId: string): Promise<{ status: DigitalTwinStatus; engine: string | null } | null> {
    const twin = await this.uow.run(tenantId, (repos) => repos.twins.findMostRecentForTenant(tenantId));
    if (!twin) return null;
    return { status: twin.status, engine: twin.engine };
  }

  private assertTransition(from: DigitalTwinStatus, to: DigitalTwinStatus): void {
    if (!isTwinTransitionAllowed(from, to)) throw new InvalidTwinTransitionError(from, to);
  }
}
