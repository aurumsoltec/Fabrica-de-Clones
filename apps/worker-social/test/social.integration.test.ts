import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, withTenant, runMigrations, type TenantTransaction, type VyraDatabase } from '@vyra/database';
import { ProviderError, type PublishingProvider } from '@vyra/providers';
import { claimDuePublications, dispatchOne, dispatchDuePublications, type ClaimedPublication } from '../src/social/dispatcher';
import { checkConnectionHealth, checkDailyQuota } from '../src/social/connection-health';
import { buildPublishRequest, PublishSourceNotFoundError } from '../src/social/publish-request-builder';
import { refreshExpiringConnections } from '../src/social/token-refresh';
import { resolvePublishingProvider } from '../src/social/providers';
import { MetaPublishingProvider, TikTokPublishingProvider } from '@vyra/providers';
import { buildSocialConfig } from '../src/social/config';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from '../../../test/support/ephemeral-postgres-p13';

/**
 * P13.03/P13.04/P13.06/P13.07-09/P13.12 verification gates — the publication
 * dispatcher, pre-flight checks, publish-request builder and token-refresh
 * reconciler against real PostgreSQL and the P13 mock providers (FF-08 —
 * no billable call). Mirrors `apps/worker-media/test/media.integration.
 * test.ts`'s harness shape.
 */

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', 'packages', 'database', 'migrations');
const pg = startEphemeralPostgres();

const TENANT = randomUUID();
const USER = randomUUID();

let adminUrl: string;
let dbName: string;
let admin: Client;
let db: VyraDatabase;

const CONFIG = buildSocialConfig({
  SOCIAL_DISPATCHER_INTERVAL_MS: 60_000,
  SOCIAL_DISPATCHER_CLAIM_LIMIT: 10,
  SOCIAL_TOKEN_REFRESH_WINDOW_MS: 24 * 60 * 60 * 1000,
  SOCIAL_REFRESH_BATCH_LIMIT: 10,
  SOCIAL_INSTAGRAM_DAILY_POST_LIMIT: 2,
  SOCIAL_TIKTOK_UNAUDITED_DAILY_USER_LIMIT: 2,
  SOCIAL_TIKTOK_AUDITED: false,
  SOCIAL_TIKTOK_AIGC_FIELD_RESOLVED: true,
  PERFORMANCE_COLLECTION_WINDOWS: '1h:3600000,24h:86400000,7d:604800000,30d:2592000000',
  PERFORMANCE_COLLECTION_RETRY_BUDGET_MS: 6 * 60 * 60 * 1000,
  PERFORMANCE_COLLECTOR_BATCH_LIMIT: 100,
} as never);

beforeAll(async () => {
  if (!pg.available) throw new Error(`harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;
  dbName = uniqueDatabaseName();

  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  const dbUrl = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);
  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'Social Tenant','social-t')`, [TENANT]);
  await admin.query(`INSERT INTO "user" (id, type, email, password_hash) VALUES ($1,'portal',$2,'unused')`, [
    USER, `${USER}@example.com`,
  ]);
  await admin.query(`INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user')`, [
    randomUUID(), TENANT, USER,
  ]);

  db = createDatabase({ url: dbUrl, role: 'vyra_app' });
}, 180_000);

afterAll(async () => {
  await db?.close();
  await admin?.end();
  if (pg.available) {
    const bootstrap = new Client({ connectionString: adminUrl });
    await bootstrap.connect();
    await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await bootstrap.end();
  }
  stopEphemeralPostgres();
});

async function tx<T>(fn: (tx: TenantTransaction) => Promise<T>, tenantId: string = TENANT): Promise<T> {
  return withTenant(db, { tenantId }, fn);
}

