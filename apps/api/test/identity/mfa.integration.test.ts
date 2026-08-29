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
 * P3.03 — TOTP MFA enrolment and challenge against real PostgreSQL.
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

describe('GET /api/v1/auth/session while pending MFA (P24 real-browser finding)', () => {
  it('succeeds with mfaVerified: false, rather than the blanket 401 that made apps/web\'s middleware unable to ever detect a pending-MFA session', async () => {
    current = await bootTestApp();
    const t = current;
    const secret = newTestTotpSecret();
    const user = await t.seedInternalUser({
      internalRole: 'SUPER_ADMIN',
      mfaEnrolled: true,
      mfaSecretEncrypted: encryptTestMfaSecret(secret),
    });
    const login = await loginAndGetCookies(t, user.email, user.password);
    expect(login.body.status).toBe('mfa_challenge_required');

    // Before this fix, GET /session threw `unauthenticated` (401) for any
    // session with mfaVerified: false, indistinguishable from no session at
    // all — apps/web's middleware.ts calls exactly this endpoint to decide
    // whether to route to /mfa/challenge, and a 401 made it redirect to
    // /login instead, in an infinite loop, for every real MFA-mandatory
    // login attempt through the actual web app.
    const res = await request(t.server).get('/api/v1/auth/session').set('Cookie', login.cookieHeader);
    expect(res.status).toBe(200);
    expect(res.body.mfaVerified).toBe(false);
    expect(res.body.role).toBe('SUPER_ADMIN');
  });
});

