import type { PoolClient } from 'pg';

/**
 * `social_connection` CRUD — `database-schema.md` §3.6, P13.02, P13.03,
 * P13.04. Function-based, `PoolClient`-parametered like
 * `subscription/operations.ts`: both `apps/api` (the OAuth flow, the
 * `GET /social-connections` health read) and `apps/worker-social` (the
 * refresh reconciler, the dispatcher's pre-flight) call these against a
 * `TenantTransaction`'s `.client` — the RLS policy scopes every statement,
 * so no function here takes `tenantId` as a filter beyond what the query
 * text already binds for clarity and defense in depth.
 */

export type SocialPlatform = 'instagram' | 'facebook' | 'tiktok';
export type SocialConnectionStatus = 'connect' | 'active' | 'expiring' | 'refreshed' | 'revoked' | 'invalid';

export interface SocialConnectionRow {
  id: string;
  tenantId: string;
  platform: SocialPlatform;
  externalAccountRef: string;
  scopes: string[];
  accessTokenCiphertext: Buffer;
  refreshTokenCiphertext: Buffer | null;
  tokenExpiresAt: Date | null;
  status: SocialConnectionStatus;
  healthCheckFailedReason: string | null;
  connectedAt: Date;
  updatedAt: Date;
}

interface Row {
  id: string;
  tenant_id: string;
  platform: SocialPlatform;
  external_account_ref: string;
  scopes: string[];
  access_token_ciphertext: Buffer;
  refresh_token_ciphertext: Buffer | null;
  token_expires_at: Date | null;
  status: SocialConnectionStatus;
  health_check_failed_reason: string | null;
  connected_at: Date;
  updated_at: Date;
}

const COLUMNS =
  'id, tenant_id, platform, external_account_ref, scopes, access_token_ciphertext, ' +
  'refresh_token_ciphertext, token_expires_at, status, health_check_failed_reason, connected_at, updated_at';

function toRow(r: Row): SocialConnectionRow {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    platform: r.platform,
    externalAccountRef: r.external_account_ref,
    scopes: r.scopes,
    accessTokenCiphertext: r.access_token_ciphertext,
    refreshTokenCiphertext: r.refresh_token_ciphertext,
    tokenExpiresAt: r.token_expires_at,
    status: r.status,
    healthCheckFailedReason: r.health_check_failed_reason,
    connectedAt: r.connected_at,
    updatedAt: r.updated_at,
  };
}

export interface UpsertSocialConnectionInput {
  id: string;
  tenantId: string;
  platform: SocialPlatform;
  externalAccountRef: string;
  scopes: string[];
  accessTokenCiphertext: Buffer;
  refreshTokenCiphertext: Buffer | null;
  tokenExpiresAt: Date | null;
}

/**
 * OAuth callback completion (P13.02 AC-1/AC-2). Reconnecting the same
 * platform + account updates the existing live row rather than creating a
 * duplicate (`social_connection_live_account_idx`, migration 0026) — the
 * same "at most one live row" shape `scheduled_publication_live` uses for
 * schedules.
 */
export async function upsertSocialConnection(
  client: PoolClient,
  input: UpsertSocialConnectionInput,
): Promise<SocialConnectionRow> {
  const existing = await client.query<Row>(
    `SELECT ${COLUMNS} FROM social_connection
      WHERE tenant_id = $1 AND platform = $2 AND external_account_ref = $3
        AND status NOT IN ('revoked', 'invalid')`,
    [input.tenantId, input.platform, input.externalAccountRef],
  );
  const live = existing.rows[0];

  if (live) {
    const result = await client.query<Row>(
      `UPDATE social_connection
          SET scopes = $2, access_token_ciphertext = $3, refresh_token_ciphertext = $4,
              token_expires_at = $5, status = 'active', health_check_failed_reason = NULL, updated_at = now()
        WHERE id = $1
        RETURNING ${COLUMNS}`,
      [live.id, input.scopes, input.accessTokenCiphertext, input.refreshTokenCiphertext, input.tokenExpiresAt],
    );
    return toRow(result.rows[0]!);
  }

  const result = await client.query<Row>(
    `INSERT INTO social_connection
       (id, tenant_id, platform, external_account_ref, scopes, access_token_ciphertext,
        refresh_token_ciphertext, token_expires_at, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
     RETURNING ${COLUMNS}`,
    [
      input.id,
      input.tenantId,
      input.platform,
      input.externalAccountRef,
      input.scopes,
      input.accessTokenCiphertext,
      input.refreshTokenCiphertext,
      input.tokenExpiresAt,
    ],
  );
  return toRow(result.rows[0]!);
}

