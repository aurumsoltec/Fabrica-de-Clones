import { Inject, Injectable } from '@nestjs/common';
import type { VoiceProvider } from '@vyra/providers';
import type { VoiceCloneKind, VoiceCloneStatus } from '@vyra/contracts';
import { METRIC_NAMESPACE } from '../../../common/metrics/metrics.tokens';
import { withProviderCallMetrics } from '../../../common/metrics/provider-call-metrics';
import {
  ConsentNotActiveError,
  InvalidVoiceCloneTransitionError,
  VoiceCloneNotFoundError,
} from '../domain/errors';
import { isVoiceCloneTransitionAllowed } from '../domain/state';
import {
  VOICE_CLONE_UNIT_OF_WORK,
  VOICE_PROVIDER,
  type VoiceCloneRecord,
  type VoiceCloneUnitOfWork,
} from '../domain/ports';
import { mapCloneState } from '../domain/clone-state-mapper';

export interface VoiceActor {
  userId: string | null;
  type: 'portal' | 'internal';
}

/**
 * `voice-identity` (module 6) — `workflows-state-machines.md` §4 (P5.05,
 * P5.08). Module invariant: a voice clone requires recorded owner consent.
 *
 * `verifyStart` both creates the provider-side clone on first call and
 * re-syncs its state on every later call — `provider-architecture.md` §8/§9:
 * polling is the baseline until webhooks are verified, so repeated calls
 * ARE the polling mechanism (also what makes it retryable/idempotent).
 */
@Injectable()
export class VoiceCloneService {
  constructor(
    @Inject(VOICE_CLONE_UNIT_OF_WORK) private readonly uow: VoiceCloneUnitOfWork,
    @Inject(VOICE_PROVIDER) private readonly voiceProvider: VoiceProvider,
    @Inject(METRIC_NAMESPACE) private readonly metricNamespace: string,
  ) {}

  /** `GET /studio/voice-clones?tenantId=` — ADR-0037 (P22.09). Same zero-or-one-element shape as `DigitalTwinService.list` — see its own doc comment. */
  async list(tenantId: string): Promise<VoiceCloneRecord[]> {
    const clone = await this.uow.run(tenantId, (repos) => repos.clones.findMostRecentForTenant(tenantId));
    return clone ? [clone] : [];
  }

  /** `POST /studio/voice-clones/{id}/verify-start` — OPERATIONS_MANAGER. */
  async verifyStart(
    tenantId: string,
    actor: VoiceActor,
    params: {
      cloneId: string;
      consentId: string;
      kind: VoiceCloneKind;
      displayName: string;
      sampleAssetRefs: string[];
    },
    correlationId: string | null,
  ): Promise<VoiceCloneRecord> {
    let clone = await this.uow.run(tenantId, async (repos) => {
      const existing = await repos.clones.findById(tenantId, params.cloneId);
      if (existing) return existing;

      const consentActive = await repos.clones.isConsentActive(tenantId, params.consentId);
      if (!consentActive) throw new ConsentNotActiveError();

      const created = await repos.clones.insertDraft({
        id: params.cloneId,
        tenantId,
        kind: params.kind,
        consentId: params.consentId,
      });
      await repos.audit.write({
        tenantId,
        actorUserId: actor.userId,
        actorType: actor.type,
        action: 'voice_clone_draft_created',
        subjectId: created.id,
        correlationId,
        metadata: { consentId: params.consentId, kind: params.kind },
      });
      return created;
    });

    if (clone.status === 'draft') {
      const consentActive = await this.uow.run(tenantId, (repos) =>
        repos.clones.isConsentActive(tenantId, params.consentId),
      );
      if (!consentActive) throw new ConsentNotActiveError();

      const providerRef = await withProviderCallMetrics('elevenlabs', this.metricNamespace, () =>
        this.voiceProvider.createClone({
          displayName: params.displayName,
          consentRecordedAt: new Date().toISOString(),
          sampleAssets: params.sampleAssetRefs.map((externalId) => ({ vendor: 'mock' as const, externalId })),
        }),
      );
      clone = await this.uow.run(tenantId, async (repos) => {
        await repos.clones.applyProviderRef(tenantId, clone.id, providerRef);
        await repos.clones.setStatus(tenantId, clone.id, 'awaiting_verification');
        const refreshed = await repos.clones.findById(tenantId, clone.id);
        if (!refreshed) throw new VoiceCloneNotFoundError();
        return refreshed;
      });
    }

    return this.syncFromProvider(tenantId, actor, clone, correlationId);
  }

