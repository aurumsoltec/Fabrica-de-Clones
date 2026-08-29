import { Inject, Injectable } from '@nestjs/common';
import type { ConsentPropagationState } from '@vyra/contracts';
import { emitMetric } from '@vyra/observability';
import { METRIC_NAMESPACE } from '../../../common/metrics/metrics.tokens';
import { DigitalIdentityService } from '../../digital-identity/application/digital-identity.service';
import { DigitalTwinService } from '../../digital-twin/application/digital-twin.service';
import { VoiceCloneService } from '../../voice-identity/application/voice-clone.service';
import { ConsentNotFoundError } from '../domain/errors';
import { GOVERNANCE_UNIT_OF_WORK, type ConsentRecord, type GovernanceUnitOfWork } from '../domain/ports';
import type { GovernanceActor } from './consent.service';

export interface RevocationResultView {
  consent: ConsentRecord;
  propagationState: ConsentPropagationState;
  twin: { bound: boolean; propagationState: ConsentPropagationState | null };
  voice: { bound: boolean; propagationState: ConsentPropagationState | null };
}

/**
 * `governance` (module 21) — module invariant: "Revocation propagates
 * before it is reported done" (P5.06, ADR-0024).
 *
 * `revoke` is two phases, deliberately: phase 1 (one transaction) makes the
 * local guard authoritative — `consent.revoked_at` is set **before** any
 * provider round-trip (AC-1, I-GV2) — and writes the audit record in the
 * same transaction (P5.09 AC-3). Phase 2 calls each bound provider *after*
 * that commit (workflow engine rule 4: external calls never happen inside
 * the transaction) and never reports the consent's `propagation_state` as
 * `succeeded` while any bound target is still `pending` or has `failed`
 * (AC-3, EX-P5-04).
 */
@Injectable()
export class RevocationService {
  constructor(
    @Inject(GOVERNANCE_UNIT_OF_WORK) private readonly uow: GovernanceUnitOfWork,
    @Inject(DigitalIdentityService) private readonly digitalIdentity: DigitalIdentityService,
    @Inject(DigitalTwinService) private readonly digitalTwin: DigitalTwinService,
    @Inject(VoiceCloneService) private readonly voiceClone: VoiceCloneService,
    @Inject(METRIC_NAMESPACE) private readonly metricNamespace: string,
  ) {}

  async revoke(
    tenantId: string,
    actor: GovernanceActor,
    consentId: string,
    reason: string,
    correlationId: string | null,
  ): Promise<RevocationResultView> {
    const consent = await this.uow.run(tenantId, async (repos) => {
      const existing = await repos.consents.findById(tenantId, consentId);
      if (!existing) throw new ConsentNotFoundError();
      if (existing.revokedAt) return existing; // idempotent — already revoked

      const activeElements = await this.digitalIdentity.getActiveVersions(tenantId);

      // AC-1 — the local guard is authoritative the instant this commits,
      // strictly before either provider is contacted.
      await repos.consents.revoke(tenantId, consentId, {
        revokedAt: new Date(),
        revocationReason: reason,
        propagationState: 'pending',
      });
      await repos.audit.write({
        tenantId,
        actorUserId: actor.userId,
        actorType: actor.type,
        action: 'consent_revoked',
        subjectType: 'consent',
        subjectId: consentId,
        correlationId,
        metadata: {
          reason,
          consentVersion: existing.consentVersion,
          activeIdentityElementVersions: activeElements.map((v) => ({
            element: v.element,
            versionNumber: v.versionNumber,
          })),
        },
      });
      const refreshed = await repos.consents.findById(tenantId, consentId);
      if (!refreshed) throw new ConsentNotFoundError();
      return refreshed;
    });

    if (consent.propagationState !== 'pending') {
      // Already revoked before this call (idempotent path) — report current state as-is.
      return this.currentPropagationView(tenantId, consent);
    }

    // observability.md §3 "identity" domain — exactly once, on the call that
    // actually performed the revocation (the idempotent re-call above never
    // reaches here).
    emitMetric('identity.revocation.count', 1, { tenantId, subjectType: 'consent' }, { namespace: this.metricNamespace });

    const twinActor = { userId: actor.userId, type: actor.type };
    const [twin, voice] = await Promise.all([
      this.digitalTwin.markRevokedByConsent(tenantId, consentId, twinActor, correlationId),
      this.voiceClone.markRevokedByConsent(tenantId, consentId, twinActor, correlationId),
    ]);

    if (twin.propagationState === 'failed') {
      emitMetric('identity.propagation_failure.count', 1, { tenantId, provider: 'heygen' }, { namespace: this.metricNamespace });
    }
    if (voice.propagationState === 'failed') {
      emitMetric('identity.propagation_failure.count', 1, { tenantId, provider: 'elevenlabs' }, { namespace: this.metricNamespace });
    }

    const aggregate = aggregatePropagation(twin.propagationState, voice.propagationState);
    await this.uow.run(tenantId, (repos) => repos.consents.applyPropagationState(tenantId, consentId, aggregate));

    const finalConsent = await this.uow.run(tenantId, (repos) => repos.consents.findById(tenantId, consentId));
    return {
      consent: finalConsent ?? consent,
      propagationState: aggregate,
      twin,
      voice,
    };
  }

  /** Re-attempts provider propagation for whichever bound target has not succeeded (AC-2 — retryable). */
  async retryPropagation(tenantId: string, consentId: string): Promise<RevocationResultView> {
    const consent = await this.uow.run(tenantId, (repos) => repos.consents.findById(tenantId, consentId));
    if (!consent) throw new ConsentNotFoundError();

    const view = await this.currentPropagationView(tenantId, consent);
    await this.uow.run(tenantId, (repos) =>
      repos.consents.applyPropagationState(tenantId, consentId, view.propagationState),
    );
    return view;
  }

  private async currentPropagationView(tenantId: string, consent: ConsentRecord): Promise<RevocationResultView> {
    const [twinState, voiceState] = await Promise.all([
      this.digitalTwin.retryRevocationPropagation(tenantId, consent.id).catch(() => null),
      this.voiceClone.retryRevocationPropagation(tenantId, consent.id).catch(() => null),
    ]);
    // `retryRevocationPropagation` re-attempts; here we only report — a
    // dedicated status read would avoid the side effect, but re-attempting a
    // successful propagation is a safe no-op (idempotent) and re-attempting a
    // pending one is exactly AC-2's retry budget in action.
    const aggregate = aggregatePropagation(twinState, voiceState);
    return {
      consent,
      propagationState: aggregate,
      twin: { bound: twinState !== null, propagationState: twinState },
      voice: { bound: voiceState !== null, propagationState: voiceState },
    };
  }
}

/**
 * AC-3 — never `succeeded` while any bound target is not. `null` means "not
 * bound to this provider", which does not block the aggregate.
 */
function aggregatePropagation(
  twin: ConsentPropagationState | null,
  voice: ConsentPropagationState | null,
): ConsentPropagationState {
  const states = [twin, voice].filter((s): s is ConsentPropagationState => s !== null);
  if (states.length === 0) return 'succeeded';
  if (states.some((s) => s === 'failed')) return 'failed';
  if (states.every((s) => s === 'succeeded')) return 'succeeded';
  return 'pending';
}
