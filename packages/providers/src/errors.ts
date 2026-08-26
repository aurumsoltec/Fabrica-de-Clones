import {
  isAlarming,
  isBreakerEligible,
  isRetryable,
  providerErrorClassSchema,
  type ProviderErrorClass,
  type ProviderFailure,
  type ProviderVendor,
} from '@vyra/contracts';

/**
 * The error type adapters throw — `provider-architecture.md` §5 (P4.02).
 *
 * The *classes* live in `packages/contracts` so the domain can branch without
 * importing this package (AC-4). The thrown `Error` subclass lives here,
 * because throwing is adapter behaviour.
 */
export class ProviderError extends Error {
  readonly vendor: ProviderVendor;
  readonly failure: ProviderFailure;

  constructor(vendor: ProviderVendor, failure: ProviderFailure, options?: { cause?: unknown }) {
    // The message is the vendor-neutral summary. A raw vendor payload must
    // never become an Error message: it reaches logs (FF-20) and, if an
    // exception filter were careless, a client.
    super(failure.message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ProviderError';
    this.vendor = vendor;
    this.failure = failure;
  }

  get errorClass(): ProviderErrorClass {
    return this.failure.class;
  }

  get retryable(): boolean {
    return isRetryable(this.failure.class);
  }

  get alarming(): boolean {
    return isAlarming(this.failure.class);
  }

  get breakerEligible(): boolean {
    return isBreakerEligible(this.failure.class);
  }

  /** AC-2 — the T12 case: terminal, and certainly produced nothing. */
  get terminalWithoutGeneration(): boolean {
    return !this.retryable && this.failure.producedNoGeneration;
  }
}

export const isProviderError = (value: unknown): value is ProviderError =>
  value instanceof ProviderError;

/**
 * A vendor-specific mapping rule.
 *
 * Adapters declare these as data so the mapping is reviewable, and so the
 * class 4 fixture suite can assert every fixture maps to its expected class.
 */
export interface ErrorMappingRule {
  /** Matches the vendor's status code, error code or message fragment. */
  readonly match: (input: NormalisationInput) => boolean;
  readonly class: ProviderErrorClass;
  /** Whether this rule can promise nothing was produced (AC-2). */
  readonly producedNoGeneration: boolean;
  readonly summary: string;
}

export interface NormalisationInput {
  /** HTTP status, when the vendor speaks HTTP. */
  readonly status?: number;
  /** Vendor error code, verbatim. Diagnostic only. */
  readonly code?: string;
  /** Vendor message, verbatim. Never propagated to the domain. */
  readonly message?: string;
  readonly retryAfterSeconds?: number;
}

/**
 * Rules every HTTP-speaking vendor shares.
 *
 * An adapter prepends its own specific rules; these catch the rest so a new
 * adapter is never left mapping 429 by hand.
 */
export const DEFAULT_HTTP_RULES: readonly ErrorMappingRule[] = [
  {
    match: (i) => i.status === 408 || i.code === 'ETIMEDOUT' || i.code === 'ECONNABORTED',
    class: 'timeout',
    // A timeout is exactly the case where the request may have been received.
    producedNoGeneration: false,
    summary: 'The provider did not respond in time.',
  },
  {
    match: (i) => i.status === 429,
    class: 'rate_limit',
    producedNoGeneration: true,
    summary: 'The provider rate-limited the request.',
  },
  {
    match: (i) => i.status === 401 || i.status === 403,
    class: 'authentication',
    producedNoGeneration: true,
    summary: 'The provider rejected the credential.',
  },
  {
    match: (i) => i.status === 402,
    class: 'quota_exceeded',
    producedNoGeneration: true,
    summary: 'The provider account has no remaining quota.',
  },
  {
    match: (i) => i.status === 400 || i.status === 422,
    class: 'rejected',
    producedNoGeneration: true,
    summary: 'The provider refused the request as invalid.',
  },
  {
    match: (i) => typeof i.status === 'number' && i.status >= 500 && i.status <= 599,
    class: 'unavailable',
    // A 5xx may follow work already started.
    producedNoGeneration: false,
    summary: 'The provider is unavailable.',
  },
  {
    match: (i) => i.code === 'ECONNREFUSED' || i.code === 'ENOTFOUND' || i.code === 'EAI_AGAIN',
    class: 'unavailable',
    producedNoGeneration: true,
    summary: 'The provider could not be reached.',
  },
];

/**
 * Map a vendor failure onto the taxonomy.
 *
 * An input matching no rule becomes `unknown` (AC-3) rather than being guessed
 * into a retryable class: retrying an unrecognised failure can spend money in a
 * loop, and treating it as success is worse. `producedNoGeneration` is `false`
 * for `unknown`, which is the conservative reading — the caller must reconcile
 * rather than assume nothing happened.
 */
export function normaliseProviderError(
  vendor: ProviderVendor,
  input: NormalisationInput,
  rules: readonly ErrorMappingRule[] = DEFAULT_HTTP_RULES,
): ProviderError {
  for (const rule of rules) {
    if (!rule.match(input)) continue;
    return new ProviderError(vendor, {
      class: providerErrorClassSchema.parse(rule.class),
      message: rule.summary,
      ...(input.code !== undefined ? { vendorCode: input.code } : {}),
      ...(input.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: input.retryAfterSeconds }
        : {}),
      producedNoGeneration: rule.producedNoGeneration,
    });
  }

  return new ProviderError(vendor, {
    class: 'unknown',
    message: 'The provider returned an unrecognised failure.',
    ...(input.code !== undefined ? { vendorCode: input.code } : {}),
    producedNoGeneration: false,
  });
}
