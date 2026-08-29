import { createHash } from 'node:crypto';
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
import { normaliseProviderError } from '../errors';
import type {
  AvatarProvider,
  IntelligenceProvider,
  NotificationProvider,
  ProviderBalanceReader,
  PublishingProvider,
  StorageProvider,
  VideoProvider,
  VoiceProvider,
} from '../ports/index';
import { failureFixture, type MockScenario } from './fixtures';

/**
 * Deterministic mock adapters (P4.05).
 *
 * Every port has one. They are the default in development and CI
 * (`PROVIDER_MODE=mock`), so the whole system is exercisable without a
 * credential and without spending provider money (FF-08, NFR-13).
 *
 * **Determinism** (AC-4): every value is derived from the input by hash. There
 * is no `Math.random`, no `Date.now` and no counter, so the same input yields
 * the same output across runs and across processes — which is what makes a
 * mock usable as a test oracle rather than merely as a stand-in.
 */

const VENDOR = 'mock' as const;

/** Stable pseudo-id derived from the input. */
function derivedId(namespace: string, input: unknown): string {
  const hash = createHash('sha256')
    .update(`${namespace}:${JSON.stringify(input ?? null)}`)
    .digest('hex');
  return `${namespace}-${hash.slice(0, 24)}`;
}

/** Deterministic timestamp: fixed epoch, so snapshots never drift. */
const FIXED_TIME = '2026-01-01T00:00:00.000Z';

/** Throw the failure the scenario names, or return normally. */
function applyScenario(scenario: MockScenario): void {
  if (scenario === 'success' || scenario === 'completed-unretrievable') return;
  const fixture = failureFixture(scenario);
  if (!fixture) return;
  throw normaliseProviderError(VENDOR, fixture.input);
}

export interface MockOptions {
  /** What this mock should do. Defaults to the success path. */
  scenario?: MockScenario;
  /** Capabilities the mock avatar reports. Defaults to supporting avatar-v. */
  capabilities?: CapabilitySet['capabilities'];
  /**
   * `MockVoiceProvider.getCloneState`'s reported state. Defaults to `'ready'`.
   * P5.05/FF-12: a test drives the "provider has not yet confirmed
   * verification" case (PVC's voice-captcha step still pending) by
   * constructing the mock with `cloneState: 'pending'` — without this override
   * the mock could not represent that scenario, since the success path always
   * resolves the same way otherwise.
   */
  cloneState?: CloneState['state'];
}

const stream = (contentType: string, body: string): AssetStream => ({
  contentType,
  byteLength: Buffer.byteLength(body),
  body: (async function* () {
    yield new Uint8Array(Buffer.from(body));
  })(),
});

export class MockVideoProvider implements VideoProvider {
  constructor(private readonly options: MockOptions = {}) {}
  private get scenario(): MockScenario {
    return this.options.scenario ?? 'success';
  }

  async submit(request: RenderRequest): Promise<ProviderJobRef> {
    applyScenario(this.scenario);
    // Derived from the idempotency key, so resubmitting the same request
    // yields the same job ref — the property architecture.md §7 relies on.
    return { vendor: VENDOR, externalId: derivedId('render', request.idempotencyKey) };
  }

  async poll(ref: ProviderJobRef): Promise<ProviderJobState> {
    if (this.scenario === 'completed-unretrievable') {
      // AC-5 — the provider finished, but fetchAsset will fail. This is the
      // case a naive retry would bill twice, so P11.10 must be able to force it.
      return { ref, status: 'succeeded' };
    }
    applyScenario(this.scenario);
    return { ref, status: 'succeeded', progress: 100 };
  }

  async fetchAsset(ref: ProviderJobRef): Promise<AssetStream> {
    if (this.scenario === 'completed-unretrievable') {
      throw normaliseProviderError(VENDOR, { status: 404, code: 'ASSET_GONE' });
    }
    applyScenario(this.scenario);
    return stream('video/mp4', `mock-video:${ref.externalId}`);
  }
}