  /** Re-reads the provider's state and applies it via the state mapper only. */
  private async syncFromProvider(
    tenantId: string,
    actor: VoiceActor,
    clone: VoiceCloneRecord,
    correlationId: string | null,
  ): Promise<VoiceCloneRecord> {
    if (!clone.providerRef) return clone; // nothing to sync yet
    const providerState = await withProviderCallMetrics('elevenlabs', this.metricNamespace, () =>
      this.voiceProvider.getCloneState(clone.providerRef!),
    );
    const mapped = mapCloneState(clone.kind, providerState);

    if (mapped.status !== clone.status && !isVoiceCloneTransitionAllowed(clone.status, mapped.status)) {
      throw new InvalidVoiceCloneTransitionError(clone.status, mapped.status);
    }

    return this.uow.run(tenantId, async (repos) => {
      await repos.clones.applyProviderState(tenantId, clone.id, mapped);
      if (mapped.status !== clone.status) {
        await repos.audit.write({
          tenantId,
          actorUserId: actor.userId,
          actorType: actor.type,
          action: 'voice_clone_state_synced',
          subjectId: clone.id,
          correlationId,
          metadata: { from: clone.status, to: mapped.status, verificationState: mapped.verificationState },
        });
        // FR-NT01 "Voice Clone ready" (P16.06 AC-1) — only on the transition
        // into `ready`, never on a later poll that finds it still ready.
        if (mapped.status === 'ready') {
          await repos.notifications.notifyReady({ tenantId, cloneId: clone.id, correlationId });
        }
      }
      const refreshed = await repos.clones.findById(tenantId, clone.id);
      if (!refreshed) throw new VoiceCloneNotFoundError();
      return refreshed;
    });
  }

  /**
   * `any → revoked` — invoked by `governance`'s revocation cascade. Same
   * shape as `digital-twin`'s `markRevokedByConsent` (P5.06 AC-2/AC-3).
   */
  async markRevokedByConsent(
    tenantId: string,
    consentId: string,
    actor: VoiceActor,
    correlationId: string | null,
  ): Promise<{ bound: boolean; propagationState: 'pending' | 'succeeded' | 'failed' | null }> {
    const clone = await this.uow.run(tenantId, async (repos) => {
      const found = await repos.clones.findByConsentId(tenantId, consentId);
      if (!found) return null;
      if (found.status === 'revoked') return found;

      if (!isVoiceCloneTransitionAllowed(found.status, 'revoked')) {
        throw new InvalidVoiceCloneTransitionError(found.status, 'revoked');
      }
      await repos.clones.setStatus(tenantId, found.id, 'revoked');
      await repos.clones.applyRevocationPropagation(tenantId, found.id, {
        revocationPropagationState: 'pending',
        revocationAttempts: 0,
        revocationLastError: null,
      });
      await repos.audit.write({
        tenantId,
        actorUserId: actor.userId,
        actorType: actor.type,
        action: 'voice_clone_revoked',
        subjectId: found.id,
        correlationId,
        metadata: { consentId },
      });
      return repos.clones.findById(tenantId, found.id);
    });

    if (!clone) return { bound: false, propagationState: null };
    if (!clone.providerRef) {
      await this.uow.run(tenantId, (repos) =>
        repos.clones.applyRevocationPropagation(tenantId, clone.id, {
          revocationPropagationState: 'succeeded',
          revocationAttempts: 0,
          revocationLastError: null,
        }),
      );
      return { bound: true, propagationState: 'succeeded' };
    }

    return { bound: true, propagationState: await this.propagateRevocation(tenantId, clone) };
  }

  async retryRevocationPropagation(
    tenantId: string,
    cloneId: string,
  ): Promise<'pending' | 'succeeded' | 'failed' | null> {
    const clone = await this.uow.run(tenantId, (repos) => repos.clones.findById(tenantId, cloneId));
    if (!clone || clone.status !== 'revoked' || !clone.providerRef) return null;
    if (clone.revocationPropagationState === 'succeeded') return 'succeeded';
    return this.propagateRevocation(tenantId, clone);
  }

  private async propagateRevocation(
    tenantId: string,
    clone: VoiceCloneRecord,
  ): Promise<'pending' | 'succeeded' | 'failed'> {
    try {
      const result = await this.voiceProvider.revoke(clone.providerRef!);
      const state = result.revoked ? 'succeeded' : 'failed';
      await this.uow.run(tenantId, (repos) =>
        repos.clones.applyRevocationPropagation(tenantId, clone.id, {
          revocationPropagationState: state,
          revocationAttempts: clone.revocationAttempts + 1,
          revocationLastError: state === 'failed' ? 'provider reported not revoked' : null,
        }),
      );
      return state;
    } catch (error) {
      await this.uow.run(tenantId, (repos) =>
        repos.clones.applyRevocationPropagation(tenantId, clone.id, {
          revocationPropagationState: 'failed',
          revocationAttempts: clone.revocationAttempts + 1,
          revocationLastError: error instanceof Error ? error.name : 'unknown_error',
        }),
      );
      return 'failed';
    }
  }

  /** P5.05 AC-3, T08's precondition — read-only, for `governance`'s FF-30 guard. */
  async assertReadyForGeneration(tenantId: string): Promise<{ ok: boolean; reason?: string }> {
    const clone = await this.uow.run(tenantId, (repos) => repos.clones.findMostRecentForTenant(tenantId));
    if (!clone) return { ok: false, reason: 'no_voice_clone' };
    if (clone.status !== 'ready') return { ok: false, reason: `voice_clone_not_ready:${clone.status}` };
    return { ok: true };
  }

  /** `GET /digital-twin/status` (portal-facing, composed by `governance`). */
  async getStatus(
    tenantId: string,
  ): Promise<{ status: VoiceCloneStatus; kind: VoiceCloneKind; verificationState: VoiceCloneRecord['verificationState'] } | null> {
    const clone = await this.uow.run(tenantId, (repos) => repos.clones.findMostRecentForTenant(tenantId));
    if (!clone) return null;
    return { status: clone.status, kind: clone.kind, verificationState: clone.verificationState };
  }
}
