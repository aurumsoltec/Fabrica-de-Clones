import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp } from './support/test-app';

/**
 * P3.01 (Argon2id, password policy), P3.02 (session cookies), P3.04
 * (lockout, uniform timing) against real PostgreSQL.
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

describe('POST /api/v1/auth/login', () => {
  it('AC: a correct password authenticates and sets session + CSRF cookies with the mandated flags', async () => {
    const t = await app();
    const user = await t.seedPortalUser();

    const res = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: user.password });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'authenticated' });

    const cookies = res.headers['set-cookie'] as unknown as string[];
    const session = cookies.find((c) => c.startsWith('vyra_session='));
    const csrf = cookies.find((c) => c.startsWith('vyra_csrf='));
    expect(session).toBeDefined();
    expect(csrf).toBeDefined();

    // security-architecture.md §1: HttpOnly, Secure, SameSite=Lax, Path=/.
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/Secure/i);
    expect(session).toMatch(/SameSite=Lax/i);
    expect(session).toMatch(/Path=\//i);
    // The CSRF cookie is deliberately readable by same-origin JS (P3.05).
    expect(csrf).not.toMatch(/HttpOnly/i);
    expect(csrf).toMatch(/Secure/i);

    // AC-3 — the hash is never returned by the API.
    expect(JSON.stringify(res.body)).not.toContain('$argon2id$');
  });

  it('AC-2, P3.02 — the raw session token stored server-side is only its SHA-256 hash', async () => {
    const t = await app();
    const user = await t.seedPortalUser();
    const res = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: user.password });

    const cookies = res.headers['set-cookie'] as unknown as string[];
    const raw = /vyra_session=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_session=')) ?? '')?.[1];
    expect(raw).toBeTruthy();

    const row = await t.admin.query('SELECT id FROM session');
    expect(row.rows).toHaveLength(1);
    // The stored id is a 64-char hex SHA-256 digest, never the raw token.
    expect(row.rows[0].id).toMatch(/^[0-9a-f]{64}$/);
    expect(row.rows[0].id).not.toBe(decodeURIComponent(raw!));
  });

  it('rejects a wrong password with a generic 401, never echoing the credential', async () => {
    const t = await app();
    const user = await t.seedPortalUser();

    const res = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'totally-wrong-password' }); // ff19:allow synthetic wrong-password fixture, not a real credential

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('unauthenticated');
    expect(JSON.stringify(res.body)).not.toContain('totally-wrong-password');
  });

  it('security-architecture.md §1.2 — an unknown email produces the identical response as a wrong password', async () => {
    const t = await app();
    const user = await t.seedPortalUser();

    const wrongPassword = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'wrong-one-here-123' }); // ff19:allow synthetic wrong-password fixture, not a real credential
    const unknownEmail = await request(t.server)
      .post('/api/v1/auth/login')
      .send({ email: 'no-such-account@vyra.test', password: 'wrong-one-here-123' }); // ff19:allow synthetic wrong-password fixture, not a real credential

    expect(unknownEmail.status).toBe(wrongPassword.status);
    expect(unknownEmail.body.code).toBe(wrongPassword.body.code);
    expect(unknownEmail.body.title).toBe(wrongPassword.body.title);
  });

  it('rejects malformed input via the Zod contract before touching the database', async () => {
    const t = await app();
    const res = await request(t.server).post('/api/v1/auth/login').send({ email: 'not-an-email' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('validation_failed');
  });

  describe('P3.04 — brute-force lockout (threshold = 3 in this harness)', () => {
    it('EX-P3-03 — locks out at the threshold and stops evaluating further attempts normally', async () => {
      const t = await app();
      const user = await t.seedPortalUser();

      // Two failures: still evaluated, still just "wrong credentials".
      for (let i = 0; i < 2; i += 1) {
        const res = await request(t.server)
          .post('/api/v1/auth/login')
          .send({ email: user.email, password: 'wrong' });
        expect(res.status).toBe(401);
      }

      // Third failure crosses the threshold (maxAttempts=3) and locks.
      const third = await request(t.server)
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: 'wrong' });
      expect(third.status).toBe(401);

      const row = await t.admin.query('SELECT locked_until FROM "user" WHERE email = $1', [user.email]);
      expect(row.rows[0].locked_until).not.toBeNull();

      // AC-3 — even the CORRECT password is rejected while locked (proves the
      // password comparison itself stops running, not merely that the wrong
      // one keeps failing).
      const correctWhileLocked = await request(t.server)
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: user.password });
      expect(correctWhileLocked.status).toBe(401);
      expect(correctWhileLocked.body.code).toBe('unauthenticated');

      // No session was created for the locked account.
      const sessions = await t.admin.query('SELECT count(*)::int AS c FROM session');
      expect(sessions.rows[0].c).toBe(0);
    });

    it('P3.08 — the lockout transition itself is audited', async () => {
      const t = await app();
      const user = await t.seedPortalUser();
      for (let i = 0; i < 3; i += 1) {
        await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: 'wrong' });
      }
      const audit = await t.admin.query(
        `SELECT action FROM audit_record WHERE subject_id = $1 AND action = 'account_locked'`,
        [user.id],
      );
      expect(audit.rows).toHaveLength(1);
    });

    it('a successful login clears the lockout counters', async () => {
      const t = await app();
      const user = await t.seedPortalUser();
      await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: 'wrong' });
      await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: 'wrong' });

      const ok = await request(t.server)
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: user.password });
      expect(ok.status).toBe(200);

      const row = await t.admin.query('SELECT failed_attempts, locked_until FROM "user" WHERE email = $1', [
        user.email,
      ]);
      expect(row.rows[0].failed_attempts).toBe(0);
      expect(row.rows[0].locked_until).toBeNull();
    });
  });

  describe('P3.04 — rate limiting (per-IP, per-account)', () => {
    it('trips the per-account limiter after the configured threshold', async () => {
      const t = await bootTestApp({
        configOverrides: { AUTH_RATE_LIMIT_ACCOUNT_MAX_ATTEMPTS: '2', AUTH_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS: '60' },
      });
      current = t;
      const user = await t.seedPortalUser();

      await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: 'wrong-a' });
      await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: 'wrong-b' });
      const third = await request(t.server)
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: user.password }); // even a correct password

      expect(third.status).toBe(429);
      expect(third.body.code).toBe('rate_limited');
    });

    it('AC-2 — the per-account limiter does not block a different account', async () => {
      const t = await bootTestApp({
        configOverrides: { AUTH_RATE_LIMIT_ACCOUNT_MAX_ATTEMPTS: '1', AUTH_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS: '60' },
      });
      current = t;
      const userA = await t.seedPortalUser();
      const userB = await t.seedPortalUser();

      await request(t.server).post('/api/v1/auth/login').send({ email: userA.email, password: 'wrong' });
      const secondAccount = await request(t.server)
        .post('/api/v1/auth/login')
        .send({ email: userB.email, password: userB.password });

      expect(secondAccount.status).toBe(200); // not rate-limited by A's attempts
    });
  });
});