async function seedConnection(
  overrides: Partial<{
    platform: 'instagram' | 'facebook' | 'tiktok';
    status: 'connect' | 'active' | 'expiring' | 'refreshed' | 'revoked' | 'invalid';
    tokenExpiresAt: Date | null;
    healthCheckFailedReason: string | null;
  }> = {},
): Promise<string> {
  const id = randomUUID();
  await admin.query(
    `INSERT INTO social_connection
       (id, tenant_id, platform, external_account_ref, access_token_ciphertext, status, token_expires_at, health_check_failed_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      TENANT,
      overrides.platform ?? 'instagram',
      `account-${id}`,
      Buffer.from('fixture-ciphertext'),
      overrides.status ?? 'active',
      overrides.tokenExpiresAt ?? null,
      overrides.healthCheckFailedReason ?? null,
    ],
  );
  return id;
}

async function seedPublishableContentItem(): Promise<string> {
  const requestId = randomUUID();
  const contentItemId = randomUUID();
  const scriptId = randomUUID();
  const assetId = randomUUID();
  await admin.query(
    `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by)
     VALUES ($1, $2, 'grow signups', 'instagram_reels', $3)`,
    [requestId, TENANT, USER],
  );
  await admin.query('INSERT INTO content_item (id, tenant_id, request_id) VALUES ($1, $2, $3)', [
    contentItemId, TENANT, requestId,
  ]);
  await admin.query(
    `INSERT INTO script (id, tenant_id, content_item_id, version_number, body, word_count, estimated_duration_seconds)
     VALUES ($1, $2, $3, 1, 'A fixture caption for the publish request.', 7, 15)`,
    [scriptId, TENANT, contentItemId],
  );
  await admin.query(
    `INSERT INTO media_asset (id, tenant_id, kind, s3_key, bytes, checksum) VALUES ($1, $2, 'video', $3, 1024, 'abc123')`,
    [assetId, TENANT, `fixtures/${assetId}.mp4`],
  );
  await admin.query(`UPDATE content_item SET current_script_id = $2, media_asset_id = $3 WHERE id = $1`, [
    contentItemId, scriptId, assetId,
  ]);
  return contentItemId;
}

async function seedScheduledPublication(
  contentItemId: string,
  channelId: string,
  overrides: Partial<{ scheduledFor: Date; status: 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled' }> = {},
): Promise<string> {
  const id = randomUUID();
  await admin.query(
    `INSERT INTO scheduled_publication (id, tenant_id, content_item_id, channel_id, scheduled_for, status)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      id,
      TENANT,
      contentItemId,
      channelId,
      overrides.scheduledFor ?? new Date(Date.now() - 60_000),
      overrides.status ?? 'scheduled',
    ],
  );
  return id;
}

describe('connection-health — pre-flight admission (P13.04)', () => {
  it('AC-1 — a null connection is not found', () => {
    expect(checkConnectionHealth(null).ok).toBe(false);
    expect(checkConnectionHealth(null).reason).toBe('connection_not_found');
  });

  it('AC-1 — an active connection with no failure reason is healthy', () => {
    expect(checkConnectionHealth({ status: 'active', healthCheckFailedReason: null } as never).ok).toBe(true);
  });

  it('AC-1 — a revoked connection is unhealthy', () => {
    const result = checkConnectionHealth({ status: 'revoked', healthCheckFailedReason: null } as never);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('connection_unhealthy');
  });

  it('AC-3 — the daily quota is configuration, not a literal: it blocks once the configured ceiling is reached', async () => {
    const channelId = await seedConnection({ platform: 'instagram' });
    // `scheduled_publication_live` is unique on (content_item_id, channel_id), so
    // two "already published to this channel" rows need two distinct content items.
    const itemA = await seedPublishableContentItem();
    const itemB = await seedPublishableContentItem();
    await admin.query(
      `INSERT INTO scheduled_publication (id, tenant_id, content_item_id, channel_id, scheduled_for, status, updated_at)
       VALUES ($1, $2, $3, $4, now(), 'published', now()), ($5, $2, $6, $4, now(), 'published', now())`,
      [randomUUID(), TENANT, itemA, channelId, randomUUID(), itemB],
    );
    const connection = { id: channelId, platform: 'instagram' as const };
    const result = await tx((t) => checkDailyQuota(t, connection as never, CONFIG));
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('quota_exceeded');
  });

  it('does not block a channel under its configured ceiling', async () => {
    const channelId = await seedConnection({ platform: 'instagram' });
    const connection = { id: channelId, platform: 'instagram' as const };
    const result = await tx((t) => checkDailyQuota(t, connection as never, CONFIG));
    expect(result.ok).toBe(true);
  });
});

