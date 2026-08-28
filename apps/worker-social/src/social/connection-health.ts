import { isConnectionHealthy, type SocialConnectionRow } from '@vyra/database';
import type { TenantTransaction } from '@vyra/database';
import type { SocialConfig } from './config';

/**
 * Pre-flight connection validation and quota admission control (P13.04).
 * ADR-0017: "connection health... validated before scheduling," and again
 * at dispatch (`social-publishing.md` §4) — this module is shared by both
 * call sites (the schedule route resolves `channelConnected` itself via
 * `isConnectionHealthy` directly; the dispatcher re-checks here, plus quota).
 */

export type PreflightFailureReason =
  | 'connection_not_found'
  | 'connection_unhealthy'
  | 'quota_exceeded';

export interface PreflightResult {
  ok: boolean;
  reason?: PreflightFailureReason;
}

/** AC-3 — the Instagram/TikTok daily ceilings are configuration, consumed here, never a literal at the call site. */
export async function checkDailyQuota(
  tx: TenantTransaction,
  connection: SocialConnectionRow,
  config: SocialConfig,
): Promise<PreflightResult> {
  const limit = connection.platform === 'tiktok' ? config.tiktokUnauditedDailyUserLimit : config.instagramDailyPostLimit;
  const result = await tx.client.query<{ n: string }>(
    `SELECT COUNT(*) AS n FROM scheduled_publication
      WHERE tenant_id = $1 AND channel_id = $2 AND status = 'published' AND updated_at > now() - interval '24 hours'`,
    [tx.tenantId, connection.id],
  );
  const count = Number(result.rows[0]!.n);
  if (count >= limit) return { ok: false, reason: 'quota_exceeded' };
  return { ok: true };
}

/** AC-1 (dispatch pre-flight, `social-publishing.md` §4) — token validity + connection health, re-checked at dispatch time, not only at schedule time. */
export function checkConnectionHealth(connection: SocialConnectionRow | null): PreflightResult {
  if (!connection) return { ok: false, reason: 'connection_not_found' };
  if (!isConnectionHealthy(connection)) return { ok: false, reason: 'connection_unhealthy' };
  return { ok: true };
}
