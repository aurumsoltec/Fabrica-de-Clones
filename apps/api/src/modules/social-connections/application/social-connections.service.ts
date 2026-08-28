import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  findSocialConnectionById,
  listSocialConnections,
  revokeSocialConnection,
  upsertSocialConnection,
  withTenant,
  type SocialConnectionRow,
  type VyraDatabase,
} from '@vyra/database';
import { encryptSocialToken, createOAuthState, verifyOAuthState } from '@vyra/security';
import type { SocialConnectionView, SocialPlatform, StartOAuthResponse } from '@vyra/contracts';
import { DATABASE } from '../../../common/database/database.tokens';
import { AppError } from '../../../common/errors/app-error';
import {
  SOCIAL_CONNECTIONS_CONFIG,
  SOCIAL_OAUTH_TRANSPORT,
  type SocialConnectionsConfig,
  type SocialOAuthTransport,
} from '../domain/ports';

export class OAuthStateMismatchError extends Error {
  constructor() {
    super('OAuth state parameter does not match the session that started the flow.');
    this.name = 'OAuthStateMismatchError';
  }
}

/**
 * `social-connections` (module 14) — the OAuth acquisition flow (P13.02).
 * `PublishingProvider.refreshToken` (P13.03's reconciler, `apps/worker-social`)
 * and this service's `startOAuth`/`completeOAuth` are the only two paths
 * that ever produce a `social_connection` row's ciphertext columns.
 */
@Injectable()
export class SocialConnectionsService {
  constructor(
    @Inject(DATABASE) private readonly database: VyraDatabase,
    @Inject(SOCIAL_OAUTH_TRANSPORT) private readonly transport: SocialOAuthTransport,
    @Inject(SOCIAL_CONNECTIONS_CONFIG) private readonly config: SocialConnectionsConfig,
  ) {}

  /** AC-1 — "begins the authorization code flow with a `state` parameter bound to the session." */
  startOAuth(sessionId: string, platform: SocialPlatform): StartOAuthResponse {
    const state = createOAuthState({ sessionId, platform }, this.config.oauthStateSigningKey);
    const scopes = this.config.scopesByPlatform[platform] ?? [];
    const authorizationUrl = this.transport.authorizationUrl({ platform, state, scopes });
    return { authorizationUrl, state };
  }

  /** AC-1/AC-2/AC-3 — verify `state`, exchange `code`, persist ciphertext-only. */
  async completeOAuth(
    tenantId: string,
    sessionId: string,
    input: { platform: SocialPlatform; state: string; code: string },
  ): Promise<SocialConnectionView> {
    const stateValid = verifyOAuthState(
      input.state,
      { sessionId, platform: input.platform },
      this.config.oauthStateSigningKey,
      this.config.oauthStateMaxAgeMs,
    );
    if (!stateValid) throw new OAuthStateMismatchError();

    const exchanged = await this.transport.exchangeCode({ platform: input.platform, code: input.code });

    const accessTokenCiphertext = encryptSocialToken(exchanged.accessToken, this.config.tokenEncryptionKey);
    const refreshTokenCiphertext = exchanged.refreshToken
      ? encryptSocialToken(exchanged.refreshToken, this.config.tokenEncryptionKey)
      : null;
    const tokenExpiresAt = new Date(Date.now() + exchanged.expiresInSeconds * 1000);

    const row = await withTenant(this.database, { tenantId }, (tx) =>
      upsertSocialConnection(tx.client, {
        id: randomUUID(),
        tenantId,
        platform: input.platform,
        externalAccountRef: exchanged.externalAccountRef,
        scopes: this.config.scopesByPlatform[input.platform] ?? [],
        accessTokenCiphertext,
        refreshTokenCiphertext,
        tokenExpiresAt,
      }),
    );
    return toView(row);
  }

  async list(tenantId: string): Promise<SocialConnectionView[]> {
    const rows = await withTenant(this.database, { tenantId }, (tx) => listSocialConnections(tx.client, tenantId));
    return rows.map(toView);
  }

  /** AC-5 — "disconnects." A status write (`revoked`), never a row deletion — the table grants no DELETE. */
  async disconnect(tenantId: string, id: string): Promise<void> {
    await withTenant(this.database, { tenantId }, async (tx) => {
      const existing = await findSocialConnectionById(tx.client, tenantId, id);
      if (!existing) throw AppError.notFound();
      await revokeSocialConnection(tx.client, tenantId, id);
    });
  }
}

function toView(row: SocialConnectionRow): SocialConnectionView {
  return {
    id: row.id,
    platform: row.platform,
    externalAccountRef: row.externalAccountRef,
    scopes: row.scopes,
    status: row.status,
    tokenExpiresAt: row.tokenExpiresAt ? row.tokenExpiresAt.toISOString() : null,
    healthCheckFailedReason: row.healthCheckFailedReason,
    connectedAt: row.connectedAt.toISOString(),
  };
}