describe('POST /api/v1/auth/mfa/enroll (AC-1 — shown once, never re-displayed)', () => {
  it('returns a secret and otpauth URI for a not-yet-enrolled user', async () => {
    current = await bootTestApp();
    const t = current;
    const user = await t.seedPortalUser();
    const auth = await loginAndGetCookies(t, user.email, user.password);

    const res = await request(t.server)
      .post('/api/v1/auth/mfa/enroll')
      .set('Cookie', auth.cookieHeader)
      .set('X-CSRF-Token', auth.csrf);

    expect(res.status).toBe(201);
    expect(res.body.secret).toMatch(/^[A-Z2-7]+$/);
    expect(res.body.otpauthUri).toMatch(/^otpauth:\/\/totp\//);

    // AC-1 — not marked active until confirmed.
    const row = await t.admin.query('SELECT mfa_enrolled, mfa_secret_encrypted FROM "user" WHERE id = $1', [
      user.id,
    ]);
    expect(row.rows[0].mfa_enrolled).toBe(false);
    expect(row.rows[0].mfa_secret_encrypted).not.toBeNull();

    // The secret is stored encrypted, never as plaintext.
    expect(Buffer.from(row.rows[0].mfa_secret_encrypted).toString('utf8')).not.toContain(res.body.secret);
  });

  it('rejects a second enrolment while one is already active', async () => {
    current = await bootTestApp();
    const t = current;
    const secret = newTestTotpSecret();
    const user = await t.seedPortalUser({ mfaEnrolled: true, mfaSecretEncrypted: encryptTestMfaSecret(secret) });
    const login = await loginAndGetCookies(t, user.email, user.password);
    expect(login.body.status).toBe('mfa_challenge_required');

    // Complete the pending challenge so the session can reach the route at all.
    await request(t.server)
      .post('/api/v1/auth/mfa/challenge')
      .set('Cookie', login.cookieHeader)
      .set('X-CSRF-Token', login.csrf)
      .send({ code: currentTestTotpCode(secret) });

    const res = await request(t.server)
      .post('/api/v1/auth/mfa/enroll')
      .set('Cookie', login.cookieHeader)
      .set('X-CSRF-Token', login.csrf);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('conflict');
  });
});

describe('POST /api/v1/auth/mfa/confirm (AC-2 — confirmed by a successful challenge)', () => {
  it('activates MFA and unlocks the pending session on a valid code', async () => {
    current = await bootTestApp();
    const t = current;
    const user = await t.seedPortalUser();
    const auth = await loginAndGetCookies(t, user.email, user.password);

    const enroll = await request(t.server)
      .post('/api/v1/auth/mfa/enroll')
      .set('Cookie', auth.cookieHeader)
      .set('X-CSRF-Token', auth.csrf);
    const secret = enroll.body.secret as string;

    // Before confirmation the (fully MFA-verified) session already works,
    // since this user was never MFA-mandatory or pending.
    const confirm = await request(t.server)
      .post('/api/v1/auth/mfa/confirm')
      .set('Cookie', auth.cookieHeader)
      .set('X-CSRF-Token', auth.csrf)
      .send({ code: currentTestTotpCode(secret) });
    expect(confirm.status).toBe(204);

    const row = await t.admin.query('SELECT mfa_enrolled FROM "user" WHERE id = $1', [user.id]);
    expect(row.rows[0].mfa_enrolled).toBe(true);

    const audit = await t.admin.query(
      `SELECT action FROM audit_record WHERE subject_id = $1 AND action = 'mfa_enrolled'`,
      [user.id],
    );
    expect(audit.rows).toHaveLength(1); // P3.08 AC-1
  });

  it('rejects an invalid code and leaves MFA unconfirmed', async () => {
    current = await bootTestApp();
    const t = current;
    const user = await t.seedPortalUser();
    const auth = await loginAndGetCookies(t, user.email, user.password);
    await request(t.server)
      .post('/api/v1/auth/mfa/enroll')
      .set('Cookie', auth.cookieHeader)
      .set('X-CSRF-Token', auth.csrf);

    const res = await request(t.server)
      .post('/api/v1/auth/mfa/confirm')
      .set('Cookie', auth.cookieHeader)
      .set('X-CSRF-Token', auth.csrf)
      .send({ code: '000000' });
    expect(res.status).toBe(401);

    const row = await t.admin.query('SELECT mfa_enrolled FROM "user" WHERE id = $1', [user.id]);
    expect(row.rows[0].mfa_enrolled).toBe(false);
  });
});

describe('POST /api/v1/auth/mfa/challenge (AC-3 — replay-safe)', () => {
  it('security-architecture.md §1.1 (I-ID2) — an MFA-mandatory role cannot reach any other route until challenged', async () => {
    current = await bootTestApp();
    const t = current;
    const secret = newTestTotpSecret();
    const admin = await t.seedInternalUser({
      internalRole: 'ADMIN',
      mfaEnrolled: true,
      mfaSecretEncrypted: encryptTestMfaSecret(secret),
    });
    const login = await loginAndGetCookies(t, admin.email, admin.password);
    expect(login.status).toBe(200);
    expect(login.body.status).toBe('mfa_challenge_required');

    // Pending MFA: a real business route is denied...
    const blocked = await request(t.server).get('/api/v1/control/tenants').set('Cookie', login.cookieHeader);
    expect(blocked.status).toBe(401);

    // ...GET /session is reachable (P24 real-browser finding) — it is a
    // fifth, deliberate MFA_BOOTSTRAP_ACTIONS entry, the same exception
    // already made for `logout`: a read of the caller's own
    // already-partially-authenticated session (the metadata it discloses —
    // role/email/tenantId — is exactly what the caller already knew by
    // having typed this email and password) is what lets apps/web's
    // middleware ever observe `mfaVerified: false` and route to
    // `/mfa/challenge` at all; blocking it made that route unreachable
    // through the real web app.
    const ownSession = await request(t.server).get('/api/v1/auth/session').set('Cookie', login.cookieHeader);
    expect(ownSession.status).toBe(200);
    expect(ownSession.body.mfaVerified).toBe(false);

    // ...and the challenge route itself is reachable.
    const challenge = await request(t.server)
      .post('/api/v1/auth/mfa/challenge')
      .set('Cookie', login.cookieHeader)
      .set('X-CSRF-Token', login.csrf)
      .send({ code: currentTestTotpCode(secret) });
    expect(challenge.status).toBe(204);

    // Now the ordinary route works.
    const after = await request(t.server).get('/api/v1/auth/session').set('Cookie', login.cookieHeader);
    expect(after.status).toBe(200);
    expect(after.body.mfaVerified).toBe(true);
  });

  it('EX-P3-03a — a code already used within its window is rejected on replay', async () => {
    current = await bootTestApp();
    const t = current;
    const secret = newTestTotpSecret();
    const user = await t.seedPortalUser({ mfaEnrolled: true, mfaSecretEncrypted: encryptTestMfaSecret(secret) });
    const login = await loginAndGetCookies(t, user.email, user.password);
    const code = currentTestTotpCode(secret);

    const first = await request(t.server)
      .post('/api/v1/auth/mfa/challenge')
      .set('Cookie', login.cookieHeader)
      .set('X-CSRF-Token', login.csrf)
      .send({ code });
    expect(first.status).toBe(204);

    // Log in again to obtain a second pending session, then replay the SAME code.
    const secondLogin = await loginAndGetCookies(t, user.email, user.password);
    expect(secondLogin.body.status).toBe('mfa_challenge_required');
    const replay = await request(t.server)
      .post('/api/v1/auth/mfa/challenge')
      .set('Cookie', secondLogin.cookieHeader)
      .set('X-CSRF-Token', secondLogin.csrf)
      .send({ code });
    expect(replay.status).toBe(401);
  });

  it('rejects an invalid code', async () => {
    current = await bootTestApp();
    const t = current;
    const secret = newTestTotpSecret();
    const user = await t.seedPortalUser({ mfaEnrolled: true, mfaSecretEncrypted: encryptTestMfaSecret(secret) });
    const login = await loginAndGetCookies(t, user.email, user.password);

    const res = await request(t.server)
      .post('/api/v1/auth/mfa/challenge')
      .set('Cookie', login.cookieHeader)
      .set('X-CSRF-Token', login.csrf)
      .send({ code: '000000' });
    expect(res.status).toBe(401);
  });
});
