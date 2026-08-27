import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  bootTestApp,
  currentTestTotpCode,
  encryptTestMfaSecret,
  newTestTotpSecret,
  stopHarness,
  type TestApp,
} from './support/test-app';

/**
 * P3.06 (RBAC), P3.08 (audit) — `POST /control/users/{id}/roles`
 * (`api-contracts.md` §5: SUPER_ADMIN, audited, MFA required).
 */

let current: TestApp | null = null;
afterEach(async () => {
  await current?.close();
  current = null;
});
afterAll(() => stopHarness());

async function loginAndGetCookies(t: TestApp, email: string, password: string) {
  const res = await request(t.server).post('/api/v1/auth/login').send({ email, password });
  const cookies = res.headers['set-cookie'] as unknown as string[];
  const csrf = /vyra_csrf=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_csrf=')) ?? '')?.[1];
  return {
    status: res.status,
    body: res.body,
    cookieHeader: cookies.map((c) => c.split(';')[0]).join('; '),
    csrf: csrf!,
  };
}

async function seedAndLoginMfaMandatoryAdmin(t: TestApp, internalRole: 'SUPER_ADMIN' | 'ADMIN') {
  const secret = newTestTotpSecret();
  const admin = await t.seedInternalUser({
    internalRole,
    mfaEnrolled: true,
    mfaSecretEncrypted: encryptTestMfaSecret(secret),
  });
  const login = await loginAndGetCookies(t, admin.email, admin.password);
  await request(t.server)
    .post('/api/v1/auth/mfa/challenge')
    .set('Cookie', login.cookieHeader)
    .set('X-CSRF-Token', login.csrf)
    .send({ code: currentTestTotpCode(secret) });
  return { user: admin, cookieHeader: login.cookieHeader, csrf: login.csrf };
}

describe('POST /api/v1/control/users/{id}/roles', () => {
  it('SUPER_ADMIN changes an internal user\'s role, and it is audited', async () => {
    current = await bootTestApp();
    const t = current;
    const target = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const { user: actor, cookieHeader, csrf } = await seedAndLoginMfaMandatoryAdmin(t, 'SUPER_ADMIN');

    const res = await request(t.server)
      .post(`/api/v1/control/users/${target.id}/roles`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ internalRole: 'QA_REVIEWER' });
    expect(res.status).toBe(204);

    const row = await t.admin.query('SELECT internal_role FROM "user" WHERE id = $1', [target.id]);
    expect(row.rows[0].internal_role).toBe('QA_REVIEWER');

    const audit = await t.admin.query(
      `SELECT actor_user_id, metadata FROM audit_record WHERE action = 'role_changed' AND subject_id = $1`,
      [target.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].actor_user_id).toBe(actor.id);
    expect(audit.rows[0].metadata).toEqual({ before: 'OPERATIONS_MANAGER', after: 'QA_REVIEWER' });
  });

  it('EX-P3-04 — a QA_REVIEWER token calling a Control-only route is denied, not filtered', async () => {
    current = await bootTestApp();
    const t = current;
    const target = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const secret = newTestTotpSecret();
    const reviewer = await t.seedInternalUser({
      internalRole: 'QA_REVIEWER',
      mfaEnrolled: true,
      mfaSecretEncrypted: encryptTestMfaSecret(secret),
    });
    const login = await loginAndGetCookies(t, reviewer.email, reviewer.password);
    await request(t.server)
      .post('/api/v1/auth/mfa/challenge')
      .set('Cookie', login.cookieHeader)
      .set('X-CSRF-Token', login.csrf)
      .send({ code: currentTestTotpCode(secret) });

    const res = await request(t.server)
      .post(`/api/v1/control/users/${target.id}/roles`)
      .set('Cookie', login.cookieHeader)
      .set('X-CSRF-Token', login.csrf)
      .send({ internalRole: 'QA_REVIEWER' });

    // A real deny — not a 200 with an empty/filtered body.
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('forbidden');

    const unchanged = await t.admin.query('SELECT internal_role FROM "user" WHERE id = $1', [target.id]);
    expect(unchanged.rows[0].internal_role).toBe('OPERATIONS_MANAGER');
  });

  it('a portal_user session is denied on the Control-only route', async () => {
    current = await bootTestApp();
    const t = current;
    const target = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const portal = await t.seedPortalUser();
    const login = await loginAndGetCookies(t, portal.email, portal.password);

    const res = await request(t.server)
      .post(`/api/v1/control/users/${target.id}/roles`)
      .set('Cookie', login.cookieHeader)
      .set('X-CSRF-Token', login.csrf)
      .send({ internalRole: 'QA_REVIEWER' });
    expect(res.status).toBe(403);
  });

  it('rejects an internal role outside the canonical six via the Zod contract', async () => {
    current = await bootTestApp();
    const t = current;
    const target = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const { cookieHeader, csrf } = await seedAndLoginMfaMandatoryAdmin(t, 'SUPER_ADMIN');

    const res = await request(t.server)
      .post(`/api/v1/control/users/${target.id}/roles`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ internalRole: 'OWNER' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('validation_failed');
  });

  it('a failed role change leaves no audit record (P3.08 AC-3 — same-transaction guarantee)', async () => {
    current = await bootTestApp();
    const t = current;
    const { cookieHeader, csrf } = await seedAndLoginMfaMandatoryAdmin(t, 'SUPER_ADMIN');

    // Target does not exist — the use case throws NotFoundDomainError before
    // any write, so the transaction never reaches the audit insert either.
    const bogusId = '00000000-0000-0000-0000-000000000099';
    const res = await request(t.server)
      .post(`/api/v1/control/users/${bogusId}/roles`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ internalRole: 'QA_REVIEWER' });
    expect(res.status).toBe(404);

    const audit = await t.admin.query(
      `SELECT 1 FROM audit_record WHERE action = 'role_changed' AND subject_id = $1`,
      [bogusId],
    );
    expect(audit.rows).toHaveLength(0);
  });
});
