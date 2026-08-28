import { createHash, randomUUID } from 'node:crypto';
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
 * P3.02 — opaque server-side sessions with revocation.
 *
 * EX-P3-01: "GIVEN a session revoked by an administrator, WHEN the holder
 * issues the next request, THEN it is rejected." AC-3: no cache window that
 * outlives the revocation.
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
  const session = /vyra_session=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_session=')) ?? '')?.[1];
  const csrf = /vyra_csrf=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_csrf=')) ?? '')?.[1];
  return {
    status: res.status,
    body: res.body,
    cookieHeader: cookies.map((c) => c.split(';')[0]).join('; '),
    session: session!,
    csrf: csrf!,
  };
}

/**
 * security-architecture.md §1.1 (I-ID2): SUPER_ADMIN/ADMIN cannot reach an
 * active session without MFA. Seeds the actor already enrolled and completes
 * the challenge so the returned cookies are for a fully MFA-verified session.
 */
async function seedAndLoginMfaMandatoryAdmin(t: TestApp, internalRole: 'SUPER_ADMIN' | 'ADMIN') {
  const secret = newTestTotpSecret();
  const admin = await t.seedInternalUser({
    internalRole,
    mfaEnrolled: true,
    mfaSecretEncrypted: encryptTestMfaSecret(secret),
  });
  const login = await loginAndGetCookies(t, admin.email, admin.password);
  expect(login.status).toBe(200);
  expect(login.body.status).toBe('mfa_challenge_required');

  const challenge = await request(t.server)
    .post('/api/v1/auth/mfa/challenge')
    .set('Cookie', login.cookieHeader)
    .set('X-CSRF-Token', login.csrf)
    .send({ code: currentTestTotpCode(secret) });
  expect(challenge.status).toBe(204);

  return { user: admin, cookieHeader: login.cookieHeader, csrf: login.csrf };
}

describe('EX-P3-01 — administrator revocation is rejected on the next request', () => {
  it('a session revoked via /control/users/{id}/sessions/revoke is rejected immediately after', async () => {
    current = await bootTestApp();
    const t = current;
    const portal = await t.seedPortalUser();
    const { cookieHeader: adminCookies, csrf: adminCsrf } = await seedAndLoginMfaMandatoryAdmin(t, 'SUPER_ADMIN');

    const portalAuth = await loginAndGetCookies(t, portal.email, portal.password);

    // The session works before revocation.
    const before = await request(t.server).get('/api/v1/auth/session').set('Cookie', portalAuth.cookieHeader);
    expect(before.status).toBe(200);

    // The administrator revokes every session for the portal user.
    const revoke = await request(t.server)
      .post(`/api/v1/control/users/${portal.id}/sessions/revoke`)
      .set('Cookie', adminCookies)
      .set('X-CSRF-Token', adminCsrf);
    expect(revoke.status).toBe(204);

    // AC-3 — the very next request with the same session cookie is rejected.
    const after = await request(t.server).get('/api/v1/auth/session').set('Cookie', portalAuth.cookieHeader);
    expect(after.status).toBe(401);
    expect(after.body.code).toBe('unauthenticated');
  });

  it('the revocation is audited (P3.08)', async () => {
    current = await bootTestApp();
    const t = current;
    const portal = await t.seedPortalUser();
    const { user: admin, cookieHeader: adminCookies, csrf: adminCsrf } = await seedAndLoginMfaMandatoryAdmin(
      t,
      'ADMIN',
    );

    await request(t.server)
      .post(`/api/v1/control/users/${portal.id}/sessions/revoke`)
      .set('Cookie', adminCookies)
      .set('X-CSRF-Token', adminCsrf);

    const audit = await t.admin.query(
      `SELECT actor_user_id, action, subject_id FROM audit_record WHERE action = 'session_revoked' AND subject_id = $1`,
      [portal.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].actor_user_id).toBe(admin.id);
  });

  it('an unrevoked session for a different user is unaffected', async () => {
    current = await bootTestApp();
    const t = current;
    const targetUser = await t.seedPortalUser();
    const bystander = await t.seedPortalUser();
    const { cookieHeader: adminCookies, csrf: adminCsrf } = await seedAndLoginMfaMandatoryAdmin(t, 'SUPER_ADMIN');

    const bystanderAuth = await loginAndGetCookies(t, bystander.email, bystander.password);

    await request(t.server)
      .post(`/api/v1/control/users/${targetUser.id}/sessions/revoke`)
      .set('Cookie', adminCookies)
      .set('X-CSRF-Token', adminCsrf);

    const stillWorks = await request(t.server)
      .get('/api/v1/auth/session')
      .set('Cookie', bystanderAuth.cookieHeader);
    expect(stillWorks.status).toBe(200);
  });
});

