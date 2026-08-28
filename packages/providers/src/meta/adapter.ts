import type {
  ExternalPostRef,
  ProviderRef,
  PublishRequest,
  RawMetrics,
  TokenSet,
} from '@vyra/contracts';
import type { PublishingProvider } from '../ports/index';
import { DEFAULT_HTTP_RULES, normaliseProviderError, type ErrorMappingRule, type NormalisationInput } from '../errors';

/**
 * `MetaPublishingProvider` — Instagram + Facebook (`provider-architecture.md`
 * §1, `social-publishing.md` §2, P13.07).
 *
 * AC-1 — implements the `PublishingProvider` port only; no Meta SDK type
 * crosses into the domain (FF-02, FF-03) — this file is the one place a
 * vendor-shaped response is read at all.
 * AC-5 — scope names are never read here (that is the OAuth flow's own
 * config concern, P13.02); GATE-MT02's affected fixture is marked
 * provisional in the class 4 suite, not guessed at here.
 *
 * `transport` is the injection seam: production wires a real HTTP client
 * (Graph API), every test wires a fixture. Nothing in this adapter ever
 * calls `fetch` itself (NG2 — official API only, and even that call site
 * does not exist in this epic's scope, matching P4's `Mock*`-only precedent
 * for P10/P11's own adapters).
 */

export class MetaConnectionInvalidError extends Error {
  constructor(reason: string) {
    super(`Meta connection is not eligible to publish: ${reason}`);
    this.name = 'MetaConnectionInvalidError';
  }
}

export interface MetaVendorError extends NormalisationInput {
  /** Meta's own error subcode, when present — distinguishes PPA/2FA/role failures from a generic 400. */
  subcode?: 'ppa_required' | 'two_factor_required' | 'insufficient_role' | string;
}

export interface MetaTransport {
  publish(input: {
    connection: ProviderRef;
    asset: ProviderRef;
    caption: string;
    aiGenerated: boolean;
    idempotencyKey: string;
  }): Promise<{ postId: string; permalink?: string }>;
  fetchMetrics(ref: ExternalPostRef): Promise<{ capturedAt: string; values: Record<string, number> }>;
  refreshToken(connection: ProviderRef): Promise<{
    accessTokenCiphertext: string;
    refreshTokenCiphertext?: string;
    expiresAt: string;
  }>;
}

const VENDOR = 'meta' as const;

/**
 * AC-2 — every documented Meta failure maps to a declared class.
 * `connection_invalid` and `rate_limited` are surfaced as stable API codes
 * by the caller (`api-contracts.md` §1.1); here they resolve to the P4.02
 * taxonomy's `authentication`/`rejected` and `rate_limit` classes — the
 * caller's error-mapping layer (apps/api) names the stable code from the
 * class, the same seam every other adapter already uses.
 */
const META_RULES: readonly ErrorMappingRule[] = [
  {
    match: (i) => (i as MetaVendorError).subcode === 'ppa_required',
    class: 'rejected',
    producedNoGeneration: true,
    summary: 'Page Publishing Authorization has not been completed.',
  },
  {
    match: (i) => (i as MetaVendorError).subcode === 'two_factor_required',
    class: 'rejected',
    producedNoGeneration: true,
    summary: 'Two-factor authentication has not been completed on the linked Page.',
  },
  {
    match: (i) => (i as MetaVendorError).subcode === 'insufficient_role',
    class: 'authentication',
    producedNoGeneration: true,
    summary: 'The connected user does not hold admin-equivalent permission on the Page.',
  },
];

/** Meta-specific rules first, then the generic HTTP taxonomy for everything else (429, 401, 5xx, ...). */
const ALL_META_RULES: readonly ErrorMappingRule[] = [...META_RULES, ...DEFAULT_HTTP_RULES];

function toPostRef(result: { postId: string; permalink?: string }): ExternalPostRef {
  return { vendor: VENDOR, externalId: result.postId, ...(result.permalink ? { permalink: result.permalink } : {}) };
}

export class MetaPublishingProvider implements PublishingProvider {
  constructor(private readonly transport: MetaTransport) {}

  /** AC-3 — a rate-limit failure is `rate_limit` (retryable); the dispatcher (P13.06) reschedules within the window, never fails the item here. */
  async publish(request: PublishRequest): Promise<ExternalPostRef> {
    try {
      const result = await this.transport.publish({
        connection: request.connection,
        asset: request.asset,
        caption: request.caption,
        aiGenerated: request.aiGenerated,
        idempotencyKey: request.idempotencyKey,
      });
      // AC-4 — the platform's own id, invented nowhere else in the flow.
      return toPostRef(result);
    } catch (error) {
      throw normaliseProviderError(VENDOR, asVendorError(error), ALL_META_RULES);
    }
  }

  async fetchMetrics(ref: ExternalPostRef): Promise<RawMetrics> {
    try {
      const result = await this.transport.fetchMetrics(ref);
      return { post: ref, capturedAt: result.capturedAt, values: result.values };
    } catch (error) {
      throw normaliseProviderError(VENDOR, asVendorError(error), ALL_META_RULES);
    }
  }

  async refreshToken(connection: ProviderRef): Promise<TokenSet> {
    try {
      const result = await this.transport.refreshToken(connection);
      return {
        connection,
        accessTokenCiphertext: result.accessTokenCiphertext,
        ...(result.refreshTokenCiphertext ? { refreshTokenCiphertext: result.refreshTokenCiphertext } : {}),
        expiresAt: result.expiresAt,
      };
    } catch (error) {
      throw normaliseProviderError(VENDOR, asVendorError(error), ALL_META_RULES);
    }
  }
}

function asVendorError(error: unknown): MetaVendorError {
  if (error && typeof error === 'object') return error as MetaVendorError;
  return { message: error instanceof Error ? error.message : String(error) };
}
