import { z } from 'zod';

/**
 * Queue configuration — `workflows-state-machines.md` §5, FF-13 (P7.03 AC-2).
 *
 * "Concurrency limits, rate limits and retry budgets are configuration per
 * provider per environment, never hardcoded" (FF-13, mirrored here from
 * `packages/providers/src/limits.ts` for the queue surface): every number the
 * queue/relay/worker layer uses comes from this schema, never a literal at a
 * call site.
 *
 * Known gap (tracked, not blocking): `workflows-state-machines.md` §5 also
 * calls for the retry budget to be *per tenant per hour*; this configuration
 * fixes a budget per error class per queue, which is the mechanically
 * enforceable subset at P7 time. Per-tenant-hourly throttling needs a counter
 * store this epic does not introduce and is deferred to the epic that adds
 * tenant-level rate limiting (ADR-0026 names database counters as the
 * mechanism, not Redis).
 */

/** aws-topology.md §6 — the nine canonical queues, closed. */
export const QUEUE_NAMES = [
  'knowledge-ingest',
  'content-generate',
  'voice-synthesize',
  'video-render',
  'media-ingest',
  'publish',
  'metrics-collect',
  'webhook-process',
  'notification-send',
] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

/** DLQ naming convention: one DLQ per queue (P7.03 AC-1, AC-3). */
export const dlqNameFor = (queue: QueueName): string => `${queue}-dlq`;

/**
 * `workflows-state-machines.md` §5 — the seven provider error classes and
 * their retry policy. `retryable: false` means the very first failure is
 * terminal for that class (DLQ + alarm, or terminal per T12/T20) — SQS
 * `maxReceiveCount` is still set defensively, but the harness moves the
 * message to the DLQ on the first failure rather than waiting for it.
 */
export const errorClassSchema = z.enum([
  'ProviderTimeout',
  'ProviderRateLimit',
  'ProviderUnavailable',
  'ProviderAuthenticationError',
  'ProviderQuotaExceeded',
  'ProviderRejected',
  'ProviderError',
]);
export type ErrorClass = z.infer<typeof errorClassSchema>;

export const retryClassPolicySchema = z.object({
  retryable: z.boolean(),
  /** Total attempts including the first. Ignored (treated as 1) when `retryable` is false. */
  maxAttempts: z.number().int().min(1).max(20),
  initialDelayMs: z.number().int().min(0).max(120_000),
  backoffMultiplier: z.number().min(1).max(10),
  maxDelayMs: z.number().int().min(0).max(300_000),
  jitterRatio: z.number().min(0).max(1),
});
export type RetryClassPolicy = z.infer<typeof retryClassPolicySchema>;

export const DEFAULT_RETRY_POLICY_BY_ERROR_CLASS: Readonly<Record<ErrorClass, RetryClassPolicy>> =
  Object.freeze({
    ProviderTimeout: Object.freeze({
      retryable: true,
      maxAttempts: 5,
      initialDelayMs: 2_000,
      backoffMultiplier: 2,
      maxDelayMs: 60_000,
      jitterRatio: 1, // "full jitter"
    }),
    ProviderRateLimit: Object.freeze({
      retryable: true,
      // Honours Retry-After at the call site when present; this is the fallback budget.
      maxAttempts: 5,
      initialDelayMs: 2_000,
      backoffMultiplier: 2,
      maxDelayMs: 60_000,
      jitterRatio: 1,
    }),
    ProviderUnavailable: Object.freeze({
      retryable: true,
      maxAttempts: 5,
      initialDelayMs: 2_000,
      backoffMultiplier: 2,
      maxDelayMs: 60_000,
      jitterRatio: 1,
    }),
    ProviderAuthenticationError: Object.freeze({
      retryable: false,
      maxAttempts: 1,
      initialDelayMs: 0,
      backoffMultiplier: 1,
      maxDelayMs: 0,
      jitterRatio: 0,
    }),
    ProviderQuotaExceeded: Object.freeze({
      retryable: false,
      maxAttempts: 1,
      initialDelayMs: 0,
      backoffMultiplier: 1,
      maxDelayMs: 0,
      jitterRatio: 0,
    }),
    ProviderRejected: Object.freeze({
      retryable: false,
      maxAttempts: 1,
      initialDelayMs: 0,
      backoffMultiplier: 1,
      maxDelayMs: 0,
      jitterRatio: 0,
    }),
    ProviderError: Object.freeze({
      retryable: true,
      maxAttempts: 3,
      initialDelayMs: 1_000,
      backoffMultiplier: 2,
      maxDelayMs: 30_000,
      jitterRatio: 0.5,
    }),
  });

export const queueSettingsSchema = z.object({
  /** SQS visibility timeout, seconds. Must be ≥ 6× the p99 handler duration (workflows-state-machines.md §5). */
  visibilityTimeoutSeconds: z.number().int().min(0).max(43_200),
  /** Native SQS redrive backstop — see the module doc for why the harness also moves messages explicitly. */
  maxReceiveCount: z.number().int().min(1).max(1_000),
});
export type QueueSettings = z.infer<typeof queueSettingsSchema>;

/** One visibility-timeout default for every queue; override per queue when a handler's p99 demands it. */
export const DEFAULT_QUEUE_SETTINGS: QueueSettings = Object.freeze({
  visibilityTimeoutSeconds: 60,
  maxReceiveCount: 5,
});

/** Compute a backoff delay for the Nth attempt (1-indexed) of a policy, with jitter. */
export function backoffDelayMs(policy: RetryClassPolicy, attempt: number): number {
  const raw = Math.min(
    policy.maxDelayMs,
    policy.initialDelayMs * Math.pow(policy.backoffMultiplier, Math.max(0, attempt - 1)),
  );
  const jitterSpan = raw * policy.jitterRatio;
  const jittered = raw - jitterSpan + Math.random() * jitterSpan;
  return Math.max(0, Math.round(jittered));
}
