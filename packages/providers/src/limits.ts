import { z } from 'zod';
import type { ProviderVendor } from '@vyra/contracts';

/**
 * Provider limits as configuration — `provider-architecture.md` §5, FF-13
 * (P4.03 AC-4, P4.08).
 *
 * "Concurrency limits, rate limits and retry budgets are **configuration per
 *  provider per environment**, never hardcoded (brief §10, FF-13)."
 *
 * Every number the framework uses comes from here. A literal in adapter or
 * domain code fails FF-13, which is why defaults live in this schema rather
 * than as fallbacks scattered through call sites (P4.08 AC-3: absence must not
 * be a silent zero).
 */

export const retryPolicySchema = z.object({
  /** Total attempts including the first. 1 disables retry. */
  maxAttempts: z.number().int().min(1).max(10),
  /** First backoff delay, milliseconds. */
  initialDelayMs: z.number().int().min(0).max(60_000),
  /** Multiplier applied per attempt. */
  backoffMultiplier: z.number().min(1).max(10),
  /** Ceiling for a single delay, milliseconds. */
  maxDelayMs: z.number().int().min(0).max(300_000),
  /**
   * Jitter as a fraction of the computed delay (0 = none, 1 = full).
   *
   * Without jitter, every worker that failed at the same moment retries at the
   * same moment and re-creates the thundering herd that caused the outage.
   */
  jitterRatio: z.number().min(0).max(1),
});
export type RetryPolicy = z.infer<typeof retryPolicySchema>;

export const circuitBreakerPolicySchema = z.object({
  /** Consecutive breaker-eligible failures before the circuit opens (§5). */
  failureThreshold: z.number().int().min(1).max(100),
  /** How long the circuit stays open before a half-open trial, milliseconds. */
  cooldownMs: z.number().int().min(0).max(600_000),
  /** Successes required in half-open before closing again. */
  halfOpenSuccessesToClose: z.number().int().min(1).max(20),
});
export type CircuitBreakerPolicy = z.infer<typeof circuitBreakerPolicySchema>;

export const providerLimitsSchema = z.object({
  /** Per-request timeout, milliseconds. */
  requestTimeoutMs: z.number().int().min(100).max(600_000),
  /** Maximum in-flight requests to this provider. */
  maxConcurrency: z.number().int().min(1).max(1_000),
  /** Client-side rate limit, requests per second. */
  requestsPerSecond: z.number().min(0.01).max(10_000),
  /** Page size used when the provider paginates. */
  pageSize: z.number().int().min(1).max(1_000),
  retry: retryPolicySchema,
  breaker: circuitBreakerPolicySchema,
});
export type ProviderLimits = z.infer<typeof providerLimitsSchema>;

/**
 * Baseline defaults.
 *
 * These are *configuration defaults*, not literals in adapter code: FF-13
 * forbids a numeric provider limit appearing in an adapter or the domain, and
 * P4.08 AC-3 requires a default so that a missing key is not a silent zero.
 * Per-environment overrides layer on top.
 */
export const DEFAULT_PROVIDER_LIMITS: ProviderLimits = Object.freeze({
  requestTimeoutMs: 30_000,
  maxConcurrency: 8,
  requestsPerSecond: 5,
  pageSize: 50,
  retry: Object.freeze({
    maxAttempts: 3,
    initialDelayMs: 500,
    backoffMultiplier: 2,
    maxDelayMs: 30_000,
    jitterRatio: 0.2,
  }),
  breaker: Object.freeze({
    failureThreshold: 5,
    cooldownMs: 30_000,
    halfOpenSuccessesToClose: 2,
  }),
}) as ProviderLimits;

export type ProviderLimitsMap = Partial<Record<ProviderVendor, Partial<ProviderLimits>>>;

/** Resolve the effective limits for a vendor, validating the merged result. */
export function resolveLimits(
  vendor: ProviderVendor,
  overrides: ProviderLimitsMap = {},
): ProviderLimits {
  const override = overrides[vendor] ?? {};
  return providerLimitsSchema.parse({
    ...DEFAULT_PROVIDER_LIMITS,
    ...override,
    retry: { ...DEFAULT_PROVIDER_LIMITS.retry, ...(override.retry ?? {}) },
    breaker: { ...DEFAULT_PROVIDER_LIMITS.breaker, ...(override.breaker ?? {}) },
  });
}

/** Backoff delay for `attempt` (1-based), before jitter. */
export function backoffDelayMs(policy: RetryPolicy, attempt: number): number {
  const raw = policy.initialDelayMs * policy.backoffMultiplier ** Math.max(0, attempt - 1);
  return Math.min(Math.round(raw), policy.maxDelayMs);
}

/**
 * Apply jitter deterministically given a random source.
 *
 * `random` is injected so tests assert the jitter *window* rather than a fixed
 * value — a retry harness that only ever tests the midpoint has not tested
 * jitter at all.
 */
export function jitteredDelayMs(
  policy: RetryPolicy,
  attempt: number,
  random: () => number = Math.random,
): number {
  const base = backoffDelayMs(policy, attempt);
  if (policy.jitterRatio === 0) return base;
  const spread = base * policy.jitterRatio;
  // Centred on `base`, within ±spread, clamped to the configured ceiling.
  const delta = (random() * 2 - 1) * spread;
  return Math.max(0, Math.min(policy.maxDelayMs, Math.round(base + delta)));
}
