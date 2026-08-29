import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import { seedWorkflowFixture } from './support/fixtures';
import { walkHappyPath } from './support/walkthrough';

/**
 * P12.02 — `POST /studio/content-items/{id}/qa` (T13/T14). Class 3 (contract)
 * + class 6 (authorization) coverage for the route itself; the transition
 * semantics (state machine, idempotency) are already proven by
 * t13-t16.class5.integration.test.ts against the engine directly.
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

async function loginAs(t: TestApp, role: 'QA_REVIEWER' | 'OPERATIONS_MANAGER', tenantId: string | null = null) {
  const user = await t.seedInternalUser({ internalRole: role, tenantId });
  const login = await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
  return cookiesFrom(login);
}

describe('POST /studio/content-items/:id/qa', () => {
  it('AC — QA_REVIEWER submits a pass verdict, advancing the item to VIDEO_REVIEW', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    const { cookieHeader, csrf } = await loginAs(t, 'QA_REVIEWER');

    const res = await request(t.server)
      .post(`/api/v1/studio/content-items/${item.id}/qa`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId: fixture.tenantId, verdict: 'pass' });

    expect(res.status).toBe(200);
    expect(res.body.state).toBe('VIDEO_REVIEW');

    const qa = await admin.query('SELECT verdict, policy FROM qa_record WHERE tenant_id = $1 AND content_item_id = $2', [
      fixture.tenantId, item.id,
    ]);
    expect(qa.rows[0].verdict).toBe('pass');
    expect(qa.rows[0].policy).toBe('HUMAN_REQUIRED');
  });

  it('EX-P12-03 — a fail verdict with no reason in findings is refused (T14 requires one)', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    const { cookieHeader, csrf } = await loginAs(t, 'QA_REVIEWER');

    const res = await request(t.server)
      .post(`/api/v1/studio/content-items/${item.id}/qa`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId: fixture.tenantId, verdict: 'fail' });

    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it('EX-P12-02 — an actor who is not QA_REVIEWER is denied, not filtered to a 404', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    const { cookieHeader, csrf } = await loginAs(t, 'OPERATIONS_MANAGER');

    const res = await request(t.server)
      .post(`/api/v1/studio/content-items/${item.id}/qa`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId: fixture.tenantId, verdict: 'pass' });

    expect(res.status).toBe(403);
  });

  it('a fail verdict with a reason writes an auditable QAFailed record and moves the item to REVISION_REQUESTED', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    const { cookieHeader, csrf } = await loginAs(t, 'QA_REVIEWER');

    const res = await request(t.server)
      .post(`/api/v1/studio/content-items/${item.id}/qa`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId: fixture.tenantId, verdict: 'fail', findings: { reason: 'lip-sync drift past 2 frames' } });

    expect(res.status).toBe(200);
    expect(res.body.state).toBe('REVISION_REQUESTED');

    // P12.02 / api-contracts.md §4 — Studio mutations write an audit record.
    const audit = await admin.query(
      `SELECT action FROM audit_record WHERE tenant_id = $1 AND subject_id = $2 AND action = 'qa.fail'`,
      [fixture.tenantId, item.id],
    );
    expect(audit.rows).toHaveLength(1);
  });
});

describe('P22.06 AC-3 — the checklist gate is server-enforced, not merely a disabled button', () => {
  it('a configured, unconfirmed checklist item refuses the verdict; confirming it lets the verdict through', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    const { cookieHeader, csrf } = await loginAs(t, 'QA_REVIEWER');

    const checklistItemId = randomUUID();
    await admin.query(
      `INSERT INTO qa_checklist_item (id, tenant_id, label, sort_order, active) VALUES ($1, $2, $3, 0, true)`,
      [checklistItemId, fixture.tenantId, 'Audio matches script'],
    );

    const checklistRes = await request(t.server)
      .get('/api/v1/studio/qa-checklist')
      .query({ tenantId: fixture.tenantId })
      .set('Cookie', cookieHeader);
    expect(checklistRes.status).toBe(200);
    expect(checklistRes.body.data).toEqual([{ id: checklistItemId, label: 'Audio matches script' }]);

    const unconfirmed = await request(t.server)
      .post(`/api/v1/studio/content-items/${item.id}/qa`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId: fixture.tenantId, verdict: 'pass' });
    expect(unconfirmed.status).toBe(422);
    expect(unconfirmed.body.code).toBe('validation_failed');

    const stillUnchanged = await admin.query('SELECT state FROM content_item WHERE id = $1', [item.id]);
    expect(stillUnchanged.rows[0].state).toBe('QA');

    const confirmed = await request(t.server)
      .post(`/api/v1/studio/content-items/${item.id}/qa`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({
        tenantId: fixture.tenantId,
        verdict: 'pass',
        findings: { checklistAnswers: [{ itemId: checklistItemId, confirmed: true }] },
      });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.state).toBe('VIDEO_REVIEW');
  });
});
