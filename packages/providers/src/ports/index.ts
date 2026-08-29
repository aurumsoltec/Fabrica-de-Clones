import type {
  AssetStream,
  AvatarSpec,
  CapabilitySet,
  CloneSpec,
  CloneState,
  DeliveryRef,
  EmbedRequest,
  EmbeddingVector,
  ExternalPostRef,
  ModelRequest,
  ModelResponse,
  NotificationRequest,
  ProviderBalance,
  ProviderJobRef,
  ProviderJobState,
  ProviderRef,
  ProviderVendor,
  PublishRequest,
  RawMetrics,
  RenderRequest,
  RevocationResult,
  SignedRead,
  SignedReadRequest,
  SynthesisRequest,
  TokenSet,
  UploadTarget,
  UploadTargetRequest,
} from '@vyra/contracts';

/**
 * Provider ports — `provider-architecture.md` §1 (P4.01).
 *
 * Every external system sits behind one of these. Signatures use only
 * `packages/contracts` types, so no vendor shape reaches the domain (AC-2,
 * FF-02, FF-03) and a second vendor can satisfy the same interface (AC-4).
 *
 * These are interfaces only. Concrete adapters are later epics — HeyGen and
 * ElevenLabs in P11, Meta and TikTok in P13, LLMs in P10 — and P4 NG1 forbids
 * anticipating their behaviour here. P4.05 supplies a deterministic `Mock*` for
 * every port.
 */

/** `VideoProvider` — render submission, polling and asset retrieval. */
export interface VideoProvider {
  submit(request: RenderRequest): Promise<ProviderJobRef>;
  poll(ref: ProviderJobRef): Promise<ProviderJobState>;
  fetchAsset(ref: ProviderJobRef): Promise<AssetStream>;
}

/** `AvatarProvider` — twin provisioning, capability query and revocation. */
export interface AvatarProvider {
  provision(spec: AvatarSpec): Promise<ProviderRef>;
  getCapabilities(ref: ProviderRef): Promise<CapabilitySet>;
  revoke(ref: ProviderRef): Promise<RevocationResult>;
}

/** `VoiceProvider` — clone lifecycle and synthesis. */
export interface VoiceProvider {
  createClone(spec: CloneSpec): Promise<ProviderRef>;
  getCloneState(ref: ProviderRef): Promise<CloneState>;
  synthesize(request: SynthesisRequest): Promise<AssetStream>;
  revoke(ref: ProviderRef): Promise<RevocationResult>;
}

/** `IntelligenceProvider` — completion and embedding. */
export interface IntelligenceProvider {
  complete(request: ModelRequest): Promise<ModelResponse>;
  embed(request: EmbedRequest): Promise<EmbeddingVector[]>;
}

/** `PublishingProvider` — publication, metrics collection and token refresh. */
export interface PublishingProvider {
  publish(request: PublishRequest): Promise<ExternalPostRef>;
  fetchMetrics(ref: ExternalPostRef): Promise<RawMetrics>;
  refreshToken(connection: ProviderRef): Promise<TokenSet>;
}

/**
 * `ProviderCapabilityRegistry` — `provider-architecture.md` §2.
 *
 * Generation queries capability instead of assuming it (ASM-HG01: Avatar V is
 * not universal across looks). `assertSupports` is what the T10 guard calls, so
 * the rule is not duplicated inside the guard (P4.04 AC-4).
 */
export interface ProviderCapabilityRegistry {
  resolve(ref: ProviderRef): Promise<CapabilitySet>;
  assertSupports(ref: ProviderRef, requirement: string): Promise<void>;
  /** Capabilities change provider-side, so invalidation is explicit (AC-3). */
  invalidate(ref: ProviderRef): Promise<void>;
}

/** `NotificationProvider` — ADR-0027. Declared here, implemented in P16.06. */
export interface NotificationProvider {
  send(request: NotificationRequest): Promise<DeliveryRef>;
}

/**
 * `ProviderBalanceReader` — P16.05, `provider-cost-ledger.md` §5, resolving
 * `epic-P4`'s OQ-P4-01 (the port shape belongs here, at the operations
 * epic, not the breaker). Returns every balance kind the vendor exposes
 * (GATE-HG03: web/Studio and API credits are read and reported separately,
 * never summed into one number).
 */
export interface ProviderBalanceReader {
  getBalances(vendor: ProviderVendor): Promise<ProviderBalance[]>;
}

/**
 * `StorageProvider` — ADR-0016.
 *
 * `architecture.md` §3 requires every external system to be reached only
 * through `packages/providers`, and P4.01 AC-1 names storage explicitly.
 * ADR-0016's presigned-PUT and short-TTL-signed-read model maps onto these
 * operations without naming AWS in any signature.
 */
export interface StorageProvider {
  createUploadTarget(request: UploadTargetRequest): Promise<UploadTarget>;
  createSignedRead(request: SignedReadRequest): Promise<SignedRead>;
  /** Streams an object in for ingestion; bytes never touch local disk (NFR-11). */
  putStream(kind: string, stream: AssetStream): Promise<ProviderRef>;
}

/**
 * `PaymentProvider` — ADR-0029, brief §21.
 *
 * An extension point with **no implementation**, and none is permitted in P4
 * (NG2) or before P6.07. It exists so that adding a gateway later is a new
 * adapter rather than a change to the domain.
 */
export interface PaymentProvider {
  /**
   * Deliberately empty. Declaring speculative methods would be guessing a
   * contract with no gateway chosen, which ASM-P4-01 forbids.
   */
  readonly __extensionPoint: 'payment';
}

/**
 * `EmailProvider` — ADR-0027, GATE-NOTIF01.
 *
 * Extension point only; the delivery vendor is behind `NotificationProvider`
 * and the concrete implementation is gated to P16.06 (NG3).
 */
export interface EmailProvider {
  readonly __extensionPoint: 'email';
}
