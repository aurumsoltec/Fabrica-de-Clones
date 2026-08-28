import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp } from './support/test-app';

/**
 * P3.05 — CSRF protection (`security-architecture.md` §1.3) against a real
 * booted app, exercising the actual `X-CSRF-Token` synchroniser mechanism.
 */

let current: TestApp | null = null;
afterEach(async () => {
  await current?.close();
  current = null;
});
afterAll(() => stopHarness());

async function loginAndGetCookies(t: TestApp) {
  const user = await t.seedPortalUser();
  const res = await request(t.server)
    .post('/api/v1/auth/login')
    .send({ email: user.email, password: user.password });
  const cookies = res.headers['set-cookie'] as unknown as string[];
  const csrf = /vyra_csrf=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_csrf=')) ?? '')?.[1];
  return { cookieHeader: cookies.map((c) => c.split(';')[0]).join('; '), csrf: csrf! };
}

describe('P3.05 AC-1/AC-3 — unsafe methods require a valid CSRF token', () => {
  it('EX-P3-05a — a state-changing request with a valid session cookie but no CSRF token is denied', async () => {
    current = await bootTestApp();
    const { cookieHeader } = await loginAndGetCookies(current);

    const res = await request(current.server).post('/api/v1/auth/logout').set('Cookie', cookieHeader);
    // No X-CSRF-Token header at all.
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('forbidden');
  });

  it('a mismatched CSRF token (wrong value) is denied', async () => {
    current = await bootTestApp();
    const { cookieHeader } = await loginAndGetCookies(current);

    const res = await request(current.server)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', 'not-the-real-token-0000000000000000000000000000000000000000000');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('forbidden');
  });

  it('a token minted for a different session is denied (cross-session mismatch)', async () => {
    current = await bootTestApp();
    const t = current;
    const a = await loginAndGetCookies(t);
    const b = await loginAndGetCookies(t);

    const res = await request(t.server)
      .post('/api/v1/auth/logout')
      .set('Cookie', a.cookieHeader)
      .set('X-CSRF-Token', b.csrf); // token belongs to session b, cookie is session a
    expect(res.status).toBe(403);
  });

  it('the matching token for the session is accepted', async () => {
    current = await bootTestApp();
    const { cookieHeader, csrf } = await loginAndGetCookies(current);

    const res = await request(current.server)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf);
    expect(res.status).toBe(204);
  });
});

describe('P3.05 AC-2 — safe methods are explicitly exempt', () => {
  it('GET requires no CSRF token even on an authenticated route', async () => {
    current = await bootTestApp();
    const { cookieHeader } = await loginAndGetCookies(current);

    const res = await request(current.server).get('/api/v1/auth/session').set('Cookie', cookieHeader);
    expect(res.status).toBe(200);
  });

  it('a public route (login) requires no CSRF token', async () => {
    current = await bootTestApp();
    const user = await current.seedPortalUser();
    const res = await request(current.server)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: user.password });
    expect(res.status).toBe(200); // no X-CSRF-Token sent, still succeeds
  });
});

describe('CSRF does not weaken session/cookie security to make itself testable', () => {
  it('the session cookie stays HttpOnly and the CSRF cookie stays readable, unconditionally', async () => {
    current = await bootTestApp();
    const user = await current.seedPortalUser();
    const res = await request(current.server)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: user.password });
    const cookies = res.headers['set-cookie'] as unknown as string[];
    expect(cookies.find((c) => c.startsWith('vyra_session='))).toMatch(/HttpOnly/i);
    expect(cookies.find((c) => c.startsWith('vyra_csrf='))).not.toMatch(/HttpOnly/i);
  });
});
