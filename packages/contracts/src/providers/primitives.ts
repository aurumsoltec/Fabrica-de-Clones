import { z } from 'zod';

/**
 * Provider-facing contract primitives (P4.01 AC-2).
 *
 * Port signatures use **only** these types. No vendor shape ever appears in a
 * signature, so a second vendor can satisfy the same interface (AC-4) and the
 * domain never sees a provider DTO (FF-02, FF-03).
 *
 * They live in `packages/contracts` rather than `packages/providers` because
 * `architecture.md` §2.2 makes contracts the only dependency-free root, and the
 * domain must be able to branch on provider outcomes without importing the
 * provider package (P4.02 AC-4).
 */

/** Which vendor an opaque reference belongs to. Never a vendor SDK type. */
export const PROVIDER_VENDORS = [
  'heygen',
  'elevenlabs',
  'deepseek',
  'openai',
  'meta',
  'tiktok',
  's3',
  'mock',
] as const;
export type ProviderVendor = (typeof PROVIDER_VENDORS)[number];
export const providerVendorSchema = z.enum(PROVIDER_VENDORS);

/**
 * An opaque handle to something living on a provider.
 *
 * `externalId` is deliberately a plain string: its structure is the vendor's
 * business, and giving it structure here would leak vendor shape into the
 * domain.
 */
export const providerRefSchema = z.object({
  vendor: providerVendorSchema,
  externalId: z.string().min(1),
});
export type ProviderRef = z.infer<typeof providerRefSchema>;

export const providerJobRefSchema = providerRefSchema.extend({
  /** Set when the vendor issues a separate polling handle. */
  pollToken: z.string().min(1).optional(),
});
export type ProviderJobRef = z.infer<typeof providerJobRefSchema>;

/** Terminal and non-terminal states a submitted job can be in. */
export const PROVIDER_JOB_STATUSES = [
  'queued',
  'processing',
  'succeeded',
  'failed',
  'cancelled',
] as const;
export type ProviderJobStatus = (typeof PROVIDER_JOB_STATUSES)[number];

export const providerJobStateSchema = z.object({
  ref: providerJobRefSchema,
  status: z.enum(PROVIDER_JOB_STATUSES),
  /** 0-100 when the vendor reports it. */
  progress: z.number().int().min(0).max(100).optional(),
  /**
   * Stable VYRA error class when `status` is `failed`. Never the vendor's own
   * message — the taxonomy is P4.02's `ProviderErrorClass`.
   */
  failureClass: z.string().optional(),
});
export type ProviderJobState = z.infer<typeof providerJobStateSchema>;

/**
 * A stream of bytes fetched from a provider.
 *
 * Media is never buffered whole in a process: `architecture.md` §2.1 makes every
 * process stateless and NFR-11 forbids persisting media on local disk, so the
 * port yields a stream that the caller pipes straight to storage.
 */
export interface AssetStream {
  readonly contentType: string;
  readonly byteLength?: number;
  /** Consumed exactly once. */
  readonly body: AsyncIterable<Uint8Array>;
}

export const revocationResultSchema = z.object({
  ref: providerRefSchema,
  revoked: z.boolean(),
  /** When the provider confirms an effective time. */
  effectiveAt: z.string().datetime({ offset: true }).optional(),
});
export type RevocationResult = z.infer<typeof revocationResultSchema>;

/** A capability the registry can be asked about (`provider-architecture.md` §2). */
export const capabilitySchema = z.object({
  name: z.string().min(1),
  supported: z.boolean(),
  /** Vendor-neutral qualifier, e.g. a maximum duration in seconds. */
  limit: z.number().int().nonnegative().optional(),
});
export type Capability = z.infer<typeof capabilitySchema>;

export const capabilitySetSchema = z.object({
  ref: providerRefSchema,
  capabilities: z.array(capabilitySchema),
  /** When this snapshot was taken, so staleness is explicit (P4.04 AC-3). */
  resolvedAt: z.string().datetime({ offset: true }),
});
export type CapabilitySet = z.infer<typeof capabilitySetSchema>;