export class MockAvatarProvider implements AvatarProvider {
  constructor(private readonly options: MockOptions = {}) {}
  private get scenario(): MockScenario {
    return this.options.scenario ?? 'success';
  }

  async provision(spec: AvatarSpec): Promise<ProviderRef> {
    applyScenario(this.scenario);
    return { vendor: VENDOR, externalId: derivedId('avatar', spec.displayName) };
  }

  async getCapabilities(ref: ProviderRef): Promise<CapabilitySet> {
    applyScenario(this.scenario);
    return {
      ref,
      capabilities: this.options.capabilities ?? [{ name: 'avatar-v', supported: true }],
      resolvedAt: FIXED_TIME,
    };
  }

  async revoke(ref: ProviderRef): Promise<RevocationResult> {
    applyScenario(this.scenario);
    return { ref, revoked: true, effectiveAt: FIXED_TIME };
  }
}

export class MockVoiceProvider implements VoiceProvider {
  constructor(private readonly options: MockOptions = {}) {}
  private get scenario(): MockScenario {
    return this.options.scenario ?? 'success';
  }

  async createClone(spec: CloneSpec): Promise<ProviderRef> {
    applyScenario(this.scenario);
    return { vendor: VENDOR, externalId: derivedId('voice', spec.displayName) };
  }

  async getCloneState(ref: ProviderRef): Promise<CloneState> {
    applyScenario(this.scenario);
    return { ref, state: this.options.cloneState ?? 'ready' };
  }

  async synthesize(request: SynthesisRequest): Promise<AssetStream> {
    applyScenario(this.scenario);
    return stream('audio/mpeg', `mock-audio:${derivedId('synth', request.idempotencyKey)}`);
  }

  async revoke(ref: ProviderRef): Promise<RevocationResult> {
    applyScenario(this.scenario);
    return { ref, revoked: true, effectiveAt: FIXED_TIME };
  }
}

export class MockIntelligenceProvider implements IntelligenceProvider {
  constructor(private readonly options: MockOptions = {}) {}
  private get scenario(): MockScenario {
    return this.options.scenario ?? 'success';
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    applyScenario(this.scenario);
    const text = `mock-completion:${derivedId('complete', [request.role, request.input])}`;
    return {
      text,
      inputTokens: request.input.length,
      outputTokens: text.length,
      resolvedModel: `mock-${request.role}`,
    };
  }

  async embed(request: EmbedRequest): Promise<EmbeddingVector[]> {
    applyScenario(this.scenario);
    // Deterministic pseudo-embedding: bytes of the digest, scaled to [-1, 1].
    return request.inputs.map((input) => {
      const digest = createHash('sha256').update(input).digest();
      return Array.from({ length: 8 }, (_, i) => (digest[i]! / 127.5) - 1);
    });
  }
}

export class MockPublishingProvider implements PublishingProvider {
  constructor(private readonly options: MockOptions = {}) {}
  private get scenario(): MockScenario {
    return this.options.scenario ?? 'success';
  }

  async publish(request: PublishRequest): Promise<ExternalPostRef> {
    applyScenario(this.scenario);
    const id = derivedId('post', request.idempotencyKey);
    return { vendor: VENDOR, externalId: id, permalink: `https://mock.invalid/p/${id}` };
  }

  async fetchMetrics(ref: ExternalPostRef): Promise<RawMetrics> {
    applyScenario(this.scenario);
    const digest = createHash('sha256').update(ref.externalId).digest();
    return {
      post: ref,
      capturedAt: FIXED_TIME,
      values: { views: digest[0]!, likes: digest[1]!, comments: digest[2]! },
    };
  }

