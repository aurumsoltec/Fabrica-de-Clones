import { isBreakerEligible, isRetryable, type ProviderVendor } from '@vyra/contracts';
import { ProviderError, isProviderError } from './errors';
import {
  jitteredDelayMs,
  type CircuitBreakerPolicy,
  type ProviderLimits,
  type RetryPolicy,
} from './limits';

/**
 * Retry, backoff and circuit breaking as **framework** behaviour
 * (`provider-architecture.md` §5, P4.03).
 *
 * Adapters contain no retry code at all. Putting it here means a new adapter
 * inherits the policy rather than re-implementing it slightly differently, and
 * that the policy is configurable per port rather than compiled in (AC-1, AC-4).
 */

export const BREAKER_STATES = ['closed', 'open', 'half_open'] as const;
export type BreakerState = (typeof BREAKER_STATES)[number];

/** AC-3 — breaker state is observable, not internal bookkeeping. */
export interface BreakerSnapshot {
  readonly state: BreakerState;
  readonly consecutiveFailures: number;
  readonly openedAt: number | null;
  readonly halfOpenSuccesses: number;
}

export class CircuitBreaker {
  private state: BreakerState = 'closed';
  private consecutiveFailures = 0;
  private openedAt: number | null = null;
  private halfOpenSuccesses = 0;

  constructor(
    private readonly policy: CircuitBreakerPolicy,
    private readonly now: () => number = Date.now,
  ) {}

  snapshot(): BreakerSnapshot {
    return {
      state: this.currentState(),
      consecutiveFailures: this.consecutiveFailures,
      openedAt: this.openedAt,
      halfOpenSuccesses: this.halfOpenSuccesses,
    };
  }

  /** Open circuits transition to half-open once the cooldown has elapsed. */
  private currentState(): BreakerState {
    if (this.state === 'open' && this.openedAt !== null) {
      if (this.now() - this.openedAt >= this.policy.cooldownMs) return 'half_open';
    }
    return this.state;
  }

  /** Whether a call may proceed right now. */
  canAttempt(): boolean {
    const state = this.currentState();
    if (state === 'open') return false;
    if (state === 'half_open' && this.state === 'open') {
      // Promote lazily so the trial call is recorded against half-open.
      this.state = 'half_open';
      this.halfOpenSuccesses = 0;
    }
    return true;
  }

  recordSuccess(): void {
    if (this.currentState() === 'half_open') {
      this.halfOpenSuccesses += 1;
      if (this.halfOpenSuccesses >= this.policy.halfOpenSuccessesToClose) this.close();
      return;
    }
    this.close();
  }

  /** Only breaker-eligible classes count towards opening (§5). */
  recordFailure(error: unknown): void {
    if (!isProviderError(error) || !isBreakerEligible(error.errorClass)) return;

    if (this.currentState() === 'half_open') {
      this.open();
      return;
    }

    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.policy.failureThreshold) this.open();
  }

  private open(): void {
    this.state = 'open';
    this.openedAt = this.now();
    this.halfOpenSuccesses = 0;
  }

  private close(): void {
    this.state = 'closed';
    this.consecutiveFailures = 0;
    this.openedAt = null;
    this.halfOpenSuccesses = 0;
  }
}

/** Raised when the breaker refuses a call before it reaches the provider. */
export function circuitOpenError(vendor: ProviderVendor): ProviderError {
  return new ProviderError(vendor, {
    class: 'unavailable',
    message: 'The provider circuit is open.',
    // Nothing was sent, so nothing was produced.
    producedNoGeneration: true,
  });
}

export interface ExecuteOptions {
  vendor: ProviderVendor;
  limits: ProviderLimits;
  breaker?: CircuitBreaker;
  /** Injected in tests so retries do not actually sleep. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Observability hook; never receives a secret. */
  onRetry?: (info: { attempt: number; delayMs: number; errorClass: string }) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Run `operation` under the configured retry, backoff and breaker policy.
 *
 * Only classes the taxonomy marks retryable are retried; a terminal failure is
 * rethrown immediately (AC-2). Retrying an authentication error would not heal
 * it, and retrying a quota error spends money to fail again.
 */
export async function executeWithResilience<T>(
  operation: () => Promise<T>,
  options: ExecuteOptions,
): Promise<T> {
  const { vendor, limits } = options;
  const retry: RetryPolicy = limits.retry;
  const breaker = options.breaker;
  const sleep = options.sleep ?? defaultSleep;

  if (breaker && !breaker.canAttempt()) throw circuitOpenError(vendor);

  let lastError: unknown;

  for (let attempt = 1; attempt <= retry.maxAttempts; attempt += 1) {
    try {
      const result = await operation();
      breaker?.recordSuccess();
      return result;
    } catch (error) {
      lastError = error;
      breaker?.recordFailure(error);

      const retryable = isProviderError(error) && isRetryable(error.errorClass);
      const attemptsLeft = attempt < retry.maxAttempts;
      if (!retryable || !attemptsLeft) throw error;

      // Honour Retry-After when the provider supplied one (§5), otherwise back off.
      const retryAfter = isProviderError(error) ? error.failure.retryAfterSeconds : undefined;
      const delayMs =
        retryAfter !== undefined
          ? Math.min(retryAfter * 1000, retry.maxDelayMs)
          : jitteredDelayMs(retry, attempt, options.random);

      options.onRetry?.({
        attempt,
        delayMs,
        errorClass: isProviderError(error) ? error.errorClass : 'unknown',
      });

      if (breaker && !breaker.canAttempt()) throw circuitOpenError(vendor);
      await sleep(delayMs);
    }
  }

  throw lastError;
}
