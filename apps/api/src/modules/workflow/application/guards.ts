import { Inject, Injectable } from '@nestjs/common';
import type { ErrorCode } from '@vyra/contracts';
import { CAPABILITY_UNSUPPORTED_REASON } from '@vyra/providers';
import { DigitalTwinService } from '../../digital-twin/application/digital-twin.service';
import { VoiceCloneService } from '../../voice-identity/application/voice-clone.service';
import { GenerationConsentGuard, type GenerationKind } from '../../governance/application/generation-consent-guard';
import { fail, ok, type PreconditionResult } from './transition-types';

/** G-1..G-4 (below) each resolve to one of these — kept explicit so a typo'd code fails to compile. */
const CONSENT_REVOKED: ErrorCode = 'consent_revoked';
const CAPABILITY_UNSUPPORTED: ErrorCode = 'capability_unsupported';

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
      return fail(CONSENT_REVOKED, reason);
    }
  }

  /**
   * G-3 — capability guard. T10 reads the *stored* capability snapshot;
   * Avatar V is never assumed (I-TW2). Delegates to `DigitalTwinService`,
   * which owns the snapshot (module 5).
   */
  async checkCapability(tenantId: string, requirement: string): Promise<PreconditionResult> {
    const result = await this.digitalTwin.assertSupportsCapability(tenantId, requirement);
    if (!result.ok) return fail(CAPABILITY_UNSUPPORTED, result.reason ?? CAPABILITY_UNSUPPORTED_REASON);
    return ok();
  }

  /** T08's "voice clone ready" precondition half — reuses P5.05's own readiness check. */
  async checkVoiceCloneReady(tenantId: string): Promise<PreconditionResult> {
    const result = await this.voiceClone.assertReadyForGeneration(tenantId);
    if (!result.ok) return fail(CAPABILITY_UNSUPPORTED, result.reason ?? 'voice clone not ready');
    return ok();
  }
}