describe('publish-request-builder — always discloses AI generation (P13.09 AC-1)', () => {
  it('builds a PublishRequest with aiGenerated always true, sourced from script + media_asset', async () => {
    const contentItemId = await seedPublishableContentItem();
    const request = await tx((t) =>
      buildPublishRequest(t, { contentItemId, publicationId: 'pub-1', connection: { platform: 'instagram', externalAccountRef: 'acct-1' } as never }),
    );
    expect(request.aiGenerated).toBe(true);
    expect(request.idempotencyKey).toBe('pub-1');
    expect(request.caption.length).toBeGreaterThan(0);
    expect(request.connection.vendor).toBe('meta');
    expect(request.asset.vendor).toBe('s3');
  });

  it('maps tiktok to the tiktok vendor', async () => {
    const contentItemId = await seedPublishableContentItem();
    const request = await tx((t) =>
      buildPublishRequest(t, { contentItemId, publicationId: 'pub-2', connection: { platform: 'tiktok', externalAccountRef: 'acct-2' } as never }),
    );
    expect(request.connection.vendor).toBe('tiktok');
  });

  it('throws PublishSourceNotFoundError when the item has no script/media yet', async () => {
    const requestId = randomUUID();
    const contentItemId = randomUUID();
    await admin.query(
      `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by) VALUES ($1, $2, 'x', 'instagram_reels', $3)`,
      [requestId, TENANT, USER],
    );
    await admin.query('INSERT INTO content_item (id, tenant_id, request_id) VALUES ($1, $2, $3)', [
      contentItemId, TENANT, requestId,
    ]);
    await expect(
      tx((t) => buildPublishRequest(t, { contentItemId, publicationId: 'pub-3', connection: { platform: 'instagram', externalAccountRef: 'a' } as never })),
    ).rejects.toThrow(PublishSourceNotFoundError);
  });
});

describe('providers — resolves the real adapter per platform (P13.07/P13.08)', () => {
  it('resolves MetaPublishingProvider for instagram and facebook', () => {
    expect(resolvePublishingProvider('instagram', CONFIG)).toBeInstanceOf(MetaPublishingProvider);
    expect(resolvePublishingProvider('facebook', CONFIG)).toBeInstanceOf(MetaPublishingProvider);
  });

  it('resolves TikTokPublishingProvider for tiktok', () => {
    expect(resolvePublishingProvider('tiktok', CONFIG)).toBeInstanceOf(TikTokPublishingProvider);
  });
});

describe('dispatcher — claims due publications with FOR UPDATE SKIP LOCKED (P13.06 AC-1/AC-5)', () => {
  it('claims only due, scheduled rows and marks them publishing', async () => {
    const channelId = await seedConnection();
    // `scheduled_publication_live` is unique on (content_item_id, channel_id) —
    // two rows on one channel need two distinct content items.
    const dueId = await seedScheduledPublication(await seedPublishableContentItem(), channelId, { scheduledFor: new Date(Date.now() - 60_000) });
    const notDueId = await seedScheduledPublication(await seedPublishableContentItem(), channelId, { scheduledFor: new Date(Date.now() + 60 * 60_000) });

    const claimed = await tx((t) => claimDuePublications(t, 10));
    const claimedIds = claimed.map((c) => c.id);
    expect(claimedIds).toContain(dueId);
    expect(claimedIds).not.toContain(notDueId);

    const row = await admin.query('SELECT status FROM scheduled_publication WHERE id = $1', [dueId]);
    expect(row.rows[0]!.status).toBe('publishing');
  });

  it('AC-5 — two concurrent claimers never claim the same row (SKIP LOCKED)', async () => {
    const channelId = await seedConnection();
    const ids = await Promise.all(
      Array.from({ length: 4 }, async () =>
        seedScheduledPublication(await seedPublishableContentItem(), channelId, { scheduledFor: new Date(Date.now() - 60_000) }),
      ),
    );

    const [claimedA, claimedB] = await Promise.all([
      tx((t) => claimDuePublications(t, 2)),
      tx((t) => claimDuePublications(t, 2)),
    ]);
    const claimedIdsA = new Set(claimedA.map((c) => c.id));
    const claimedIdsB = new Set(claimedB.map((c) => c.id));
    for (const id of claimedIdsA) expect(claimedIdsB.has(id)).toBe(false);
    expect(claimedIdsA.size + claimedIdsB.size).toBe(ids.length);
  });
});

