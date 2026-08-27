/**
 * Brute-force lockout policy — `security-architecture.md` §1.2, P3.04 AC-1.
 *
 * "Per-account failed-attempt counter with progressive delay and temporary
 * lock (`failed_attempts`, `locked_until`)." This module is the pure decision
 * function over that pair of columns; the repository that reads/writes them
 * lives in `apps/api/src/modules/identity/infrastructure`.
 */

export interface LockoutConfig {
  maxAttempts: number;
  /** How long an account stays locked once `maxAttempts` is reached. */
  lockoutDurationMs: number;
}

export interface LockoutState {
  failedAttempts: number;
  lockedUntil: Date | null;
}

export interface LockoutDecision {
  /** `true` when the account must be treated as locked right now. */
  locked: boolean;
  /** The state to persist after this decision — always written back. */
  next: LockoutState;
}

/** Is `state` currently locked, as of `now`? Pure predicate, no mutation. */
export function isLocked(state: LockoutState, now: Date): boolean {
  return state.lockedUntil !== null && state.lockedUntil.getTime() > now.getTime();
}

/**
 * Apply one failed authentication attempt.
 *
 * If the account is already locked, the counter is deliberately **not**
 * incremented further and the lock is not extended — P3.04 AC-1 requires a
 * bounded lockout, not an ever-growing one from an attacker who keeps trying
 * against a target that is already locked.
 */
export function recordFailedAttempt(
  state: LockoutState,
  config: LockoutConfig,
  now: Date,
): LockoutDecision {
  if (isLocked(state, now)) {
    return { locked: true, next: state };
  }

  const failedAttempts = state.failedAttempts + 1;
  if (failedAttempts >= config.maxAttempts) {
    return {
      locked: true,
      next: {
        failedAttempts,
        lockedUntil: new Date(now.getTime() + config.lockoutDurationMs),
      },
    };
  }

  return { locked: false, next: { failedAttempts, lockedUntil: null } };
}

/** A successful authentication clears both counters (P3.04 AC-1). */
export function clearLockout(): LockoutState {
  return { failedAttempts: 0, lockedUntil: null };
}
