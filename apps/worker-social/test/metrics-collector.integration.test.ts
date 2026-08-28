import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, withTenant, runMigrations, type TenantTransaction, type VyraDatabase } from '@vyra/database';
import { ProviderError, type PublishingProvider } from '@vyra/providers';
import {
  collectDueWindows,
  findPublishedCandidates,
  type CollectionCandidate,
} from '../src/social/metrics-collector';
import { normalizeMetrics } from '../src/social/metrics-normalize';
import { buildSocialConfig, type SocialConfig } from '../src/social/config';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from '../../../test/support/ephemeral-postgres-p13';

/**
 * P14.02-P14.05 verification gates — the metric collector against real
 * PostgreSQL and the P13 mock transports (FF-08 — no billable call).
 * `apps/worker-social/test/social.integration.test.ts` covers the
 * dispatcher/token-refresh/connection-health; this file is the collector's
 * own concern.
 */

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', 'packages', 'database', 'migrations');
const pg = startEphemeralPostgres();

const TENANT = randomUUID();
const USER = randomUUID();

let adminUrl: string;
let dbName: string;
let admin: Client;
let db: VyraDatabase;

function buildConfig(overrides: Partial<SocialConfig> = {}): SocialConfig {
  return {
    ...buildSocialConfig({
      SOCIAL_DISPATCHER_INTERVAL_MS: 60_000,
      SOCIAL_DISPATCHER_CLAIM_LIMIT: 10,
      SOCIAL_TOKEN_REFRESH_WINDOW_MS: 24 * 60 * 60 * 1000,
      SOCIAL_REFRESH_BATCH_LIMIT: 10,
      SOCIAL_INSTAGRAM_DAILY_POST_LIMIT: 100,
      SOCIAL_TIKTOK_UNAUDITED_DAILY_USER_LIMIT: 100,
      SOCIAL_TIKTOK_AUDITED: false,
      SOCIAL_TIKTOK_AIGC_FIELD_RESOLVED: true,
      PERFORMANCE_COLLECTION_WINDOWS: '1h:3600000,24h:86400000,7d:604800000,30d:2592000000',
      PERFORMANCE_COLLECTION_RETRY_BUDGET_MS: 6 * 60 * 60 * 1000,
      PERFORMANCE_COLLECTOR_BATCH_LIMIT: 100,
    } as never),
    ...overrides,
  };
}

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
  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'Metrics Tenant','metrics-t')`, [TENANT]);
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

async function seedPublishedPublication(
  platform: 'instagram' | 'facebook' | 'tiktok',
  publishedAt: Date,
): Promise<CollectionCandidate> {
  const channelId = randomUUID();
  await admin.query(
    `INSERT INTO social_connection (id, tenant_id, platform, external_account_ref, access_token_ciphertext, status)
     VALUES ($1, $2, $3, $4, $5, 'active')`,
    [channelId, TENANT, platform, `account-${channelId}`, Buffer.from('fixture')],
  );

  const requestId = randomUUID();
  const contentItemId = randomUUID();
  await admin.query(
    `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by)
     VALUES ($1, $2, 'grow signups', 'instagram_reels', $3)`,
    [requestId, TENANT, USER],
  );
  await admin.query('INSERT INTO content_item (id, tenant_id, request_id) VALUES ($1, $2, $3)', [
    contentItemId, TENANT, requestId,
  ]);

  const publicationId = randomUUID();
  const externalPostId = `mock-post-${publicationId}`;
  await admin.query(
    `INSERT INTO scheduled_publication
       (id, tenant_id, content_item_id, channel_id, scheduled_for, status, external_post_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'published', $6, $5)`,
    [publicationId, TENANT, contentItemId, channelId, publishedAt, externalPostId],
  );

  return { publicationId, channelId, platform, externalPostId, publishedAt };
}

describe('findPublishedCandidates — the collector\'s own candidate pool', () => {
  it('finds a published publication with an external post id', async () => {
    const publishedAt = new Date(Date.now() - 2 * 3600_000);
    const candidate = await seedPublishedPublication('instagram', publishedAt);
    const candidates = await tx((t) => findPublishedCandidates(t, 100));
    expect(candidates.some((c) => c.publicationId === candidate.publicationId)).toBe(true);
  });
});

describe('collectDueWindows — scheduling relative to publication time (P14.02)', () => {
  it('AC-1 — a window not yet elapsed is not_due; one that has elapsed is collected', async () => {
    const publishedAt = new Date();
    const candidate = await seedPublishedPublication('instagram', publishedAt);
    const config = buildConfig({
      performanceCollectionWindows: [
        { bucket: 'soon', offsetMs: 1000 },
        { bucket: 'later', offsetMs: 10 * 24 * 60 * 60 * 1000 },
      ],
    });
    const outcomes = await tx((t) =>
      collectDueWindows(t, candidate, { config, now: () => publishedAt.getTime() + 2000 }),
    );
    expect(outcomes.find((o) => o.bucket === 'soon')?.outcome).toBe('collected');
    expect(outcomes.find((o) => o.bucket === 'later')?.outcome).toBe('not_due');
  });

  it('AC-2 — the window set is configuration: changing it changes what is due, with no code change', async () => {
    const publishedAt = new Date();
    const candidate = await seedPublishedPublication('instagram', publishedAt);
    const now = () => publishedAt.getTime() + 5000;

    const narrow = buildConfig({ performanceCollectionWindows: [{ bucket: 'only', offsetMs: 1000 }] });
    const outcomesNarrow = await tx((t) => collectDueWindows(t, candidate, { config: narrow, now }));
    expect(outcomesNarrow).toHaveLength(1);

    const candidate2 = await seedPublishedPublication('instagram', publishedAt);
    const wide = buildConfig({
      performanceCollectionWindows: [
        { bucket: 'a', offsetMs: 1000 },
        { bucket: 'b', offsetMs: 2000 },
        { bucket: 'c', offsetMs: 3000 },
      ],
    });
    const outcomesWide = await tx((t) => collectDueWindows(t, candidate2, { config: wide, now }));
    expect(outcomesWide).toHaveLength(3);
  });
});

describe('collectDueWindows — idempotent collection (P14.03)', () => {
  it('AC-2 — a retried collection for the same bucket inserts nothing twice', async () => {
    const publishedAt = new Date();
    const candidate = await seedPublishedPublication('instagram', publishedAt);
    const config = buildConfig({ performanceCollectionWindows: [{ bucket: '1h', offsetMs: 0 }] });

    const first = await tx((t) => collectDueWindows(t, candidate, { config, now: () => publishedAt.getTime() + 10 }));
    expect(first[0]!.outcome).toBe('collected');

    const second = await tx((t) => collectDueWindows(t, candidate, { config, now: () => publishedAt.getTime() + 20 }));
    expect(second[0]!.outcome).toBe('already_collected');

    const row = await admin.query(
      `SELECT count(*)::int AS n FROM performance_snapshot WHERE publication_id = $1 AND captured_bucket = '1h'`,
      [candidate.publicationId],
    );
    expect(row.rows[0].n).toBe(1);
  });

  it('AC-2 — two concurrent collections for the same bucket still leave exactly one row (ON CONFLICT DO NOTHING)', async () => {
    const publishedAt = new Date();
    const candidate = await seedPublishedPublication('instagram', publishedAt);
    const config = buildConfig({ performanceCollectionWindows: [{ bucket: '1h', offsetMs: 0 }] });
    const now = () => publishedAt.getTime() + 10;

    await Promise.all([
      tx((t) => collectDueWindows(t, candidate, { config, now })),
      tx((t) => collectDueWindows(t, candidate, { config, now })),
    ]);

    const row = await admin.query(
      `SELECT count(*)::int AS n FROM performance_snapshot WHERE publication_id = $1 AND captured_bucket = '1h'`,
      [candidate.publicationId],
    );
    expect(row.rows[0].n).toBe(1);
  });
});

describe('per-platform normalization (P14.04)', () => {
  it('AC-1/AC-2 — collects through fetchMetrics and normalizes only the fields Meta returns, leaving watch_time null', async () => {
    const publishedAt = new Date();
    const candidate = await seedPublishedPublication('instagram', publishedAt);
    const config = buildConfig({ performanceCollectionWindows: [{ bucket: '1h', offsetMs: 0 }] });

    await tx((t) => collectDueWindows(t, candidate, { config, now: () => publishedAt.getTime() + 10 }));

    const row = await admin.query(
      `SELECT views, reach, likes, comments, shares, saves, watch_time, avg_watch_time, raw_payload
         FROM performance_snapshot WHERE publication_id = $1 AND captured_bucket = '1h'`,
      [candidate.publicationId],
    );
    const r = row.rows[0];
    expect(r.views).not.toBeNull();
    expect(r.reach).not.toBeNull();
    expect(r.likes).not.toBeNull();
    expect(r.saves).not.toBeNull();
    expect(r.watch_time).toBeNull();
    expect(r.avg_watch_time).toBeNull();
    expect(r.raw_payload.impressions).toBeDefined();
  });

  it('AC-2/AC-5 — TikTok normalizes watch-time fields but leaves reach and saves null (no invented field)', async () => {
    const publishedAt = new Date();
    const candidate = await seedPublishedPublication('tiktok', publishedAt);
    const config = buildConfig({ performanceCollectionWindows: [{ bucket: '1h', offsetMs: 0 }] });

    await tx((t) => collectDueWindows(t, candidate, { config, now: () => publishedAt.getTime() + 10 }));

    const row = await admin.query(
      `SELECT views, reach, likes, saves, watch_time, avg_watch_time, raw_payload
         FROM performance_snapshot WHERE publication_id = $1 AND captured_bucket = '1h'`,
      [candidate.publicationId],
    );
    const r = row.rows[0];
    expect(r.views).not.toBeNull();
    expect(r.likes).not.toBeNull();
    expect(r.watch_time).not.toBeNull();
    expect(r.avg_watch_time).not.toBeNull();
    expect(r.reach).toBeNull();
    expect(r.saves).toBeNull();
    expect(r.raw_payload.play_count).toBeDefined();
  });

  it('unit — normalizeMetrics never invents a field neither fixture returned', () => {
    const meta = normalizeMetrics('instagram', {
      post: { vendor: 'meta', externalId: 'x' },
      capturedAt: new Date().toISOString(),
      values: { impressions: 10 },
    });
    expect(meta.views).toBe(10);
    expect(meta.reach).toBeNull();
    expect(meta.watchTime).toBeNull();

    const tiktok = normalizeMetrics('tiktok', {
      post: { vendor: 'tiktok', externalId: 'x' },
      capturedAt: new Date().toISOString(),
      values: { play_count: 10 },
    });
    expect(tiktok.views).toBe(10);
    expect(tiktok.reach).toBeNull();
    expect(tiktok.saves).toBeNull();
  });
});

describe('partial data and collection-gap handling (P14.05)', () => {
  it('AC-2/AC-3 — a failing platform stays retry_pending within its budget, then becomes a permanent gap once the budget elapses with no fabricated value', async () => {
    const publishedAt = new Date();
    const candidate = await seedPublishedPublication('instagram', publishedAt);
    const config = buildConfig({
      performanceCollectionWindows: [{ bucket: '1h', offsetMs: 0 }],
      performanceCollectionRetryBudgetMs: 1000,
    });
    const failingProvider: PublishingProvider = {
      publish: async () => {
        throw new Error('not used');
      },
      fetchMetrics: async (): Promise<never> => {
        throw new ProviderError('meta', { class: 'rate_limit', message: 'try later', producedNoGeneration: true });
      },
      refreshToken: async (): Promise<never> => {
        throw new Error('not used');
      },
    };

    const withinBudget = await tx((t) =>
      collectDueWindows(t, candidate, { config, resolveProvider: () => failingProvider, now: () => publishedAt.getTime() + 500 }),
    );
    expect(withinBudget[0]!.outcome).toBe('retry_pending');

    let gapCallCount = 0;
    const countingFailingProvider: PublishingProvider = {
      ...failingProvider,
      fetchMetrics: async (): Promise<never> => {
        gapCallCount += 1;
        throw new Error('should never be called past the retry budget');
      },
    };
    const pastBudget = await tx((t) =>
      collectDueWindows(t, candidate, {
        config,
        resolveProvider: () => countingFailingProvider,
        now: () => publishedAt.getTime() + 5000,
      }),
    );
    expect(pastBudget[0]!.outcome).toBe('gap');
    expect(gapCallCount).toBe(0);

    const row = await admin.query(
      `SELECT count(*)::int AS n FROM performance_snapshot WHERE publication_id = $1 AND captured_bucket = '1h'`,
      [candidate.publicationId],
    );
    expect(row.rows[0].n).toBe(0);
  });

  it('AC-4 — a gap in one window never blocks collection of another due window for the same publication', async () => {
    const publishedAt = new Date();
    const candidate = await seedPublishedPublication('instagram', publishedAt);
    const config = buildConfig({
      performanceCollectionWindows: [
        { bucket: 'expired', offsetMs: 0 },
        { bucket: 'fresh', offsetMs: 4900 },
      ],
      performanceCollectionRetryBudgetMs: 1000,
    });
    const failingProvider: PublishingProvider = {
      publish: async () => {
        throw new Error('not used');
      },
      fetchMetrics: async (ref) => {
        if (ref.externalId === candidate.externalPostId) {
          throw new ProviderError('meta', { class: 'unavailable', message: 'down', producedNoGeneration: true });
        }
        throw new Error('unreachable');
      },
      refreshToken: async (): Promise<never> => {
        throw new Error('not used');
      },
    };
    // "expired" is due at +0, budget extends to +1000, and now is +5000 — past budget, a gap.
    // "fresh" is due at +4900, budget extends to +5900, and now (+5000) is inside that window — still retrying.
    const outcomes = await tx((t) =>
      collectDueWindows(t, candidate, { config, resolveProvider: () => failingProvider, now: () => publishedAt.getTime() + 5000 }),
    );
    expect(outcomes.find((o) => o.bucket === 'expired')?.outcome).toBe('gap');
    expect(outcomes.find((o) => o.bucket === 'fresh')?.outcome).toBe('retry_pending');
  });

  it('AC-1 — a partial platform response yields a snapshot with the available fields and the full raw payload retained', async () => {
    const publishedAt = new Date();
    const candidate = await seedPublishedPublication('instagram', publishedAt);
    const config = buildConfig({ performanceCollectionWindows: [{ bucket: '1h', offsetMs: 0 }] });
    const partialProvider: PublishingProvider = {
      publish: async () => {
        throw new Error('not used');
      },
      fetchMetrics: async (ref) => ({
        post: ref,
        capturedAt: new Date().toISOString(),
        values: { impressions: 500 },
      }),
      refreshToken: async (): Promise<never> => {
        throw new Error('not used');
      },
    };
    const outcomes = await tx((t) =>
      collectDueWindows(t, candidate, { config, resolveProvider: () => partialProvider, now: () => publishedAt.getTime() + 10 }),
    );
    expect(outcomes[0]!.outcome).toBe('collected');

    const row = await admin.query(
      `SELECT views, likes, raw_payload FROM performance_snapshot WHERE publication_id = $1`,
      [candidate.publicationId],
    );
    expect(Number(row.rows[0].views)).toBe(500);
    expect(row.rows[0].likes).toBeNull();
    expect(row.rows[0].raw_payload).toEqual({ impressions: 500 });
  });
});
