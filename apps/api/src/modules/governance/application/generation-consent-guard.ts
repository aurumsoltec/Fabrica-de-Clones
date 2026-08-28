import { Inject, Injectable } from '@nestjs/common';
import { DigitalTwinService } from '../../digital-twin/application/digital-twin.service';
import { VoiceCloneService } from '../../voice-identity/application/voice-clone.service';
import { ConsentInactiveError, GenerationBlockedError } from '../domain/errors';
import { ConsentService } from './consent.service';

export type GenerationKind = 'voice' | 'video';

/**
 * FF-30's runtime primitive (P5.07) — `security-architecture.md` §11,
 * I-GV1: "No `GenerationAttempt` may start unless an active, unexpired
 * `Consent` covers the requested scope. Enforced as a guard, not a UI
 * check."
 *
 * This is the **only** sanctioned way to authorise a generation. A future
 * generation entry point (P11 — T08 voice, T10 video) must call
 * `assertGenerationAllowed` and carry the `@GenerationEntryPoint` marker
 * (`common/guards/generation-entry-point.decorator.ts`) so
 * `scripts/fitness/ff-30-consent-guard.mjs` can verify it did, mechanically,
 * the same way `@Guard` and FF-17 verify authorization (P3.07).
 *
 * AC-4 — evaluates consent, twin state and voice clone state together, not
 * consent alone: video needs an active twin, voice needs a ready clone, and
 * both need active consent regardless of kind.
 */
@Injectable()
export class GenerationConsentGuard {
  constructor(
    @Inject(ConsentService) private readonly consent: ConsentService,
    @Inject(DigitalTwinService) private readonly digitalTwin: DigitalTwinService,
    @Inject(VoiceCloneService) private readonly voiceClone: VoiceCloneService,
  ) {}

  /**
   * `requestedUse` — the scope category this specific generation falls
   * under (e.g. `"marketing_video"`); checked against the owner's consent
   * (I-GV1). `kind` — which provider half must also be ready (AC-4).
   */
  async assertGenerationAllowed(
    tenantId: string,
    identityOwnerId: string,
    kind: GenerationKind,
    requestedUse: string,
  ): Promise<void> {
    const guardReason = await this.consent.checkGuardReason(tenantId, identityOwnerId, requestedUse);
    if (guardReason) throw new ConsentInactiveError(guardReason);

    const result =
      kind === 'video'
        ? await this.digitalTwin.assertActiveForGeneration(tenantId)
        : await this.voiceClone.assertReadyForGeneration(tenantId);

    if (!result.ok) throw new GenerationBlockedError(result.reason ?? 'unknown');
  }
}
