import { z } from 'zod';
import { providerRefSchema } from './primitives';

/**
 * Request and response shapes for the ports (P4.01 AC-2).
 *
 * Every field here is a *capability* the domain asks for, never a vendor
 * workflow step (AC-4). Nothing HeyGen- or ElevenLabs-specific appears: the
 * concrete integrations are P11, and P4 NG1 forbids anticipating them.
 */

/** Video — `provider-architecture.md` §1 `VideoProvider`. */
export const renderRequestSchema = z.object({
  /** The avatar/twin to render with, as an opaque provider handle. */
  avatar: providerRefSchema,
  /** The synthesized audio to drive the render, as an opaque handle. */
  audio: providerRefSchema,
  script: z.string().min(1),
  /** Seconds; durations are integer seconds, never floats (§1 conventions). */
  maxDurationSeconds: z.number().int().positive().optional(),
  aspectRatio: z.enum(['16:9', '9:16', '1:1']).optional(),
  /**
   * Idempotency key — `architecture.md` §7 makes video render idempotent on
   * sha256(attemptId). The port takes it rather than computing it, so the
   * domain owns the key.
   */
  idempotencyKey: z.string().min(8),
});
export type RenderRequest = z.infer<typeof renderRequestSchema>;

/** Avatar — `AvatarProvider`. */
export const avatarSpecSchema = z.object({
  displayName: z.string().min(1),
  /** Consent must already have been recorded; the port only carries the fact. */
  consentRecordedAt: z.string().datetime({ offset: true }),
  sourceAsset: providerRefSchema.optional(),
});
export type AvatarSpec = z.infer<typeof avatarSpecSchema>;

/** Voice — `VoiceProvider`. */
export const cloneSpecSchema = z.object({
  displayName: z.string().min(1),
  consentRecordedAt: z.string().datetime({ offset: true }),
  sampleAssets: z.array(providerRefSchema).min(1),
});
export type CloneSpec = z.infer<typeof cloneSpecSchema>;

export const CLONE_STATES = ['pending', 'ready', 'failed', 'revoked'] as const;
export const cloneStateSchema = z.object({
  ref: providerRefSchema,
  state: z.enum(CLONE_STATES),
});
export type CloneState = z.infer<typeof cloneStateSchema>;

export const synthesisRequestSchema = z.object({
  voice: providerRefSchema,
  text: z.string().min(1),
  /** Vendor-neutral delivery hints. */
  speedRatio: z.number().positive().optional(),
  idempotencyKey: z.string().min(8),
});
export type SynthesisRequest = z.infer<typeof synthesisRequestSchema>;

/** Intelligence — `IntelligenceProvider`. */
export const modelRequestSchema = z.object({
  /**
   * Logical model role, never a vendor model id: `architecture.md` §4 invariant
   * for the intelligence module is "No model id appears outside config".
   */
  role: z.string().min(1),
  /** The instruction region. Assembled by the caller, never by the adapter. */
  instructions: z.string().min(1),
  /** The data region. FF-27 requires these to stay separated. */
  input: z.string(),
  maxOutputTokens: z.number().int().positive().optional(),
  temperature: z.number().min(0).max(2).optional(),
});
export type ModelRequest = z.infer<typeof modelRequestSchema>;

export const modelResponseSchema = z.object({
  text: z.string(),
  /** Token accounting for the provider cost ledger (P6). */
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  /** Which concrete model answered, recorded for audit rather than branching. */
  resolvedModel: z.string().optional(),
});
export type ModelResponse = z.infer<typeof modelResponseSchema>;

export const embedRequestSchema = z.object({
  role: z.string().min(1),
  inputs: z.array(z.string()).min(1),
});
export type EmbedRequest = z.infer<typeof embedRequestSchema>;

/** A dense embedding. `halfvec` on the database side (`migrations.md` §4). */
export type EmbeddingVector = number[];

/** Publishing — `PublishingProvider`. */
export const publishRequestSchema = z.object({
  connection: providerRefSchema,
  asset: providerRefSchema,
  caption: z.string(),
  scheduledFor: z.string().datetime({ offset: true }).optional(),
  idempotencyKey: z.string().min(8),
  /**
   * FR-SP04, FF-15 (P13.09) — "all VYRA output is AI-generated"; explicit
   * rather than implied, so the request builder's own assertion ("every
   * AI-generated item declares it") is checkable against this field. Each
   * adapter maps it to the platform's own official disclosure mechanism
   * (`declareAiGenerated`, `social-publishing.md` §3.1); a platform whose
   * mapping is unresolved (GATE-TT02) never receives a request at all — the
   * publication is blocked before this field would matter.
   */
  aiGenerated: z.boolean(),
});
export type PublishRequest = z.infer<typeof publishRequestSchema>;

