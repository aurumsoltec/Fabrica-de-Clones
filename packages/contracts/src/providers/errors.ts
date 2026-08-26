import { z } from 'zod';

/**
 * Provider error taxonomy — `provider-architecture.md` §5 (P4.02).
 *
 * Every adapter maps its vendor's failures into exactly one of these classes,
 * and the domain handles only this taxonomy (FF-03). The classes live in
 * `packages/contracts` so the domain can branch on an outcome without importing
 * `packages/providers` (AC-4).
 */

export const PROVIDER_ERROR_CLASSES = [
  /** Transient. The request may have been received; retry is safe under idempotency. */
  'timeout',
  /** Transient. Honour `Retry-After` rather than backing off blindly. */
  'rate_limit',
  /** Transient and breaker-eligible: repeated occurrences open the circuit. */
  'unavailable',
  /** Terminal. Never retried, and alarms — a wrong credential does not heal. */
  'authentication',
  /** Terminal. Never retried, and alarms — more attempts spend more money. */
  'quota_exceeded',
  /** Terminal for the attempt: the provider understood and refused. */
  'rejected',
  /**
   * AC-3 — an unmapped vendor failure.
   *
   * Deliberately its own class rather than being folded into `unavailable`:
   * silently treating an unrecognised error as retryable can spend money in a
   * loop, and treating it as success is worse. It is handled conservatively —
   * not retryable, and it alarms so the mapping gap gets closed.
   */
  'unknown',
] as const;

export type ProviderErrorClass = (typeof PROVIDER_ERROR_CLASSES)[number];
export const providerErrorClassSchema = z.enum(PROVIDER_ERROR_CLASSES);

/** Which classes a caller may retry (§5). */
export const RETRYABLE_ERROR_CLASSES: readonly ProviderErrorClass[] = [
  'timeout',
  'rate_limit',
  'unavailable',
];

/** Which classes must raise an operational alarm (§5). */
export const ALARMING_ERROR_CLASSES: readonly ProviderErrorClass[] = [
  'authentication',
  'quota_exceeded',
  'unknown',
];

/** Only repeated `unavailable` opens the circuit breaker (§5). */
export const BREAKER_ELIGIBLE_ERROR_CLASSES: readonly ProviderErrorClass[] = ['unavailable'];

export const isRetryable = (c: ProviderErrorClass): boolean => RETRYABLE_ERROR_CLASSES.includes(c);
export const isAlarming = (c: ProviderErrorClass): boolean => ALARMING_ERROR_CLASSES.includes(c);
export const isBreakerEligible = (c: ProviderErrorClass): boolean =>
  BREAKER_ELIGIBLE_ERROR_CLASSES.includes(c);

/**
 * A normalised provider failure.
 *
 * `vendorCode` is kept for diagnostics but is explicitly **not** part of any
 * branching contract — FF-03 forbids the domain referencing provider-specific
 * shapes, so business logic branches on `class` alone.
 */
export const providerFailureSchema = z.object({
  class: providerErrorClassSchema,
  /** Vendor-neutral, non-sensitive summary. Never the raw vendor payload. */
  message: z.string(),
  /** Opaque diagnostic only. Never branched on. */
  vendorCode: z.string().optional(),
  /** Seconds, from `Retry-After`, when the provider supplied one. */
  retryAfterSeconds: z.number().int().nonnegative().optional(),
  /**
   * AC-2 — T12 depends on distinguishing a terminal failure that produced **no**
   * completed generation from every other outcome, because that is the case
   * where nothing may be billed and no asset exists to ingest.
   *
   * `true`  — certainly nothing was produced (refused before work started).
   * `false` — something may exist provider-side; reconcile before concluding.
   */
  producedNoGeneration: z.boolean(),
});

export type ProviderFailure = z.infer<typeof providerFailureSchema>;

/**
 * Is this outcome a terminal failure that certainly produced nothing?
 *
 * The T12 guard calls this rather than re-deriving it, so the rule has one
 * definition.
 */
export const isTerminalWithoutGeneration = (failure: ProviderFailure): boolean =>
  !isRetryable(failure.class) && failure.producedNoGeneration;
