import { describe, expect, it } from 'vitest';
import {
  ALARMING_ERROR_CLASSES,
  BREAKER_ELIGIBLE_ERROR_CLASSES,
  PROVIDER_ERROR_CLASSES,
  RETRYABLE_ERROR_CLASSES,
  isRetryable,
  isTerminalWithoutGeneration,
  type ProviderErrorClass,
} from '@vyra/contracts';
import { ProviderError, isProviderError, normaliseProviderError } from '../src/index';

/**
 * P4.02 verification gate — "Class 4 suite asserts every fixture maps to its
 * expected class."
 */

/** Vendor failure fixtures and the class each must normalise to. */
const FIXTURES: Array<{
  label: string;
  input: Parameters<typeof normaliseProviderError>[1];
  expected: ProviderErrorClass;
}> = [
  { label: 'HTTP 408', input: { status: 408 }, expected: 'timeout' },
  { label: 'socket ETIMEDOUT', input: { code: 'ETIMEDOUT' }, expected: 'timeout' },
  { label: 'HTTP 429', input: { status: 429, retryAfterSeconds: 30 }, expected: 'rate_limit' },
  { label: 'HTTP 401', input: { status: 401 }, expected: 'authentication' },
  { label: 'HTTP 403', input: { status: 403 }, expected: 'authentication' },
  { label: 'HTTP 402', input: { status: 402 }, expected: 'quota_exceeded' },
  { label: 'HTTP 400', input: { status: 400 }, expected: 'rejected' },
  { label: 'HTTP 422', input: { status: 422 }, expected: 'rejected' },
  { label: 'HTTP 500', input: { status: 500 }, expected: 'unavailable' },
  { label: 'HTTP 503', input: { status: 503 }, expected: 'unavailable' },
  { label: 'ECONNREFUSED', input: { code: 'ECONNREFUSED' }, expected: 'unavailable' },
  { label: 'DNS ENOTFOUND', input: { code: 'ENOTFOUND' }, expected: 'unavailable' },
  { label: 'unrecognised 418', input: { status: 418 }, expected: 'unknown' },
  { label: 'empty failure', input: {}, expected: 'unknown' },
];

describe('AC-1 — the taxonomy distinguishes the required classes', () => {
  it('declares exactly the classes of provider-architecture.md §5 plus unknown', () => {
    expect([...PROVIDER_ERROR_CLASSES]).toEqual([
      'timeout', 'rate_limit', 'unavailable',
      'authentication', 'quota_exceeded', 'rejected', 'unknown',
    ]);
  });

  it('covers transient, rate-limited, authentication, validation and terminal', () => {
    expect(PROVIDER_ERROR_CLASSES).toContain('timeout');          // transient
    expect(PROVIDER_ERROR_CLASSES).toContain('rate_limit');       // rate-limited
    expect(PROVIDER_ERROR_CLASSES).toContain('authentication');   // authentication
    expect(PROVIDER_ERROR_CLASSES).toContain('rejected');         // validation
    expect(PROVIDER_ERROR_CLASSES).toContain('quota_exceeded');   // terminal
  });

  it('marks exactly the §5 retryable classes as retryable', () => {
    expect([...RETRYABLE_ERROR_CLASSES]).toEqual(['timeout', 'rate_limit', 'unavailable']);
    expect(isRetryable('authentication')).toBe(false);
    expect(isRetryable('quota_exceeded')).toBe(false);
    expect(isRetryable('rejected')).toBe(false);
  });

  it('alarms on authentication, quota and unknown (§5)', () => {
    expect([...ALARMING_ERROR_CLASSES].sort()).toEqual(
      ['authentication', 'quota_exceeded', 'unknown'].sort(),
    );
  });

  it('only repeated unavailable opens the circuit breaker (§5)', () => {
    expect([...BREAKER_ELIGIBLE_ERROR_CLASSES]).toEqual(['unavailable']);
  });
});

