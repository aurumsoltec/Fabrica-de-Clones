import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';

/**
 * P13.02 — the OAuth acquisition flow, `api-contracts.md` §3.7. Class 13
 * coverage: "the `state` parameter binding rejects a mismatched callback"
 * (excluded from the generic class 6 matrix — see authorization-matrix.
 * integration.test.ts's own comment on why).
 */

let current: TestApp | null = null;
async function app(...args: Parameters<typeof bootTestApp>): Promise<TestApp> {
  current = await bootTestApp(...args);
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

async function loginAsPortalUser(t: TestApp) {
  const user = await t.seedPortalUser();
  const login = await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
  const { cookieHeader, csrf } = cookiesFrom(login);
  return { cookieHeader, csrf, tenantId: user.tenantId! };
}

/** Mirrors MockSocialOAuthTransport.exchangeCode's deterministic derivation exactly, for FF-10's fixture-byte assertion. */
function expectedMockAccessToken(platform: string, code: string): string {
  const digest = createHash('sha256').update(`${platform}:${code}`).digest('hex');
  return `mock-access-${digest.slice(16, 32)}`;
}

describe('POST /social-connections/:platform/start', () => {
  it('AC-1 — begins the flow with a state bound to the session and configured scopes', async () => {
    const t = await app({ socialOAuthScopes: { instagram: ['instagram_basic'] } });
    const { cookieHeader, csrf } = await loginAsPortalUser(t);

    const res = await request(t.server).post('/api/v1/social-connections/instagram/start').set('Cookie', cookieHeader).set('X-CSRF-Token', csrf);

    expect(res.status).toBe(200);
    expect(res.body.state).toBeTruthy();
    expect(res.body.authorizationUrl).toContain('instagram');
    expect(res.body.authorizationUrl).toContain('instagram_basic');
    expect(res.body.authorizationUrl).toContain('.invalid'); // NG4 — never a real host.
  });
});

describe('GET /social-connections/callback', () => {
  it('AC-1/AC-2/AC-3 — completes the flow and persists ciphertext only, never the plaintext token', async () => {
    const t = await app();
    const { cookieHeader, csrf, tenantId } = await loginAsPortalUser(t);

    const start = await request(t.server).post('/api/v1/social-connections/instagram/start').set('Cookie', cookieHeader).set('X-CSRF-Token', csrf);
    const { state } = start.body;
    const code = 'mock-auth-code-1';

    const callback = await request(t.server)
      .get('/api/v1/social-connections/callback')
      .query({ platform: 'instagram', state, code })
      .set('Cookie', cookieHeader);

    expect(callback.status).toBe(200);
    expect(callback.body.platform).toBe('instagram');
    expect(callback.body.status).toBe('active');
    expect(callback.body).not.toHaveProperty('accessToken');
    expect(callback.body).not.toHaveProperty('accessTokenCiphertext');

    const row = await t.admin.query<{ access_token_ciphertext: Buffer; refresh_token_ciphertext: Buffer }>(
      `SELECT access_token_ciphertext, refresh_token_ciphertext FROM social_connection WHERE tenant_id = $1`,
      [tenantId],
    );
    expect(row.rows).toHaveLength(1);
    // FF-10 (P13.11 AC-2) — the known fixture token's bytes are absent from the raw row.
    const plaintext = expectedMockAccessToken('instagram', code);
    const ciphertext = row.rows[0]!.access_token_ciphertext;
    expect(ciphertext.toString('utf8')).not.toContain(plaintext);
    expect(ciphertext.toString('base64')).not.toContain(plaintext);
  });

  it('class 13 — a state signed for a different session is rejected before any exchange', async () => {
    const t = await app();
    const alice = await loginAsPortalUser(t);
    const bob = await loginAsPortalUser(t);

    const start = await request(t.server)
      .post('/api/v1/social-connections/instagram/start')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf);
    const { state } = start.body;

    // Bob presents Alice's state on his own session.
    const callback = await request(t.server)
      .get('/api/v1/social-connections/callback')
      .query({ platform: 'instagram', state, code: 'mock-auth-code-2' })
      .set('Cookie', bob.cookieHeader);

    expect(callback.status).toBe(403);
    const rows = await t.admin.query(`SELECT 1 FROM social_connection WHERE tenant_id = $1`, [bob.tenantId]);
    expect(rows.rowCount).toBe(0);
  });

  it('class 13 — a state minted for a different platform is rejected', async () => {
    const t = await app();
    const { cookieHeader, csrf, tenantId } = await loginAsPortalUser(t);

    const start = await request(t.server).post('/api/v1/social-connections/instagram/start').set('Cookie', cookieHeader).set('X-CSRF-Token', csrf);
    const { state } = start.body;

    const callback = await request(t.server)
      .get('/api/v1/social-connections/callback')
      .query({ platform: 'tiktok', state, code: 'mock-auth-code-3' })
      .set('Cookie', cookieHeader);

    expect(callback.status).toBe(403);
    const rows = await t.admin.query(`SELECT 1 FROM social_connection WHERE tenant_id = $1`, [tenantId]);
    expect(rows.rowCount).toBe(0);
  });

  it('class 13 — a forged/garbage state is rejected', async () => {
    const t = await app();
    const { cookieHeader } = await loginAsPortalUser(t);

    const callback = await request(t.server)
      .get('/api/v1/social-connections/callback')
      .query({ platform: 'instagram', state: 'not-a-real-state', code: 'mock-auth-code-4' })
      .set('Cookie', cookieHeader);

    expect(callback.status).toBe(403);
  });

  it('reconnecting the same platform + account updates the existing row rather than duplicating it', async () => {
    const t = await app();
    const { cookieHeader, csrf, tenantId } = await loginAsPortalUser(t);
    const code = 'mock-auth-code-stable'; // same code -> same derived externalAccountRef both times.

    for (let i = 0; i < 2; i += 1) {
      const start = await request(t.server).post('/api/v1/social-connections/instagram/start').set('Cookie', cookieHeader).set('X-CSRF-Token', csrf);
      await request(t.server)
        .get('/api/v1/social-connections/callback')
        .query({ platform: 'instagram', state: start.body.state, code })
        .set('Cookie', cookieHeader);
    }

    const rows = await t.admin.query(`SELECT COUNT(*) AS n FROM social_connection WHERE tenant_id = $1`, [tenantId]);
    expect(Number(rows.rows[0].n)).toBe(1);
  });
});

