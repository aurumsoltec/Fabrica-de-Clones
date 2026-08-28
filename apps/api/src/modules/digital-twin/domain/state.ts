import type { DigitalTwinStatus } from '@vyra/contracts';

/**
 * Digital Twin lifecycle — `workflows-state-machines.md` §3 (P5.04 AC-1).
 *
 * Pure transition table: no I/O, no provider call. `InvalidTwinTransitionError`
 * is thrown by the caller when a requested move is not in this table — kept
 * here rather than scattered through the service so every allowed and
 * forbidden transition is visible in one place.
 */
export const TWIN_TRANSITIONS: Readonly<Record<DigitalTwinStatus, readonly DigitalTwinStatus[]>> = {
  draft: ['provisioning', 'failed'],
  provisioning: ['active', 'failed'],
  active: ['suspended', 'revoked'],
  suspended: ['active', 'revoked'],
  revoked: [],
  failed: [],
};

export function isTwinTransitionAllowed(from: DigitalTwinStatus, to: DigitalTwinStatus): boolean {
  return TWIN_TRANSITIONS[from].includes(to);
}

/** I-GV3 / `workflows-state-machines.md` §3 — `revoked` is terminal. */
export const isTwinTerminal = (status: DigitalTwinStatus): boolean =>
  TWIN_TRANSITIONS[status].length === 0;