describe('every fixture maps to its expected class (class 4)', () => {
  it.each(FIXTURES)('$label maps to $expected', ({ input, expected }) => {
    const error = normaliseProviderError('mock', input);
    expect(error.errorClass).toBe(expected);
  });

  it('carries Retry-After through when the provider supplied one', () => {
    const error = normaliseProviderError('mock', { status: 429, retryAfterSeconds: 30 });
    expect(error.failure.retryAfterSeconds).toBe(30);
  });

  it('keeps the vendor code as a diagnostic without branching on it (FF-03)', () => {
    const error = normaliseProviderError('mock', { status: 400, code: 'VENDOR_BAD_INPUT' });
    expect(error.failure.vendorCode).toBe('VENDOR_BAD_INPUT');
    expect(error.errorClass).toBe('rejected');
  });

  it('never propagates the raw vendor message into the error message', () => {
    const vendorNoise = 'Internal vendor stack: at Foo.bar (/opt/vendor/x.js:1)';
    const error = normaliseProviderError('mock', { status: 500, message: vendorNoise });
    expect(error.message).not.toContain(vendorNoise);
    expect(error.message).toBe('The provider is unavailable.');
  });
});

describe('AC-3 — an unmapped vendor error is explicit and conservative', () => {
  it('resolves to unknown rather than a guessed class', () => {
    expect(normaliseProviderError('mock', { status: 418 }).errorClass).toBe('unknown');
  });

  it('is not retryable — retrying an unrecognised failure can spend money in a loop', () => {
    expect(normaliseProviderError('mock', { status: 418 }).retryable).toBe(false);
  });

  it('alarms, so the mapping gap gets closed', () => {
    expect(normaliseProviderError('mock', { status: 418 }).alarming).toBe(true);
  });

  it('does not claim nothing was produced — the caller must reconcile', () => {
    const error = normaliseProviderError('mock', { status: 418 });
    expect(error.failure.producedNoGeneration).toBe(false);
    expect(error.terminalWithoutGeneration).toBe(false);
  });

  it('is never treated as success', () => {
    expect(isProviderError(normaliseProviderError('mock', {}))).toBe(true);
  });
});

describe('AC-2 — T12: terminal failure that produced no completed generation', () => {
  it('a refusal before work started is terminal and produced nothing', () => {
    const error = normaliseProviderError('mock', { status: 400 });
    expect(error.terminalWithoutGeneration).toBe(true);
    expect(isTerminalWithoutGeneration(error.failure)).toBe(true);
  });

  it('an authentication failure produced nothing', () => {
    expect(normaliseProviderError('mock', { status: 401 }).terminalWithoutGeneration).toBe(true);
  });

  it('a timeout is NOT classified as producing nothing — the request may have landed', () => {
    const error = normaliseProviderError('mock', { status: 408 });
    expect(error.failure.producedNoGeneration).toBe(false);
    expect(error.terminalWithoutGeneration).toBe(false);
  });

  it('a 5xx is NOT classified as producing nothing — work may have started', () => {
    expect(normaliseProviderError('mock', { status: 500 }).failure.producedNoGeneration).toBe(false);
  });

  it('is distinguishable from every other outcome', () => {
    const outcomes = FIXTURES.map((f) => {
      const e = normaliseProviderError('mock', f.input);
      return { label: f.label, terminal: e.terminalWithoutGeneration };
    });
    const terminal = outcomes.filter((o) => o.terminal).map((o) => o.label);
    // 429 is rate_limit: retryable, so not terminal — the request should be
    // retried after Retry-After rather than treated as a dead attempt.
    expect(terminal.sort()).toEqual(
      ['HTTP 400', 'HTTP 401', 'HTTP 402', 'HTTP 403', 'HTTP 422'].sort(),
    );
  });
});

describe('AC-4 — the domain branches without importing packages/providers', () => {
  it('classes and predicates are exported from @vyra/contracts', () => {
    expect(PROVIDER_ERROR_CLASSES).toBeDefined();
    expect(isRetryable).toBeDefined();
    expect(isTerminalWithoutGeneration).toBeDefined();
  });

  it('ProviderError exposes the class without the domain touching the vendor', () => {
    const error = new ProviderError('heygen', {
      class: 'unavailable',
      message: 'The provider is unavailable.',
      producedNoGeneration: false,
    });
    expect(error.errorClass).toBe('unavailable');
    expect(error.breakerEligible).toBe(true);
    expect(error.vendor).toBe('heygen');
  });
});
