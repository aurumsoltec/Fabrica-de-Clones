import {
  findConnectionsNearingExpiry,
  markConnectionExpiring,
  markConnectionInvalid,
  markConnectionRefreshed,
  withTenant,
  type SocialConnectionRow,
  type VyraDatabase,
} from '@vyra/database';
import { isProviderError, type PublishingProvider } from '@vyra/providers';
import type { SocialConfig } from './config';
import { resolvePublishingProvider } from './providers';

/**
 * The token refresh/revocation reconciler (P13.03) — `social-publishing.md`
 * §2.2: "An hourly job refreshes tokens approaching expiry"; §5: "token
 * invalid/expired: connection -> invalid, notify tenant, item back to
 * READY." Same shape as `apps/worker-media/src/media/render-reconciler.ts`:
 * a pure, directly-testable pass, invoked per tenant (`social_connection` is
 * client-owned, RLS-enforced) — the caller supplies the cadence (an hourly
 * schedule is `social-publishing.md`'s documented value, not enforced here).
 *
 * AC-4 (the notification event, and reverting an in-flight item to READY) is
 * a cross-process concern this pass cannot perform itself — same documented
 * gap as the render reconciler: `apps/worker-social` has no path to
 * `apps/api`'s `WorkflowEngine` (`architecture.md` §2.2's fixed package
 * set). This pass resolves each connection's new state; a caller with
 * engine access acts on a `status === 'invalid'` result to unblock the item.
 */

export interface TokenRefreshOutcome {
  connectionId: string;
  result: 'refreshed' | 'expiring' | 'invalid';
}

export async function refreshExpiringConnections(
  db: VyraDatabase,
  tenantId: string,
  config: SocialConfig,
  resolveProvider: (platform: SocialConnectionRow['platform']) => PublishingProvider = (p) => resolvePublishingProvider(p, config),
): Promise<TokenRefreshOutcome[]> {
  const outcomes: TokenRefreshOutcome[] = [];

  await withTenant(db, { tenantId }, async (tx) => {
    const before = new Date(Date.now() + config.tokenRefreshWindowMs);
    const candidates = await findConnectionsNearingExpiry(tx.client, tenantId, before, config.refreshBatchLimit);

    for (const connection of candidates) {
      const provider = resolveProvider(connection.platform);
      try {
        const tokens = await provider.refreshToken({ vendor: connection.platform === 'tiktok' ? 'tiktok' : 'meta', externalId: connection.externalAccountRef });
        await markConnectionRefreshed(tx.client, tenantId, connection.id, {
          accessTokenCiphertext: Buffer.from(tokens.accessTokenCiphertext, 'utf8'),
          refreshTokenCiphertext: tokens.refreshTokenCiphertext ? Buffer.from(tokens.refreshTokenCiphertext, 'utf8') : null,
          tokenExpiresAt: new Date(tokens.expiresAt),
        });
        outcomes.push({ connectionId: connection.id, result: 'refreshed' });
      } catch (error) {
        // AC-3 — a rejection classed `authentication` means the platform
        // revoked authorization; anything else (rate limit, transient
        // unavailability) is a retryable "still expiring", not a hard
        // revocation.
        const revoked = isProviderError(error) && error.errorClass === 'authentication';
        if (revoked) {
          await markConnectionInvalid(tx.client, tenantId, connection.id, 'token refresh reports the platform revoked authorization');
          outcomes.push({ connectionId: connection.id, result: 'invalid' });
        } else {
          const reason = isProviderError(error) ? error.message : 'token refresh failed';
          await markConnectionExpiring(tx.client, tenantId, connection.id, reason);
          outcomes.push({ connectionId: connection.id, result: 'expiring' });
        }
      }
    }
  });

  return outcomes;
}

export async function refreshExpiringConnectionsAllTenants(
  db: VyraDatabase,
  config: SocialConfig,
): Promise<Array<{ tenantId: string; outcomes: TokenRefreshOutcome[] }>> {
  const tenants = await db.pool.query<{ id: string }>('SELECT id FROM tenant ORDER BY id');
  const results = [];
  for (const { id: tenantId } of tenants.rows) {
    const outcomes = await refreshExpiringConnections(db, tenantId, config);
    results.push({ tenantId, outcomes });
  }
  return results;
}