describe('dispatcher — dispatchOne pre-flight and outcomes (P13.06 AC-2/AC-3, P13.12/FF-29)', () => {
  it('published — a healthy channel under quota calls the real mock adapter and returns an externalPostId', async () => {
    const channelId = await seedConnection({ platform: 'instagram' });
    const contentItemId = await seedPublishableContentItem();
    const claimed: ClaimedPublication = {
      id: (await seedScheduledPublication(contentItemId, channelId)),
      contentItemId,
      channelId,
      mode: 'auto',
    };
    const outcome = await tx((t) => dispatchOne(t, claimed, { config: CONFIG }));
    expect(outcome.outcome).toBe('published');
    if (outcome.outcome === 'published') expect(outcome.externalPostId.length).toBeGreaterThan(0);
  });

  it('blocked — an unhealthy (revoked) connection is blocked before any platform call', async () => {
    const channelId = await seedConnection({ platform: 'instagram', status: 'revoked' });
    const contentItemId = await seedPublishableContentItem();
    const claimed: ClaimedPublication = {
      id: (await seedScheduledPublication(contentItemId, channelId)),
      contentItemId,
      channelId,
      mode: 'auto',
    };
    const outcome = await tx((t) => dispatchOne(t, claimed, { config: CONFIG }));
    expect(outcome.outcome).toBe('blocked');
    if (outcome.outcome === 'blocked') expect(outcome.reason).toBe('connection_unhealthy');
  });

  it('blocked — a channel over its configured daily quota is blocked, even though healthy', async () => {
    const channelId = await seedConnection({ platform: 'instagram' });
    // `scheduled_publication_live` is unique on (content_item_id, channel_id) —
    // each of the two "already published" rows and the pending one need their own content item.
    const itemA = await seedPublishableContentItem();
    const itemB = await seedPublishableContentItem();
    const contentItemId = await seedPublishableContentItem();
    await admin.query(
      `INSERT INTO scheduled_publication (id, tenant_id, content_item_id, channel_id, scheduled_for, status, updated_at)
       VALUES ($1, $2, $3, $4, now(), 'published', now()), ($5, $2, $6, $4, now(), 'published', now())`,
      [randomUUID(), TENANT, itemA, channelId, randomUUID(), itemB],
    );
    const claimed: ClaimedPublication = {
      id: (await seedScheduledPublication(contentItemId, channelId)),
      contentItemId,
      channelId,
      mode: 'auto',
    };
    const outcome = await tx((t) => dispatchOne(t, claimed, { config: CONFIG }));
    expect(outcome.outcome).toBe('blocked');
    if (outcome.outcome === 'blocked') expect(outcome.reason).toBe('quota_exceeded');
  });

  it('failed — a ProviderError from the adapter surfaces its declared errorClass', async () => {
    const channelId = await seedConnection({ platform: 'instagram' });
    const contentItemId = await seedPublishableContentItem();
    const claimed: ClaimedPublication = {
      id: (await seedScheduledPublication(contentItemId, channelId)),
      contentItemId,
      channelId,
      mode: 'auto',
    };
    const failingProvider: PublishingProvider = {
      publish: async () => {
        throw new ProviderError('meta', { class: 'rate_limit', message: 'rate limited', producedNoGeneration: true });
      },
      fetchMetrics: async (ref) => ({ post: ref, capturedAt: new Date().toISOString(), values: {} }),
      refreshToken: async () => ({ connection: { vendor: 'meta', externalId: 'x' }, accessTokenCiphertext: 'x', expiresAt: new Date().toISOString() }),
    };
    const outcome = await tx((t) => dispatchOne(t, claimed, { config: CONFIG, resolveProvider: () => failingProvider }));
    expect(outcome.outcome).toBe('failed');
    if (outcome.outcome === 'failed') expect(outcome.errorClass).toBe('rate_limit');
  });

  it('FF-29 — the same publicationId (idempotencyKey) yields the same externalPostId on a retried dispatch, never a distinct one', async () => {
    const channelId = await seedConnection({ platform: 'instagram' });
    const contentItemId = await seedPublishableContentItem();
    const publicationId = await seedScheduledPublication(contentItemId, channelId);
    const claimed: ClaimedPublication = { id: publicationId, contentItemId, channelId, mode: 'auto' };

    const first = await tx((t) => dispatchOne(t, claimed, { config: CONFIG }));
    const second = await tx((t) => dispatchOne(t, claimed, { config: CONFIG }));
    expect(first.outcome).toBe('published');
    expect(second.outcome).toBe('published');
    if (first.outcome === 'published' && second.outcome === 'published') {
      expect(second.externalPostId).toBe(first.externalPostId);
    }
  });

  it('dispatchDuePublications drives an end-to-end claim + dispatch pass for a tenant', async () => {
    const channelId = await seedConnection({ platform: 'instagram' });
    const contentItemId = await seedPublishableContentItem();
    await seedScheduledPublication(contentItemId, channelId, { scheduledFor: new Date(Date.now() - 60_000) });
    const outcomes = await dispatchDuePublications(db, TENANT, { config: CONFIG });
    expect(outcomes.length).toBeGreaterThanOrEqual(1);
    expect(outcomes.every((o) => o.outcome === 'published' || o.outcome === 'blocked' || o.outcome === 'failed')).toBe(true);
  });
});