describe('GET /social-connections', () => {
  it('lists connections with health, naming the failing prerequisite when unhealthy', async () => {
    const t = await app();
    const { cookieHeader, csrf } = await loginAsPortalUser(t);

    const start = await request(t.server).post('/api/v1/social-connections/instagram/start').set('Cookie', cookieHeader).set('X-CSRF-Token', csrf);
    await request(t.server)
      .get('/api/v1/social-connections/callback')
      .query({ platform: 'instagram', state: start.body.state, code: 'mock-auth-code-5' })
      .set('Cookie', cookieHeader);

    const list = await request(t.server).get('/api/v1/social-connections').set('Cookie', cookieHeader);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].platform).toBe('instagram');
    expect(list.body.data[0].status).toBe('active');
    expect(list.body.data[0].healthCheckFailedReason).toBeNull();
  });
});

describe('DELETE /social-connections/:id', () => {
  it('AC-5 — disconnects: a status write, never a row deletion', async () => {
    const t = await app();
    const { cookieHeader, csrf, tenantId } = await loginAsPortalUser(t);

    const start = await request(t.server).post('/api/v1/social-connections/instagram/start').set('Cookie', cookieHeader).set('X-CSRF-Token', csrf);
    const callback = await request(t.server)
      .get('/api/v1/social-connections/callback')
      .query({ platform: 'instagram', state: start.body.state, code: 'mock-auth-code-6' })
      .set('Cookie', cookieHeader);
    const id = callback.body.id;

    const del = await request(t.server).delete(`/api/v1/social-connections/${id}`).set('Cookie', cookieHeader).set('X-CSRF-Token', csrf);
    expect(del.status).toBe(204);

    const row = await t.admin.query(`SELECT status FROM social_connection WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
    expect(row.rows).toHaveLength(1); // still exists — never DELETEd.
    expect(row.rows[0].status).toBe('revoked');
  });

  it('returns 404 for a connection that does not exist', async () => {
    const t = await app();
    const { cookieHeader, csrf } = await loginAsPortalUser(t);

    const res = await request(t.server).delete(`/api/v1/social-connections/${randomUUID()}`).set('Cookie', cookieHeader).set('X-CSRF-Token', csrf);
    expect(res.status).toBe(404);
  });
});