describe('expired session rejected (P3.02 AC-2/AC-3)', () => {
  it('a session past its absolute expiry is rejected', async () => {
    current = await bootTestApp();
    const t = current;
    const portal = await t.seedPortalUser();
    const auth = await loginAndGetCookies(t, portal.email, portal.password);

    // Force the stored expiry into the past directly (simulates elapsed time
    // without an artificially slow test).
    const hash = createHash('sha256').update(auth.session, 'utf8').digest('hex');
    await t.admin.query(`UPDATE session SET expires_at = now() - interval '1 minute' WHERE id = $1`, [hash]);

    const res = await request(t.server).get('/api/v1/auth/session').set('Cookie', auth.cookieHeader);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('unauthenticated');
  });
});

describe('invalid session token rejected', () => {
  it('a well-formed but unknown session cookie is rejected', async () => {
    current = await bootTestApp();
    const t = current;
    const res = await request(t.server)
      .get('/api/v1/auth/session')
      .set('Cookie', `vyra_session=${randomUUID()}`);
    expect(res.status).toBe(401);
  });

  it('a missing session cookie on an authenticated route is rejected', async () => {
    current = await bootTestApp();
    const t = current;
    const res = await request(t.server).get('/api/v1/auth/session');
    expect(res.status).toBe(401);
  });
});

describe('P3.02 self-service — a caller can list and revoke only their own sessions', () => {
  it('DELETE /auth/sessions/{id} revokes the caller\'s own session', async () => {
    current = await bootTestApp();
    const t = current;
    const portal = await t.seedPortalUser();
    const auth = await loginAndGetCookies(t, portal.email, portal.password);

    const list = await request(t.server).get('/api/v1/auth/sessions').set('Cookie', auth.cookieHeader);
    expect(list.status).toBe(200);
    const ownSessionId = list.body.data[0].id;

    const revoke = await request(t.server)
      .delete(`/api/v1/auth/sessions/${ownSessionId}`)
      .set('Cookie', auth.cookieHeader)
      .set('X-CSRF-Token', auth.csrf);
    expect(revoke.status).toBe(204);

    const after = await request(t.server).get('/api/v1/auth/session').set('Cookie', auth.cookieHeader);
    expect(after.status).toBe(401);
  });

  it('api-contracts.md §2 — revoking someone else\'s session id renders 404, not 403', async () => {
    current = await bootTestApp();
    const t = current;
    const victim = await t.seedPortalUser();
    const attacker = await t.seedPortalUser();

    const victimAuth = await loginAndGetCookies(t, victim.email, victim.password);
    const attackerAuth = await loginAndGetCookies(t, attacker.email, attacker.password);

    const victimSessionHash = createHash('sha256').update(victimAuth.session, 'utf8').digest('hex');

    const res = await request(t.server)
      .delete(`/api/v1/auth/sessions/${victimSessionHash}`)
      .set('Cookie', attackerAuth.cookieHeader)
      .set('X-CSRF-Token', attackerAuth.csrf);

    expect(res.status).toBe(404); // never 403 — existence disclosure

    // The victim's session is still valid — the cross-user attempt did nothing.
    const stillWorks = await request(t.server).get('/api/v1/auth/session').set('Cookie', victimAuth.cookieHeader);
    expect(stillWorks.status).toBe(200);
  });
});
