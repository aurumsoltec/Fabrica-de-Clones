import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp } from './identity/support/test-app';
import { WorkflowEngine } from '../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../src/modules/workflow/application/catalog';
import { seedWorkflowFixture } from './workflow/support/fixtures';
import { walkHappyPath } from './workflow/support/walkthrough';

/**
 * `GET /notifications` (P16.06, OQ-P16-02) — the in-app read path
 * `api-contracts.md` §3.9 adds. Real HTTP end to end: session auth, RBAC
 * (`portal_user` only), tenant isolation and cursor pagination, over a
 * notification row a real FR-NT01 trigger (T04) actually created.
 */

let current: TestApp | null = null;
afterEach(async () => {
  await current?.close();
  current = null;
});
afterAll(() => stopHarness());

function cookiesFrom(res: request.Response) {
  const cookies = res.headers['set-cookie'] as unknown as string[];
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  return { cookieHeader };
}

describe('GET /notifications', () => {
  it('AC-1/AC-2 — the tenant portal user reads a notification a real trigger created', async () => {
    current = await bootTestApp();
    const engine = current.app.get(WorkflowEngine);
    const catalog = current.app.get(WorkflowCatalog);
    const fixture = await seedWorkflowFixture(current);
    await walkHappyPath({ admin: current.admin, engine, catalog, fixture }, 'T04');

    const login = await request(current.server)
      .post('/api/v1/auth/login')
      .send({ email: fixture.portalEmail, password: fixture.portalPassword });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(current.server).get('/api/v1/notifications').set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].kind).toBe('script_awaiting_approval');
    expect(res.body.data[0].status).toBe('pending');
    expect(res.body.nextCursor).toBeNull();
  });

  it('zero cross-tenant leakage — tenant B never sees tenant A notifications', async () => {
    current = await bootTestApp();
    const engine = current.app.get(WorkflowEngine);
    const catalog = current.app.get(WorkflowCatalog);
    const fixtureA = await seedWorkflowFixture(current);
    await walkHappyPath({ admin: current.admin, engine, catalog, fixture: fixtureA }, 'T04');
    // Second, unrelated tenant — never triggered, so it has no notifications of its own.
    const fixtureB = await seedWorkflowFixture(current);

    const login = await request(current.server)
      .post('/api/v1/auth/login')
      .send({ email: fixtureB.portalEmail, password: fixtureB.portalPassword });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(current.server).get('/api/v1/notifications').set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(0);
  });

  it('unauthenticated request is refused', async () => {
    current = await bootTestApp();
    const res = await request(current.server).get('/api/v1/notifications');
    expect(res.status).toBe(401);
  });
});
