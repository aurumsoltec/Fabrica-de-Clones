/**
 * In-process rate limiting — `security-architecture.md` §1.2, `api-contracts.md`
 * §8, P3.04 AC-2.
 *
 * "Distributed rate limiting with Redis - excluded by ADR-0026" (P3.04 out of
 * scope): a single VYRA API process serves the whole MVP, so a fixed-window
 * counter held in process memory is the sanctioned mechanism, not a
 * simplification of one.
 *
 * Two independent limiters are expected in practice — one keyed by source IP,
 * one keyed by account identity (`api-contracts.md` §8: "per IP + per
 * account") — so that neither alone can be defeated: an attacker rotating IPs
 * still trips the per-account limiter, and an attacker spraying many accounts
 * from one IP still trips the per-IP limiter.
 */

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** Requests remaining in the current window when `allowed`. */
  remaining: number;
  /** Milliseconds until the window resets. */
  resetMs: number;
}

interface Bucket {
  count: number;
  windowStart: number;
}

/**
 * A fixed-window limiter over an arbitrary string key.
 *
 * `now` is injectable so tests can drive window boundaries deterministically
 * without a real clock (P3.04's class 13 suite proves the boundary, not just
 * the steady state).
 */
export class FixedWindowRateLimiter {
  readonly #buckets = new Map<string, Bucket>();

  constructor(
    private readonly config: RateLimitConfig,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Record one attempt for `key` and report whether it is within the limit.
   *
   * AC-2 of P3.04: "attempts above the limit leave off being evaluated
   * normally" — a caller that receives `allowed: false` must stop before doing
   * the work the limit exists to gate (e.g. a password comparison), not merely
   * report the rejection after doing it anyway.
   */
  consume(key: string): RateLimitDecision {
    const now = this.now();
    const bucket = this.#buckets.get(key);

    if (!bucket || now - bucket.windowStart >= this.config.windowMs) {
      this.#buckets.set(key, { count: 1, windowStart: now });
      return { allowed: true, remaining: this.config.maxRequests - 1, resetMs: this.config.windowMs };
    }

    const resetMs = this.config.windowMs - (now - bucket.windowStart);
    if (bucket.count >= this.config.maxRequests) {
      return { allowed: false, remaining: 0, resetMs };
    }

    bucket.count += 1;
    return { allowed: true, remaining: this.config.maxRequests - bucket.count, resetMs };
  }

  /** Observability / test only. */
  peek(key: string): Bucket | undefined {
    return this.#buckets.get(key);
  }

  reset(key: string): void {
    this.#buckets.delete(key);
  }

  /** Drop windows that have fully elapsed, so long-lived processes don't leak memory. */
  sweep(): void {
    const now = this.now();
    for (const [key, bucket] of this.#buckets) {
      if (now - bucket.windowStart >= this.config.windowMs) this.#buckets.delete(key);
    }
  }
}
