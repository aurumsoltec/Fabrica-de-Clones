import {
  createNotification,
  findConnectionsNearingExpiry,
  markConnectionExpiring,
  markConnectionInvalid,
  markConnectionRefreshed,
  withTenant,
  type SocialConnectionRow,
  type TenantTransaction,
  type VyraDatabase,
} from '@vyra/database';
import { isProviderError, type PublishingProvider } from '@vyra/providers';
import { newCorrelationId } from '@vyra/observability';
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

/**
 * MVP has one portal user per tenant (`prd.md` §12.2) — the recipient is
 * that tenant's `membership` row, domain-authority resolution rather than
 * an arbitrary/first user.
 */
async function notifySocialIntegrationExpiring(
  tx: TenantTransaction,
  connectionId: string,
  platform: SocialConnectionRow['platform'],
): Promise<void> {
  const recipient = await tx.client.query<{ user_id: string }>(
    `SELECT user_id FROM membership WHERE tenant_id = $1 AND role = 'portal_user' LIMIT 1`,
    [tx.tenantId],
  );
  const recipientRef = recipient.rows[0]?.user_id;
  if (!recipientRef) return;
  await createNotification(tx, {
    kind: 'social_integration_expiring',
    recipientRef,
    payload: { connectionId, platform },
    correlationId: newCorrelationId(),
  });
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
        // FR-NT01 "social integration expiring" (P16.06 AC-1) — fires for
        // both outcomes here: a still-expiring connection this pass could
        // not refresh, and one the platform has already revoked. Both need
        // the same tenant action (reconnect).
        await notifySocialIntegrationExpiring(tx, connection.id, connection.platform);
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
