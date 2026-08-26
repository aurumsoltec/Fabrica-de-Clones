import { describe, expect, it, vi } from 'vitest';
import type { CapabilitySet, ProviderRef } from '@vyra/contracts';
import {
  CircuitBreaker,
  DEFAULT_PROVIDER_LIMITS,
  InMemoryCapabilityRegistry,
  CAPABILITY_UNSUPPORTED_REASON,
  ProviderError,
  backoffDelayMs,
  executeWithResilience,
  jitteredDelayMs,
  normaliseProviderError,
  resolveLimits,
  type ProviderLimits,
} from '../src/index';

/**
 * P4.03 verification gate — "Class 4 suite plus the retry harness reused by
 * class 9 in P7.10."
 * P4.04 verification gate — "Class 4 suite covering supported and unsupported
 * capability fixtures."
 */

const limits = (overrides: Partial<ProviderLimits> = {}): ProviderLimits =>
  resolveLimits('mock', { mock: overrides });

/** No real sleeping: a retry suite that waits is a slow suite nobody runs. */
const noSleep = async () => {};

describe('P4.03 AC-1 — retry with exponential backoff and jitter', () => {
  it('retries a retryable failure up to maxAttempts', async () => {
    let calls = 0;
    const operation = vi.fn(async () => {
      calls += 1;
      if (calls < 3) throw normaliseProviderError('mock', { status: 503 });
      return 'ok';
    });

    const result = await executeWithResilience(operation, {
      vendor: 'mock',
      limits: limits({ retry: { ...DEFAULT_PROVIDER_LIMITS.retry, maxAttempts: 3 } }),
      sleep: noSleep,
    });

    expect(result).toBe('ok');
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('gives up after maxAttempts and rethrows the last error', async () => {
    const operation = vi.fn(async () => {
      throw normaliseProviderError('mock', { status: 503 });
    });

    await expect(
      executeWithResilience(operation, {
        vendor: 'mock',
        limits: limits({ retry: { ...DEFAULT_PROVIDER_LIMITS.retry, maxAttempts: 2 } }),
        sleep: noSleep,
      }),
    ).rejects.toBeInstanceOf(ProviderError);

    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('backs off exponentially, capped by maxDelayMs', () => {
    const policy = { ...DEFAULT_PROVIDER_LIMITS.retry, initialDelayMs: 100, backoffMultiplier: 2, maxDelayMs: 500 };
    expect(backoffDelayMs(policy, 1)).toBe(100);
    expect(backoffDelayMs(policy, 2)).toBe(200);
    expect(backoffDelayMs(policy, 3)).toBe(400);
    expect(backoffDelayMs(policy, 4)).toBe(500); // capped
    expect(backoffDelayMs(policy, 10)).toBe(500);
  });

  it('applies jitter within the configured window, not a fixed value', () => {
    const policy = { ...DEFAULT_PROVIDER_LIMITS.retry, initialDelayMs: 1000, jitterRatio: 0.2, maxDelayMs: 60_000 };
    // random() = 0 -> lower bound, 1 -> upper bound, 0.5 -> centre.
    expect(jitteredDelayMs(policy, 1, () => 0)).toBe(800);
    expect(jitteredDelayMs(policy, 1, () => 1)).toBe(1200);
    expect(jitteredDelayMs(policy, 1, () => 0.5)).toBe(1000);
  });

  it('with jitterRatio 0 the delay is exact', () => {
    const policy = { ...DEFAULT_PROVIDER_LIMITS.retry, initialDelayMs: 250, jitterRatio: 0 };
    expect(jitteredDelayMs(policy, 1, () => 0.99)).toBe(250);
  });

  it('honours Retry-After over computed backoff', async () => {
    const delays: number[] = [];
    let calls = 0;
    await executeWithResilience(
      async () => {
        calls += 1;
        if (calls === 1) throw normaliseProviderError('mock', { status: 429, retryAfterSeconds: 2 });
        return 'ok';
      },
      {
        vendor: 'mock',
        limits: limits(),
        sleep: async (ms) => { delays.push(ms); },
      },
    );
    expect(delays).toEqual([2000]);
  });
});

describe('P4.03 AC-2 — only retryable classes are retried', () => {
  it.each([
    ['authentication', 401],
    ['quota_exceeded', 402],
    ['rejected', 400],
  ])('never retries %s', async (_label, status) => {
    const operation = vi.fn(async () => {
      throw normaliseProviderError('mock', { status });
    });

    await expect(
      executeWithResilience(operation, { vendor: 'mock', limits: limits(), sleep: noSleep }),
    ).rejects.toBeInstanceOf(ProviderError);

    expect(operation, 'a terminal failure must not be retried').toHaveBeenCalledTimes(1);
  });

  it('never retries an unknown class — it could spend money in a loop', async () => {
    const operation = vi.fn(async () => {
      throw normaliseProviderError('mock', { status: 418 });
    });
    await expect(
      executeWithResilience(operation, { vendor: 'mock', limits: limits(), sleep: noSleep }),
    ).rejects.toBeInstanceOf(ProviderError);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('does not retry a non-provider error', async () => {
    const operation = vi.fn(async () => {
      throw new TypeError('bug in our own code');
    });
    await expect(
      executeWithResilience(operation, { vendor: 'mock', limits: limits(), sleep: noSleep }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(operation).toHaveBeenCalledTimes(1);
  });
});

describe('P4.03 AC-3 — the circuit breaker opens and its state is observable', () => {
  const policy = { failureThreshold: 3, cooldownMs: 1_000, halfOpenSuccessesToClose: 2 };

  it('starts closed', () => {
    expect(new CircuitBreaker(policy).snapshot().state).toBe('closed');
  });

  it('opens after the configured consecutive breaker-eligible failures', () => {
    const breaker = new CircuitBreaker(policy);
    for (let i = 0; i < 3; i += 1) {
      breaker.recordFailure(normaliseProviderError('mock', { status: 503 }));
    }
    expect(breaker.snapshot().state).toBe('open');
    expect(breaker.canAttempt()).toBe(false);
  });

  it('only breaker-eligible classes count towards opening (§5)', () => {
    const breaker = new CircuitBreaker(policy);
    for (let i = 0; i < 10; i += 1) {
      // rejected is terminal, not breaker-eligible.
      breaker.recordFailure(normaliseProviderError('mock', { status: 400 }));
    }
    expect(breaker.snapshot().state).toBe('closed');
  });

  it('half-opens after the cooldown', () => {
    let now = 0;
    const breaker = new CircuitBreaker(policy, () => now);
    for (let i = 0; i < 3; i += 1) breaker.recordFailure(normaliseProviderError('mock', { status: 503 }));
    expect(breaker.snapshot().state).toBe('open');

    now += 1_000;
    expect(breaker.snapshot().state).toBe('half_open');
    expect(breaker.canAttempt()).toBe(true);
  });

  it('closes again after the configured half-open successes', () => {
    let now = 0;
    const breaker = new CircuitBreaker(policy, () => now);
    for (let i = 0; i < 3; i += 1) breaker.recordFailure(normaliseProviderError('mock', { status: 503 }));
    now += 1_000;
    breaker.canAttempt();
    breaker.recordSuccess();
    expect(breaker.snapshot().state).toBe('half_open');
    breaker.recordSuccess();
    expect(breaker.snapshot().state).toBe('closed');
  });

  it('re-opens immediately if the half-open trial fails', () => {
    let now = 0;
    const breaker = new CircuitBreaker(policy, () => now);
    for (let i = 0; i < 3; i += 1) breaker.recordFailure(normaliseProviderError('mock', { status: 503 }));
    now += 1_000;
    breaker.canAttempt();
    breaker.recordFailure(normaliseProviderError('mock', { status: 503 }));
    expect(breaker.snapshot().state).toBe('open');
  });

  it('refuses the call before it reaches the provider when open', async () => {
    const breaker = new CircuitBreaker(policy);
    for (let i = 0; i < 3; i += 1) breaker.recordFailure(normaliseProviderError('mock', { status: 503 }));

    const operation = vi.fn(async () => 'never');
    await expect(
      executeWithResilience(operation, { vendor: 'mock', limits: limits(), breaker, sleep: noSleep }),
    ).rejects.toMatchObject({ failure: { class: 'unavailable', producedNoGeneration: true } });

    expect(operation, 'the provider must not be called while open').not.toHaveBeenCalled();
  });
});

describe('P4.03 AC-4 — thresholds come from configuration, not literals', () => {
  it('resolves defaults when a vendor has no override', () => {
    expect(resolveLimits('heygen')).toEqual(DEFAULT_PROVIDER_LIMITS);
  });

  it('layers a per-vendor override over the defaults', () => {
    const resolved = resolveLimits('heygen', { heygen: { requestsPerSecond: 1 } });
    expect(resolved.requestsPerSecond).toBe(1);
    expect(resolved.pageSize).toBe(DEFAULT_PROVIDER_LIMITS.pageSize);
  });

  it('validates the merged result rather than trusting it', () => {
    expect(() => resolveLimits('heygen', { heygen: { maxConcurrency: 0 } })).toThrow();
    expect(() => resolveLimits('heygen', { heygen: { requestTimeoutMs: -1 } })).toThrow();
  });

  it('a missing key is a default, never a silent zero (P4.08 AC-3)', () => {
    const resolved = resolveLimits('tiktok', { tiktok: {} });
    expect(resolved.retry.maxAttempts).toBeGreaterThan(0);
    expect(resolved.requestTimeoutMs).toBeGreaterThan(0);
    expect(resolved.breaker.failureThreshold).toBeGreaterThan(0);
  });
});

describe('P4.04 — capability registry (provider-architecture.md §2)', () => {
  const AVATAR_A: ProviderRef = { vendor: 'heygen', externalId: 'look-a' };
  const AVATAR_B: ProviderRef = { vendor: 'heygen', externalId: 'look-b' };

  const setFor = (ref: ProviderRef, supported: boolean): CapabilitySet => ({
    ref,
    capabilities: [{ name: 'avatar-v', supported }],
    resolvedAt: new Date(0).toISOString(),
  });

  it('AC-1 — capabilities are per provider entity, not global (ASM-HG01)', async () => {
    const registry = new InMemoryCapabilityRegistry({
      ttlMs: 60_000,
      resolver: async (ref) => setFor(ref, ref.externalId === 'look-a'),
    });

    await expect(registry.assertSupports(AVATAR_A, 'avatar-v')).resolves.toBeUndefined();
    await expect(registry.assertSupports(AVATAR_B, 'avatar-v')).rejects.toBeInstanceOf(ProviderError);
  });

  it('AC-1 — caches per entity and does not re-resolve within the TTL', async () => {
    const resolver = vi.fn(async (ref: ProviderRef) => setFor(ref, true));
    const registry = new InMemoryCapabilityRegistry({ ttlMs: 60_000, resolver });

    await registry.resolve(AVATAR_A);
    await registry.resolve(AVATAR_A);
    expect(resolver).toHaveBeenCalledTimes(1);

    await registry.resolve(AVATAR_B);
    expect(resolver).toHaveBeenCalledTimes(2);
    expect(registry.size()).toBe(2);
  });

  it('re-resolves once the TTL has elapsed', async () => {
    let now = 0;
    const resolver = vi.fn(async (ref: ProviderRef) => setFor(ref, true));
    const registry = new InMemoryCapabilityRegistry({ ttlMs: 1_000, resolver, now: () => now });

    await registry.resolve(AVATAR_A);
    now += 1_001;
    await registry.resolve(AVATAR_A);
    expect(resolver).toHaveBeenCalledTimes(2);
  });

  it('AC-2 — an unsupported capability is refused before submission', async () => {
    const registry = new InMemoryCapabilityRegistry({
      ttlMs: 60_000,
      resolver: async (ref) => setFor(ref, false),
    });
    await expect(registry.assertSupports(AVATAR_A, 'avatar-v')).rejects.toMatchObject({
      failure: { class: 'rejected', producedNoGeneration: true },
    });
  });

  it('AC-2 — an ABSENT capability is refused too, never silently downgraded (§2)', async () => {
    const registry = new InMemoryCapabilityRegistry({
      ttlMs: 60_000,
      resolver: async (ref) => ({ ref, capabilities: [], resolvedAt: new Date(0).toISOString() }),
    });
    await expect(registry.assertSupports(AVATAR_A, 'avatar-v')).rejects.toBeInstanceOf(ProviderError);
  });

  it('AC-3 — invalidation is explicit', async () => {
    const resolver = vi.fn(async (ref: ProviderRef) => setFor(ref, true));
    const registry = new InMemoryCapabilityRegistry({ ttlMs: 60_000, resolver });

    await registry.resolve(AVATAR_A);
    await registry.invalidate(AVATAR_A);
    await registry.resolve(AVATAR_A);
    expect(resolver).toHaveBeenCalledTimes(2);

    await registry.invalidateAll();
    expect(registry.size()).toBe(0);
  });

  it('AC-4 — the reason code is a single exported constant for the T10 guard', () => {
    expect(CAPABILITY_UNSUPPORTED_REASON).toBe('capability_unsupported');
  });
});
