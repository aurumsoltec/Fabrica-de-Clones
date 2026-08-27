import { describe, expect, it } from 'vitest';
import { FixedWindowRateLimiter } from '../src/rate-limiter';

/** P3.04 AC-2 — rate limiting applies per identity and per source. */

describe('FixedWindowRateLimiter', () => {
  it('allows up to maxRequests within the window', () => {
    const now = 1_000_000;
    const limiter = new FixedWindowRateLimiter({ windowMs: 60_000, maxRequests: 3 }, () => now);

    expect(limiter.consume('k').allowed).toBe(true);
    expect(limiter.consume('k').allowed).toBe(true);
    expect(limiter.consume('k').allowed).toBe(true);
  });

  it('denies once the limit is exceeded, and does not keep incrementing', () => {
    const now = 0;
    const limiter = new FixedWindowRateLimiter({ windowMs: 60_000, maxRequests: 2 }, () => now);

    limiter.consume('k');
    limiter.consume('k');
    const third = limiter.consume('k');
    const fourth = limiter.consume('k');

    expect(third.allowed).toBe(false);
    expect(fourth.allowed).toBe(false);
    expect(limiter.peek('k')?.count).toBe(2); // never incremented past the limit
  });

  it('resets after the window elapses', () => {
    let now = 0;
    const limiter = new FixedWindowRateLimiter({ windowMs: 1_000, maxRequests: 1 }, () => now);

    expect(limiter.consume('k').allowed).toBe(true);
    expect(limiter.consume('k').allowed).toBe(false);

    now = 1_001;
    expect(limiter.consume('k').allowed).toBe(true);
  });

  it('tracks distinct keys independently (per-IP vs per-account isolation)', () => {
    const now = 0;
    const limiter = new FixedWindowRateLimiter({ windowMs: 60_000, maxRequests: 1 }, () => now);

    expect(limiter.consume('ip:1.2.3.4').allowed).toBe(true);
    expect(limiter.consume('account:alice').allowed).toBe(true);
    expect(limiter.consume('ip:1.2.3.4').allowed).toBe(false);
    expect(limiter.consume('account:bob').allowed).toBe(true);
  });

  it('reports remaining requests and reset time', () => {
    const now = 0;
    const limiter = new FixedWindowRateLimiter({ windowMs: 10_000, maxRequests: 5 }, () => now);
    const first = limiter.consume('k');
    expect(first.remaining).toBe(4);
    expect(first.resetMs).toBe(10_000);
  });

  it('sweep drops fully-elapsed windows', () => {
    let now = 0;
    const limiter = new FixedWindowRateLimiter({ windowMs: 100, maxRequests: 1 }, () => now);
    limiter.consume('k');
    expect(limiter.peek('k')).toBeDefined();
    now = 200;
    limiter.sweep();
    expect(limiter.peek('k')).toBeUndefined();
  });
});
