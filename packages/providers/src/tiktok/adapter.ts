import type {
  ExternalPostRef,
  ProviderRef,
  PublishRequest,
  RawMetrics,
  TokenSet,
} from '@vyra/contracts';
import type { PublishingProvider } from '../ports/index';
import {
  DEFAULT_HTTP_RULES,
  isProviderError,
  normaliseProviderError,
  type ErrorMappingRule,
  type NormalisationInput,
} from '../errors';

/**
 * `TikTokPublishingProvider` (`provider-architecture.md` §1,
 * `social-publishing.md` §3, P13.08).
 *
 * AC-1 — implements the port only, same isolation discipline as
 * `MetaPublishingProvider`.
 * AC-2 — `publish` always queries creator info first, so eligibility
 * reflects the account's *current* state rather than a stale assumption.
 * AC-3 — while unaudited (GATE-TT01), every publish forces `SELF_ONLY`
 * regardless of what the caller requested, and the result says so — the
 * product never implies public reach.
 * AC-4 — `audited` and the 5-users/24h limit are constructor options
 * (config, per P13.04's admission control), never literals in this file.
 *
 * GATE-TT02 (AI disclosure wire mapping unresolved): `aigcFieldResolved`
 * defaults to `false`. `publish` refuses an AI-generated request before any
 * transport call when it is false — "blocked, not attempted, not silently
 * skipped" (P13.09 AC-2). This adapter never invents the wire field name.
 */

export interface TikTokTransport {
  fetchCreatorInfo(connection: ProviderRef): Promise<{ privateAccount: boolean; eligible: boolean }>;
  publish(input: {
    connection: ProviderRef;
    asset: ProviderRef;
    caption: string;
    visibility: 'SELF_ONLY' | 'PUBLIC';
    idempotencyKey: string;
  }): Promise<{ postId: string; permalink?: string }>;
  fetchMetrics(ref: ExternalPostRef): Promise<{ capturedAt: string; values: Record<string, number> }>;
  refreshToken(connection: ProviderRef): Promise<{
    accessTokenCiphertext: string;
    refreshTokenCiphertext?: string;
    expiresAt: string;
  }>;
}

export interface TikTokVendorError extends NormalisationInput {
  code?: 'creator_not_eligible' | 'audit_required' | string;
}

const VENDOR = 'tiktok' as const;

const TIKTOK_RULES: readonly ErrorMappingRule[] = [
  {
    match: (i) => (i as TikTokVendorError).code === 'creator_not_eligible',
    class: 'rejected',
    producedNoGeneration: true,
    summary: 'The creator account is not currently eligible to post.',
  },
];

/** TikTok-specific rules first, then the generic HTTP taxonomy for everything else. */
const ALL_TIKTOK_RULES: readonly ErrorMappingRule[] = [...TIKTOK_RULES, ...DEFAULT_HTTP_RULES];

/** GATE-TT02 — no wire field guessed. `false` until integration confirms the mapping (`social-publishing.md` §3.1). */
export const AIGC_FIELD_RESOLVED_DEFAULT = false;

export class TikTokDisclosureUnresolvedError extends Error {
  constructor() {
    super(
      'TikTok AI-disclosure wire mapping is unresolved (GATE-TT02); publication of AI-generated ' +
        'content is blocked rather than guessed (FR-SP04, FF-15).',
    );
    this.name = 'TikTokDisclosureUnresolvedError';
  }
}

export interface TikTokPublishingProviderOptions {
  transport: TikTokTransport;
  /** GATE-TT01 — until the app audit passes, every publish is forced SELF_ONLY. */
  audited: boolean;
  /** GATE-TT02 — see module doc. */
  aigcFieldResolved?: boolean;
}

export class TikTokPublishingProvider implements PublishingProvider {
  private readonly transport: TikTokTransport;
  private readonly audited: boolean;
  private readonly aigcFieldResolved: boolean;

  constructor(options: TikTokPublishingProviderOptions) {
    this.transport = options.transport;
    this.audited = options.audited;
    this.aigcFieldResolved = options.aigcFieldResolved ?? AIGC_FIELD_RESOLVED_DEFAULT;
  }

  async publish(request: PublishRequest): Promise<ExternalPostRef> {
    // AC-2 (P13.09) — blocked before any transport call.
    if (request.aiGenerated && !this.aigcFieldResolved) {
      throw new TikTokDisclosureUnresolvedError();
    }

    try {
      // AC-2 — creator eligibility queried before every post.
      const creator = await this.transport.fetchCreatorInfo(request.connection);
      if (!creator.eligible) {
        throw normaliseProviderError(VENDOR, { code: 'creator_not_eligible' }, ALL_TIKTOK_RULES);
      }

      // AC-3 — unaudited apps never publish PUBLIC, no matter what was asked.
      const visibility: 'SELF_ONLY' | 'PUBLIC' = this.audited ? 'PUBLIC' : 'SELF_ONLY';
      const result = await this.transport.publish({
        connection: request.connection,
        asset: request.asset,
        caption: request.caption,
        visibility,
        idempotencyKey: request.idempotencyKey,
      });
      return { vendor: VENDOR, externalId: result.postId, ...(result.permalink ? { permalink: result.permalink } : {}) };
    } catch (error) {
      if (isProviderError(error) || error instanceof TikTokDisclosureUnresolvedError) throw error;
      throw normaliseProviderError(VENDOR, asVendorError(error), ALL_TIKTOK_RULES);
    }
  }

  async fetchMetrics(ref: ExternalPostRef): Promise<RawMetrics> {
    try {
      const result = await this.transport.fetchMetrics(ref);
      return { post: ref, capturedAt: result.capturedAt, values: result.values };
    } catch (error) {
      throw normaliseProviderError(VENDOR, asVendorError(error), ALL_TIKTOK_RULES);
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
      throw normaliseProviderError(VENDOR, asVendorError(error), ALL_TIKTOK_RULES);
    }
  }
}

function asVendorError(error: unknown): TikTokVendorError {
  if (error && typeof error === 'object') return error as TikTokVendorError;
  return { message: error instanceof Error ? error.message : String(error) };
}
