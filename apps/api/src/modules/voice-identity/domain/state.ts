import type { VoiceCloneStatus } from '@vyra/contracts';

/**
 * Voice Clone lifecycle — `workflows-state-machines.md` §4 (P5.05 AC-1).
 *
 * `draft → awaiting_verification → training → ready → (suspended) → revoked`,
 * plus `failed`. INSTANT skips `training` entirely ("may move
 * `awaiting_verification` → `ready` once the provider returns a usable
 * voice"); PROFESSIONAL must pass `training` after verification.
 */
export const VOICE_CLONE_TRANSITIONS: Readonly<Record<VoiceCloneStatus, readonly VoiceCloneStatus[]>> = {
  draft: ['awaiting_verification', 'failed'],
  awaiting_verification: ['training', 'ready', 'failed'],
  training: ['ready', 'failed'],
  ready: ['suspended', 'revoked'],
  suspended: ['ready', 'revoked'],
  revoked: [],
  failed: [],
};

export function isVoiceCloneTransitionAllowed(from: VoiceCloneStatus, to: VoiceCloneStatus): boolean {
  return VOICE_CLONE_TRANSITIONS[from].includes(to);
}
