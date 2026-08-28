import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { withTenant, setApprovalPolicy } from '@vyra/database';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import { seedWorkflowFixture } from '../workflow/support/fixtures';
import { walkHappyPath } from '../workflow/support/walkthrough';

/**
 * `GET /content-items/{id}/script` — ADR-0036 (P15.06 dependency closure).
 * AC-1 (script text + provenance) and AC-3 (tenant approval-policy
 * disclosure) of `P15.06.story.md`.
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

function cookiesFrom(res: request.Response): { cookieHeader: string; csrf: string } {
  const cookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  const csrfMatch = /vyra_csrf=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_csrf=')) ?? '');
  if (!csrfMatch) throw new Error('no vyra_csrf cookie');
  return { cookieHeader, csrf: csrfMatch[1]! };
}

describe('GET /content-items/:id/script', () => {
  it('AC-1 — returns the current script text, version, word count, duration and revision list', async () => {
    const t = await app();
    const engine = t.app.get(WorkflowEngine);
    const catalog = t.app.get(WorkflowCatalog);
    const fixture = await seedWorkflowFixture(t);
    const state = await walkHappyPath({ admin: t.admin, engine, catalog, fixture }, 'T04');

    const login = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: fixture.portalEmail, password: fixture.portalPassword });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server).get(`/api/v1/content-items/${state.item.id}/script`).set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(state.scriptId);
    expect(res.body.contentItemId).toBe(state.item.id);
    expect(res.body.versionNumber).toBe(1);
    expect(res.body.body).toBe('Walkthrough script body');
    expect(res.body.wordCount).toBe(4);
    expect(res.body.estimatedDurationSeconds).toBe(30);
    expect(res.body.status).toBe('current');
    expect(Array.isArray(res.body.revisions)).toBe(true);
    // AC-3, MANUAL is the schema default (no policy row seeded).
    expect(res.body.tenantScriptApprovalMode).toBe('MANUAL');
  });

  it('AC-3 — discloses the tenant AUTO policy rather than a silent MANUAL assumption', async () => {
    const t = await app();
    const engine = t.app.get(WorkflowEngine);
    const catalog = t.app.get(WorkflowCatalog);
    const fixture = await seedWorkflowFixture(t);
    const state = await walkHappyPath({ admin: t.admin, engine, catalog, fixture }, 'T04');

    await withTenant(t.database, { tenantId: fixture.tenantId }, (tx) =>
      setApprovalPolicy(tx, { scriptApprovalMode: 'AUTO', updatedBy: fixture.internalUsers.ADMIN }),
    );

    const login = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: fixture.portalEmail, password: fixture.portalPassword });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server).get(`/api/v1/content-items/${state.item.id}/script`).set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.tenantScriptApprovalMode).toBe('AUTO');
  });

  it('a foreign tenant is refused, not merely filtered', async () => {
    const t = await app();
    const engine = t.app.get(WorkflowEngine);
    const catalog = t.app.get(WorkflowCatalog);
    const fixture = await seedWorkflowFixture(t);
    const state = await walkHappyPath({ admin: t.admin, engine, catalog, fixture }, 'T04');

    const otherPortal = await t.seedPortalUser();
    const login = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: otherPortal.email, password: otherPortal.password });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server).get(`/api/v1/content-items/${state.item.id}/script`).set('Cookie', cookieHeader);
    expect(res.status).toBe(404);
  });
});

describe('GET /content-items/:id — P15.07 AC-4', () => {
  it('discloses the tenant video-approval policy alongside the item, MANUAL by default', async () => {
    const t = await app();
    const engine = t.app.get(WorkflowEngine);
    const catalog = t.app.get(WorkflowCatalog);
    const fixture = await seedWorkflowFixture(t);
    const state = await walkHappyPath({ admin: t.admin, engine, catalog, fixture }, 'T04');

    const login = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: fixture.portalEmail, password: fixture.portalPassword });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server).get(`/api/v1/content-items/${state.item.id}`).set('Cookie', cookieHeader);
    expect(res.status).toBe(200);
    expect(res.body.tenantVideoApprovalMode).toBe('MANUAL');
  });

  it('discloses AUTO rather than a silent MANUAL assumption', async () => {
    const t = await app();
    const engine = t.app.get(WorkflowEngine);
    const catalog = t.app.get(WorkflowCatalog);
    const fixture = await seedWorkflowFixture(t);
    const state = await walkHappyPath({ admin: t.admin, engine, catalog, fixture }, 'T04');

    await withTenant(t.database, { tenantId: fixture.tenantId }, (tx) =>
      setApprovalPolicy(tx, { videoApprovalMode: 'AUTO', updatedBy: fixture.internalUsers.ADMIN }),
    );

    const login = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: fixture.portalEmail, password: fixture.portalPassword });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server).get(`/api/v1/content-items/${state.item.id}`).set('Cookie', cookieHeader);
    expect(res.status).toBe(200);
    expect(res.body.tenantVideoApprovalMode).toBe('AUTO');
  });
});
