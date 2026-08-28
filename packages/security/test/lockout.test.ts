import { describe, expect, it } from 'vitest';
import { clearLockout, isLocked, recordFailedAttempt, type LockoutConfig } from '../src/lockout';

/** P3.04 AC-1 — brute-force lockout. */

const CONFIG: LockoutConfig = { maxAttempts: 3, lockoutDurationMs: 60_000 };
const NOW = new Date('2026-01-01T00:00:00Z');

describe('recordFailedAttempt', () => {
  it('increments the counter below the threshold without locking', () => {
    const d1 = recordFailedAttempt({ failedAttempts: 0, lockedUntil: null }, CONFIG, NOW);
    expect(d1.locked).toBe(false);
    expect(d1.next.failedAttempts).toBe(1);

    const d2 = recordFailedAttempt(d1.next, CONFIG, NOW);
    expect(d2.locked).toBe(false);
    expect(d2.next.failedAttempts).toBe(2);
  });

  it('EX-P3-03: locks out at the configured threshold, not before or after', () => {
    let state = { failedAttempts: 0, lockedUntil: null as Date | null };
    for (let i = 0; i < CONFIG.maxAttempts - 1; i += 1) {
      const d = recordFailedAttempt(state, CONFIG, NOW);
      expect(d.locked).toBe(false);
      state = d.next;
    }
    const final = recordFailedAttempt(state, CONFIG, NOW);
    expect(final.locked).toBe(true);
    expect(final.next.lockedUntil).toEqual(new Date(NOW.getTime() + CONFIG.lockoutDurationMs));
  });

  it('does not extend the lock or increment further once already locked', () => {
    const locked = {
      failedAttempts: 10,
      lockedUntil: new Date(NOW.getTime() + 30_000),
    };
    const decision = recordFailedAttempt(locked, CONFIG, NOW);
    expect(decision.locked).toBe(true);
    expect(decision.next).toBe(locked); // unchanged
  });

  it('a lock that has expired is no longer reported as locked', () => {
    const expired = { failedAttempts: 10, lockedUntil: new Date(NOW.getTime() - 1) };
    expect(isLocked(expired, NOW)).toBe(false);
  });
});

describe('clearLockout', () => {
  it('resets both counters on successful authentication', () => {
    expect(clearLockout()).toEqual({ failedAttempts: 0, lockedUntil: null });
  });
});

describe('isLocked', () => {
  it('is true only strictly before lockedUntil', () => {
    const state = { failedAttempts: 5, lockedUntil: new Date(NOW.getTime() + 1) };
    expect(isLocked(state, NOW)).toBe(true);
    expect(isLocked(state, new Date(NOW.getTime() + 1))).toBe(false);
  });

  it('is false when lockedUntil is null', () => {
    expect(isLocked({ failedAttempts: 5, lockedUntil: null }, NOW)).toBe(false);
  });
});