  async refreshToken(connection: ProviderRef): Promise<TokenSet> {
    applyScenario(this.scenario);
    return {
      connection,
      // Ciphertext handles only — FF-10 forbids a plaintext token anywhere.
      accessTokenCiphertext: derivedId('ct-access', connection.externalId),
      refreshTokenCiphertext: derivedId('ct-refresh', connection.externalId),
      expiresAt: FIXED_TIME,
    };
  }
}

export class MockNotificationProvider implements NotificationProvider {
  constructor(private readonly options: MockOptions = {}) {}
  async send(request: NotificationRequest): Promise<DeliveryRef> {
    applyScenario(this.options.scenario ?? 'success');
    return { vendor: VENDOR, externalId: derivedId('delivery', request.idempotencyKey) };
  }
}

export interface MockProviderBalanceReaderOptions extends MockOptions {
  /**
   * Injected balances, overriding the deterministic default — this is how a
   * test drives the depleted-balance path (P16.05 EX-P16-04) without a new
   * `MockScenario` value: GATE-HG03 marks the exact HeyGen shape provisional,
   * so the fixture is a plain override, not a guessed vendor response.
   */
  balances?: ProviderBalance[];
}

/**
 * `ProviderBalanceReader` mock (P16.05). Only `heygen` has a balance in this
 * epic (`provider-cost-ledger.md` §5); every other vendor returns no rows,
 * which is a legitimate "not applicable" answer, never a fabricated zero.
 */
export class MockProviderBalanceReader implements ProviderBalanceReader {
  constructor(private readonly options: MockProviderBalanceReaderOptions = {}) {}

  async getBalances(vendor: ProviderVendor): Promise<ProviderBalance[]> {
    applyScenario(this.options.scenario ?? 'success');
    if (this.options.balances) return this.options.balances;
    if (vendor !== 'heygen') return [];
    return [
      { kind: 'web_studio', amountMicros: '50000000', currency: 'USD' },
      { kind: 'api', amountMicros: '75000000', currency: 'USD' },
    ];
  }
}

export class MockStorageProvider implements StorageProvider {
  constructor(private readonly options: MockOptions = {}) {}
  private get scenario(): MockScenario {
    return this.options.scenario ?? 'success';
  }

  async createUploadTarget(request: UploadTargetRequest): Promise<UploadTarget> {
    applyScenario(this.scenario);
    const id = derivedId('upload', request);
    return {
      ref: { vendor: VENDOR, externalId: id },
      // `.invalid` is reserved by RFC 2606 and can never resolve, so a mock URL
      // cannot accidentally reach a real host.
      url: `https://storage.mock.invalid/${id}`,
      expiresAt: FIXED_TIME,
      requiredHeaders: { 'content-type': request.contentType },
    };
  }

  async createSignedRead(request: SignedReadRequest): Promise<SignedRead> {
    applyScenario(this.scenario);
    return {
      url: `https://storage.mock.invalid/read/${request.asset.externalId}`,
      expiresAt: FIXED_TIME,
    };
  }

  async putStream(kind: string, _stream: AssetStream): Promise<ProviderRef> {
    applyScenario(this.scenario);
    return { vendor: VENDOR, externalId: derivedId('object', kind) };
  }
}

/** Every mock, so the class 4 harness can iterate ports generically. */
export const MOCK_PORTS = {
  video: (o?: MockOptions) => new MockVideoProvider(o),
  avatar: (o?: MockOptions) => new MockAvatarProvider(o),
  voice: (o?: MockOptions) => new MockVoiceProvider(o),
  intelligence: (o?: MockOptions) => new MockIntelligenceProvider(o),
  publishing: (o?: MockOptions) => new MockPublishingProvider(o),
  notification: (o?: MockOptions) => new MockNotificationProvider(o),
  storage: (o?: MockOptions) => new MockStorageProvider(o),
  balance: (o?: MockProviderBalanceReaderOptions) => new MockProviderBalanceReader(o),
} as const;

export type MockPortName = keyof typeof MOCK_PORTS;