describe('token-refresh — hourly reconciler (P13.03 AC-1/AC-2/AC-3)', () => {
  it('AC-1 — refreshes a connection nearing expiry back to active with new ciphertext', async () => {
    const channelId = await seedConnection({ platform: 'instagram', tokenExpiresAt: new Date(Date.now() + 60_000) });
    const outcomes = await refreshExpiringConnections(db, TENANT, CONFIG);
    const mine = outcomes.find((o) => o.connectionId === channelId);
    expect(mine?.result).toBe('refreshed');
    const row = await admin.query('SELECT status FROM social_connection WHERE id = $1', [channelId]);
    expect(row.rows[0]!.status).toBe('active');
  });

  it('AC-3 — an authentication-class refresh failure marks the connection invalid, not merely expiring', async () => {
    const channelId = await seedConnection({ platform: 'instagram', tokenExpiresAt: new Date(Date.now() + 60_000) });
    const revokedProvider: PublishingProvider = {
      publish: async () => {
        throw new Error('not used');
      },
      fetchMetrics: async (ref) => ({ post: ref, capturedAt: new Date().toISOString(), values: {} }),
      refreshToken: async (): Promise<never> => {
        throw new ProviderError('meta', { class: 'authentication', message: 'token revoked', producedNoGeneration: true });
      },
    };
    const outcomes = await refreshExpiringConnections(db, TENANT, CONFIG, () => revokedProvider);
    const mine = outcomes.find((o) => o.connectionId === channelId);
    expect(mine?.result).toBe('invalid');
    const row = await admin.query('SELECT status FROM social_connection WHERE id = $1', [channelId]);
    expect(row.rows[0]!.status).toBe('invalid');

    // FR-NT01 "social integration expiring" (P16.06 AC-1) — the tenant's
    // portal user is notified when a connection needs reconnecting. Scoped
    // to this test's own connection: the shared tenant fixture can carry
    // other tests' `social_integration_expiring` rows too.
    const notification = await admin.query(
      "SELECT recipient_ref, payload FROM notification WHERE tenant_id = $1 AND kind = 'social_integration_expiring' AND payload->>'connectionId' = $2",
      [TENANT, channelId],
    );
    expect(notification.rowCount).toBe(1);
    expect(notification.rows[0].recipient_ref).toBe(USER);
  });

  it('AC-2 — a non-authentication refresh failure (e.g. rate limit) marks the connection expiring, not invalid', async () => {
    const channelId = await seedConnection({ platform: 'instagram', tokenExpiresAt: new Date(Date.now() + 60_000) });
    const rateLimitedProvider: PublishingProvider = {
      publish: async () => {
        throw new Error('not used');
      },
      fetchMetrics: async (ref) => ({ post: ref, capturedAt: new Date().toISOString(), values: {} }),
      refreshToken: async (): Promise<never> => {
        throw new ProviderError('meta', { class: 'rate_limit', message: 'try later', producedNoGeneration: true });
      },
    };
    const outcomes = await refreshExpiringConnections(db, TENANT, CONFIG, () => rateLimitedProvider);
    const mine = outcomes.find((o) => o.connectionId === channelId);
    expect(mine?.result).toBe('expiring');
    const row = await admin.query('SELECT status, health_check_failed_reason FROM social_connection WHERE id = $1', [channelId]);
    expect(row.rows[0]!.status).toBe('expiring');
    expect(row.rows[0]!.health_check_failed_reason).not.toBeNull();
  });

  it('does not touch a connection far from its expiry window', async () => {
    const channelId = await seedConnection({ platform: 'instagram', tokenExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) });
    const outcomes = await refreshExpiringConnections(db, TENANT, CONFIG);
    expect(outcomes.find((o) => o.connectionId === channelId)).toBeUndefined();
  });
});