export const externalPostRefSchema = providerRefSchema.extend({
  permalink: z.string().optional(),
});
export type ExternalPostRef = z.infer<typeof externalPostRefSchema>;

/**
 * Metrics exactly as the platform reported them.
 *
 * Deliberately unstructured: `social-publishing.md` treats provider metrics as
 * untrusted hints (ADR-0031), and giving them a typed shape here would imply a
 * cross-vendor guarantee that does not exist.
 */
export const rawMetricsSchema = z.object({
  post: externalPostRefSchema,
  capturedAt: z.string().datetime({ offset: true }),
  values: z.record(z.number()),
});
export type RawMetrics = z.infer<typeof rawMetricsSchema>;

export const tokenSetSchema = z.object({
  connection: providerRefSchema,
  /**
   * Opaque ciphertext handles, never plaintext tokens. FF-10 requires social
   * tokens to be encrypted at rest, so a plaintext field here would make the
   * violation expressible.
   */
  accessTokenCiphertext: z.string().min(1),
  refreshTokenCiphertext: z.string().min(1).optional(),
  expiresAt: z.string().datetime({ offset: true }),
});
export type TokenSet = z.infer<typeof tokenSetSchema>;

/** Notification — `NotificationProvider` (ADR-0027; no implementation in P4). */
export const notificationRequestSchema = z.object({
  channel: z.enum(['email', 'in_app']),
  recipient: z.string().min(1),
  templateId: z.string().min(1),
  variables: z.record(z.string()).default({}),
  idempotencyKey: z.string().min(8),
});
export type NotificationRequest = z.infer<typeof notificationRequestSchema>;

export const deliveryRefSchema = providerRefSchema;
export type DeliveryRef = z.infer<typeof deliveryRefSchema>;

/**
 * Provider balance — `ProviderBalanceReader` (P16.05, `provider-cost-ledger.md`
 * §5 / GATE-HG03). `kind` is the closed pair GATE-HG03 names: web/Studio
 * credits and API credits are distinct balances that must never be summed,
 * so the type itself makes a caller name which one it read rather than
 * returning a single ambiguous number.
 */
export const providerBalanceKindSchema = z.enum(['web_studio', 'api']);
export type ProviderBalanceKind = z.infer<typeof providerBalanceKindSchema>;

export const providerBalanceSchema = z.object({
  kind: providerBalanceKindSchema,
  /** Integer micros of `currency`, never a float (brief §48's money convention). */
  amountMicros: z.string().regex(/^\d+$/, 'integer micros, never a float'),
  currency: z.string().length(3),
});
export type ProviderBalance = z.infer<typeof providerBalanceSchema>;

/**
 * Storage — ADR-0016.
 *
 * `architecture.md` §3: "External systems are reached **only** through
 * `packages/providers`." S3 is an external system, and P4.01 AC-1 names storage
 * explicitly, so it gets a port. ADR-0016 fixes the *implementation* — private
 * bucket, presigned PUT with enforced type and length, short-TTL signed reads —
 * which maps onto these operations without naming AWS in a signature.
 */
export const uploadTargetRequestSchema = z.object({
  /** Non-semantic key suffix; the adapter owns the `<env>/<tenantId>/…` prefix. */
  kind: z.string().min(1),
  contentType: z.string().min(1),
  /** ADR-0016 requires an enforced content length on presigned uploads. */
  maxByteLength: z.number().int().positive(),
  ttlSeconds: z.number().int().positive(),
});
export type UploadTargetRequest = z.infer<typeof uploadTargetRequestSchema>;

export const uploadTargetSchema = z.object({
  ref: providerRefSchema,
  url: z.string().min(1),
  expiresAt: z.string().datetime({ offset: true }),
  requiredHeaders: z.record(z.string()).default({}),
});
export type UploadTarget = z.infer<typeof uploadTargetSchema>;

export const signedReadRequestSchema = z.object({
  asset: providerRefSchema,
  ttlSeconds: z.number().int().positive(),
});
export type SignedReadRequest = z.infer<typeof signedReadRequestSchema>;

export const signedReadSchema = z.object({
  url: z.string().min(1),
  expiresAt: z.string().datetime({ offset: true }),
});
export type SignedRead = z.infer<typeof signedReadSchema>;
