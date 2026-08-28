import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import { seedWorkflowFixture } from '../workflow/support/fixtures';
import { walkHappyPath } from '../workflow/support/walkthrough';

/**
 * `GET /content-items?channel=` — P15.08 AC-1, the third allowlisted filter
 * (`content_request.channel`, FR-CR03) alongside `state` and `campaignId`.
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

function cookiesFrom(res: request.Response): { cookieHeader: string } {
  const cookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
  return { cookieHeader: cookies.map((c) => c.split(';')[0]).join('; ') };
}

describe('GET /content-items?channel=', () => {
  it('returns items whose content_request.channel matches, via the request join', async () => {
    const t = await app();
    const engine = t.app.get(WorkflowEngine);
    const catalog = t.app.get(WorkflowCatalog);
    const fixture = await seedWorkflowFixture(t);
    const state = await walkHappyPath({ admin: t.admin, engine, catalog, fixture }, 'T01');

    const login = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: fixture.portalEmail, password: fixture.portalPassword });
    const { cookieHeader } = cookiesFrom(login);

    const matching = await request(t.server)
      .get('/api/v1/content-items')
      .query({ channel: 'instagram' })
      .set('Cookie', cookieHeader);
    expect(matching.status).toBe(200);
    expect(matching.body.data.map((i: { id: string }) => i.id)).toContain(state.item.id);

    const nonMatching = await request(t.server)
      .get('/api/v1/content-items')
      .query({ channel: 'tiktok' })
      .set('Cookie', cookieHeader);
    expect(nonMatching.status).toBe(200);
    expect(nonMatching.body.data.map((i: { id: string }) => i.id)).not.toContain(state.item.id);
  });
});