export async function findSocialConnectionById(
  client: PoolClient,
  tenantId: string,
  id: string,
): Promise<SocialConnectionRow | null> {
  const result = await client.query<Row>(
    `SELECT ${COLUMNS} FROM social_connection WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id],
  );
  return result.rows[0] ? toRow(result.rows[0]) : null;
}

export async function listSocialConnections(client: PoolClient, tenantId: string): Promise<SocialConnectionRow[]> {
  const result = await client.query<Row>(
    `SELECT ${COLUMNS} FROM social_connection WHERE tenant_id = $1 ORDER BY connected_at ASC`,
    [tenantId],
  );
  return result.rows.map(toRow);
}

/**
 * The refresh reconciler's own claim query (P13.03 AC-1) —
 * `social_connection_expiring_idx` (migration 0026).
 */
export async function findConnectionsNearingExpiry(
  client: PoolClient,
  tenantId: string,
  before: Date,
  limit: number,
): Promise<SocialConnectionRow[]> {
  const result = await client.query<Row>(
    `SELECT ${COLUMNS} FROM social_connection
      WHERE tenant_id = $1 AND status IN ('active', 'expiring')
        AND token_expires_at IS NOT NULL AND token_expires_at < $2
      ORDER BY token_expires_at ASC LIMIT $3`,
    [tenantId, before, limit],
  );
  return result.rows.map(toRow);
}

/** P13.03 AC-1/AC-2 — a successful refresh writes the new ciphertext and returns the connection to `active`. */
export async function markConnectionRefreshed(
  client: PoolClient,
  tenantId: string,
  id: string,
  tokens: { accessTokenCiphertext: Buffer; refreshTokenCiphertext: Buffer | null; tokenExpiresAt: Date | null },
): Promise<void> {
  await client.query(
    `UPDATE social_connection
        SET status = 'active', access_token_ciphertext = $3, refresh_token_ciphertext = $4,
            token_expires_at = $5, health_check_failed_reason = NULL, updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id, tokens.accessTokenCiphertext, tokens.refreshTokenCiphertext, tokens.tokenExpiresAt],
  );
}

/** P13.03 AC-2 — a failed refresh moves the connection to `expiring`, carrying the failure reason. */
export async function markConnectionExpiring(client: PoolClient, tenantId: string, id: string, reason: string): Promise<void> {
  await client.query(
    `UPDATE social_connection SET status = 'expiring', health_check_failed_reason = $3, updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id, reason],
  );
}

/**
 * P13.03 AC-3 — revocation detected at the platform moves the connection to
 * `invalid` and blocks further scheduling; P13.04's remediation text is
 * `healthCheckFailedReason` on the row `GET /social-connections` returns.
 */
export async function markConnectionInvalid(client: PoolClient, tenantId: string, id: string, reason: string): Promise<void> {
  await client.query(
    `UPDATE social_connection SET status = 'invalid', health_check_failed_reason = $3, updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id, reason],
  );
}

/**
 * `DELETE /social-connections/{id}` (P13.02 AC-5). A status write, not a
 * row deletion — the table's own grant is `SELECT, INSERT, UPDATE` only
 * (migration 0026), so a plaintext-adjacent audit trail of "this connection
 * existed and was disconnected" survives by construction.
 */
export async function revokeSocialConnection(client: PoolClient, tenantId: string, id: string): Promise<void> {
  await client.query(
    `UPDATE social_connection SET status = 'revoked', health_check_failed_reason = NULL, updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id],
  );
}

/** P13.04 AC-1 — connection health as scheduling/dispatch admission control sees it. */
export function isConnectionHealthy(connection: Pick<SocialConnectionRow, 'status' | 'healthCheckFailedReason'>): boolean {
  return (
    (connection.status === 'active' || connection.status === 'expiring' || connection.status === 'refreshed') &&
    connection.healthCheckFailedReason === null
  );
}
