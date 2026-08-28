import type { CloneState } from '@vyra/contracts';
import type { VoiceCloneKind, VoiceCloneStatus, VoiceVerificationState } from '@vyra/contracts';

/**
 * FF-12 / I-VC1 — the provider adapter's state mapper (P5.08 AC-1).
 *
 * This is the **only** function in the codebase allowed to decide
 * `verification_state`, and it decides it from nothing but the provider's own
 * `CloneState` (`packages/providers`' `VoiceProvider.getCloneState`). No use
 * case, controller, or test-only helper reachable from production code may
 * set `verified`/`ready` any other way — `scripts/fitness/ff-12-voice-
 * verification.mjs` enforces this both by banning bypass phrasing and by
 * restricting where the `voice_clone.verification_state` column is written
 * (`application/voice-clone.service.ts` calls `applyProviderState`, which
 * exists nowhere else).
 *
 * PROFESSIONAL reaches `ready`/`verified` **only** when the provider itself
 * reports `state: 'ready'` (`provider-architecture.md` §4: verification uses
 * "voice-captcha technology to confirm the submitter is the voice owner").
 * INSTANT has no verification step (`not_required`) and follows the
 * provider's `pending`/`ready`/`failed` directly.
 */
export function mapCloneState(
  kind: VoiceCloneKind,
  providerState: CloneState,
): { status: VoiceCloneStatus; verificationState: VoiceVerificationState } {
  switch (providerState.state) {
    case 'revoked':
      return { status: 'revoked', verificationState: kind === 'PROFESSIONAL' ? 'verified' : 'not_required' };
    case 'failed':
      return { status: 'failed', verificationState: kind === 'PROFESSIONAL' ? 'failed' : 'not_required' };
    case 'ready':
      return kind === 'PROFESSIONAL'
        ? { status: 'ready', verificationState: 'verified' }
        : { status: 'ready', verificationState: 'not_required' };
    case 'pending':
    default:
      return kind === 'PROFESSIONAL'
        ? { status: 'awaiting_verification', verificationState: 'pending' }
        : { status: 'training', verificationState: 'not_required' };
  }
}
