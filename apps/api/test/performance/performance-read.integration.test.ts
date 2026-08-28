import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { MetaPublishingProvider, TikTokPublishingProvider } from '@vyra/providers';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import { seedWorkflowFixture } from '../workflow/support/fixtures';
import { walkHappyPath } from '../workflow/support/walkthrough';

/**
 * P14.06/P14.07/P14.08 — class 3 contract coverage for `GET /performance`.
 * `performance_snapshot` rows are seeded directly (the collector itself is
 * `apps/worker-social/test/social.integration.test.ts`'s concern, P14.02-05)
 * — this file proves the HTTP read path: filtering, null-vs-zero (I-PF1),
 * per-platform (never aggregated) results, tenant derivation, and FF-16's
 * dynamic half — zero provider calls observed against the mock.
 */

let current: TestApp | null = null;
async function app(): Promise<TestApp> {
  current = await bootTestApp();
  return current;
}
afterEach(async () => {
  await current?.close();
  current = null;
});
afterAll(() => stopHarness());

async function harness(t: TestApp) {
  const engine = t.app.get(WorkflowEngine);
  const catalog = t.app.get(WorkflowCatalog);
  const fixture = await seedWorkflowFixture(t);
  return { engine, catalog, fixture, admin: t.admin };
}

function cookiesFrom(res: request.Response): { cookieHeader: string; csrf: string } {
  const cookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  const csrfMatch = /vyra_csrf=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_csrf=')) ?? '');
  if (!csrfMatch) throw new Error('no vyra_csrf cookie');
  return { cookieHeader, csrf: csrfMatch[1]! };
}

async function loginAsPortalUser(t: TestApp, tenantId: string) {
  const user = await t.seedPortalUser({ tenantId });
  const login = await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
  return cookiesFrom(login);
}

async function seedSnapshot(
  admin: TestApp['admin'],
  tenantId: string,
  publicationId: string,
  overrides: Partial<{
    platform: 'instagram' | 'facebook' | 'tiktok';
    capturedBucket: string;
    likes: number | null;
    saves: number | null;
  }> = {},
): Promise<string> {
  const id = randomUUID();
  await admin.query(
    `INSERT INTO performance_snapshot
       (id, tenant_id, publication_id, platform, external_content_id, captured_at, captured_bucket,
        likes, saves, raw_payload)
     VALUES ($1, $2, $3, $4, 'mock-post-1', now(), $5, $6, $7, $8::jsonb)`,
    [
      id,
      tenantId,
      publicationId,
      overrides.platform ?? 'instagram',
      overrides.capturedBucket ?? '1h',
      overrides.likes === undefined ? 42 : overrides.likes,
      overrides.saves === undefined ? null : overrides.saves,
      JSON.stringify({ like_count: 42 }),
    ],
  );
  return id;
}

describe('GET /performance', () => {
  it('AC-1 — serves snapshots filtered by contentItemId, platform and window', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    const snapshotId = await seedSnapshot(admin, fixture.tenantId, publicationId!, { capturedBucket: '1h' });
    await seedSnapshot(admin, fixture.tenantId, publicationId!, { capturedBucket: '24h' });
    const { cookieHeader } = await loginAsPortalUser(t, fixture.tenantId);

    const res = await request(t.server)
      .get('/api/v1/performance')
      .query({ contentItemId: item.id, platform: 'instagram', window: '1h' })
      .set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe(snapshotId);
    expect(res.body.data[0].capturedBucket).toBe('1h');
    expect(res.body.data[0].publicationId).toBe(publicationId);
  });

  it('EX-P14-02 — a metric absent on the platform is null, never zero (I-PF1)', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    await seedSnapshot(admin, fixture.tenantId, publicationId!, { saves: null });
    const { cookieHeader } = await loginAsPortalUser(t, fixture.tenantId);

    const res = await request(t.server)
      .get('/api/v1/performance')
      .query({ contentItemId: item.id })
      .set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.data[0].saves).toBeNull();
    expect(res.body.data[0].saves).not.toBe(0);
    expect(res.body.data[0].likes).toBe(42);
  });

  it('AC-3 — results are per-platform; the response computes no cross-platform aggregate', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    await seedSnapshot(admin, fixture.tenantId, publicationId!);
    const { cookieHeader } = await loginAsPortalUser(t, fixture.tenantId);

    const res = await request(t.server)
      .get('/api/v1/performance')
      .query({ contentItemId: item.id })
      .set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: expect.any(Array) });
    const keys = Object.keys(res.body.data[0]);
    expect(keys.some((k) => /aggregate|total/i.test(k))).toBe(false);
  });

  it("AC-4 — derives tenant from the session; another tenant's snapshot never appears", async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    await seedSnapshot(admin, fixture.tenantId, publicationId!);

    const otherPortal = await t.seedPortalUser();
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: otherPortal.email, password: otherPortal.password });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server).get('/api/v1/performance').set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('EX-P14-01 / FF-16 AC-2 — opening the endpoint observes zero provider calls against the mock', async () => {
    const metaSpy = vi.spyOn(MetaPublishingProvider.prototype, 'fetchMetrics');
    const tiktokSpy = vi.spyOn(TikTokPublishingProvider.prototype, 'fetchMetrics');
    try {
      const t = await app();
      const { engine, catalog, fixture, admin } = await harness(t);
      const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
      await seedSnapshot(admin, fixture.tenantId, publicationId!);
      const { cookieHeader } = await loginAsPortalUser(t, fixture.tenantId);

      const res = await request(t.server)
        .get('/api/v1/performance')
        .query({ contentItemId: item.id })
        .set('Cookie', cookieHeader);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(metaSpy).not.toHaveBeenCalled();
      expect(tiktokSpy).not.toHaveBeenCalled();
    } finally {
      metaSpy.mockRestore();
      tiktokSpy.mockRestore();
    }
  });
});
