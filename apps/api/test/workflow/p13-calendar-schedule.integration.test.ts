import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import { seedSocialConnection, seedWorkflowFixture } from './support/fixtures';
import { walkHappyPath } from './support/walkthrough';

/**
 * P13.01 (`GET /calendar`), P13.05 (`POST /content-items/{id}/schedule`,
 * `DELETE /scheduled-publications/{id}`) — class 3 contract coverage; T17's
 * own state-machine semantics are already proven by
 * `t17-t23.class5.integration.test.ts` against the engine directly. This
 * file proves the HTTP layer: real `channelConnected` resolution from
 * `social_connection` health (P13.04), the calendar read shape (FR-CA01),
 * and that cancellation frees the partial unique index for a reschedule.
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

describe('POST /content-items/:id/schedule', () => {
  it('AC-1 — schedules a READY item to a healthy channel, resolving channelConnected from social_connection', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T15');
    const channelId = await seedSocialConnection(admin, fixture.tenantId);
    const { cookieHeader, csrf } = await loginAsPortalUser(t, fixture.tenantId);

    const res = await request(t.server)
      .post(`/api/v1/content-items/${item.id}/schedule`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ channelId, scheduledFor: new Date(Date.now() + 60_000).toISOString(), mode: 'manual' });

    expect(res.status).toBe(200);
    expect(res.body.state).toBe('SCHEDULED');
    const row = await admin.query(
      `SELECT channel_id, mode FROM scheduled_publication WHERE tenant_id = $1 AND content_item_id = $2`,
      [fixture.tenantId, item.id],
    );
    expect(row.rows[0].channel_id).toBe(channelId);
    expect(row.rows[0].mode).toBe('manual');
  });

  it('AC-3 — refuses with connection_invalid when the channel has no healthy social_connection row', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T15');
    const { cookieHeader, csrf } = await loginAsPortalUser(t, fixture.tenantId);

    const res = await request(t.server)
      .post(`/api/v1/content-items/${item.id}/schedule`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ channelId: randomUUID(), scheduledFor: new Date(Date.now() + 60_000).toISOString() });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('connection_invalid');
  });

  it('AC-3 — refuses a revoked connection the same way as a missing one', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T15');
    const channelId = await seedSocialConnection(admin, fixture.tenantId);
    await admin.query(`UPDATE social_connection SET status = 'revoked' WHERE id = $1`, [channelId]);
    const { cookieHeader, csrf } = await loginAsPortalUser(t, fixture.tenantId);

    const res = await request(t.server)
      .post(`/api/v1/content-items/${item.id}/schedule`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ channelId, scheduledFor: new Date(Date.now() + 60_000).toISOString() });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('connection_invalid');
  });
});

describe('DELETE /scheduled-publications/:id', () => {
  it('AC-4 — cancels the schedule and frees the partial unique index for a later reschedule', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T17');
    const { cookieHeader, csrf } = await loginAsPortalUser(t, fixture.tenantId);

    const del = await request(t.server)
      .delete(`/api/v1/scheduled-publications/${publicationId}`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf);
    expect(del.status).toBe(204);

    const cancelled = await admin.query(`SELECT status FROM scheduled_publication WHERE id = $1`, [publicationId]);
    expect(cancelled.rows[0].status).toBe('cancelled');

    // The content_item itself stays SCHEDULED — `workflows-state-machines.md`
    // §2.2 names no transition back to READY from a cancelled schedule; T21
    // ("any -> CANCELLED") is the actual escape hatch for the whole item.
    // AC-4's "frees the partial unique index for a later reschedule" is
    // proven at the schema level: a fresh row for the same item+channel now
    // inserts cleanly, which `scheduled_publication_live`'s `WHERE status <>
    // 'cancelled'` predicate is what makes possible.
    const row = await admin.query(`SELECT channel_id FROM scheduled_publication WHERE id = $1`, [publicationId]);
    const channelId = row.rows[0].channel_id as string;
    await admin.query(
      `INSERT INTO scheduled_publication (id, tenant_id, content_item_id, channel_id, scheduled_for)
       VALUES ($1, $2, $3, $4, now() + interval '1 hour')`,
      [randomUUID(), fixture.tenantId, item.id, channelId],
    );
    const live = await admin.query(
      `SELECT COUNT(*) AS n FROM scheduled_publication
        WHERE tenant_id = $1 AND content_item_id = $2 AND channel_id = $3 AND status <> 'cancelled'`,
      [fixture.tenantId, item.id, channelId],
    );
    expect(Number(live.rows[0].n)).toBe(1);
  });

  it('returns 404 for a schedule that does not exist', async () => {
    const t = await app();
    const { fixture } = await harness(t);
    const { cookieHeader, csrf } = await loginAsPortalUser(t, fixture.tenantId);

    const res = await request(t.server)
      .delete(`/api/v1/scheduled-publications/${randomUUID()}`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf);
    expect(res.status).toBe(404);
  });
});

describe('GET /calendar', () => {
  it('AC-2 — returns scheduled publications in range with every FR-CA01 field', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T17');
    const { cookieHeader } = await loginAsPortalUser(t, fixture.tenantId);

    const scheduledForRow = await admin.query(`SELECT scheduled_for FROM scheduled_publication WHERE id = $1`, [publicationId]);
    const scheduledFor = new Date(scheduledForRow.rows[0].scheduled_for as Date);
    const from = new Date(scheduledFor.getTime() - 3600_000).toISOString();
    const to = new Date(scheduledFor.getTime() + 3600_000).toISOString();

    const res = await request(t.server).get('/api/v1/calendar').query({ from, to }).set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    const entry = res.body.data.find((e: { id: string }) => e.id === publicationId);
    expect(entry).toBeDefined();
    expect(entry.contentItemId).toBe(item.id);
    expect(entry.platform).toBe('instagram');
    expect(entry.status).toBe('scheduled');
    expect(entry.mode).toBe('manual');
    expect(entry.externalPostId).toBeNull();
  });

  it('EX-P13-01a — a publication outside the requested window is not returned', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T17');
    const { cookieHeader } = await loginAsPortalUser(t, fixture.tenantId);

    // A window that is entirely in the past, far from the (future) scheduled_for the walkthrough set.
    const res = await request(t.server)
      .get('/api/v1/calendar')
      .query({ from: '2000-01-01T00:00:00Z', to: '2000-01-02T00:00:00Z' })
      .set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.data.find((e: { id: string }) => e.id === publicationId)).toBeUndefined();
  });

  it('AC-4 — derives tenant from the session; another tenant\'s publication never appears', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T17');

    // A second, unrelated tenant/session.
    const otherPortal = await t.seedPortalUser();
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: otherPortal.email, password: otherPortal.password });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server)
      .get('/api/v1/calendar')
      .query({ from: '2000-01-01T00:00:00Z', to: '2100-01-01T00:00:00Z' })
      .set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.data.find((e: { id: string }) => e.id === publicationId)).toBeUndefined();
  });
});
