import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INTERNAL_ROLES, type InternalRole } from '@vyra/contracts';
// @ts-expect-error — plain JS analyzer (scripts/fitness/lib), no .d.ts; the
// class 6 suite deliberately reuses P3.07's own manifest, not a re-declared copy.
import { analyzeApiRoutes } from '../../../../scripts/fitness/lib/route-manifest.mjs';
import {
  bootTestApp,
  currentTestTotpCode,
  encryptTestMfaSecret,
  newTestTotpSecret,
  stopHarness,
  type TestApp,
} from './support/test-app';

/**
 * P3.09 — the class 6 authorization matrix: every route (from the P3.07
 * manifest) × every role, with an explicit expected allow/deny (AC-1, AC-2).
 * A route the manifest finds with no entry in EXPECTATIONS fails the suite
 * outright — an unspecified cell is a failure, not a skip.
 *
 * "Allow" is a guard-level signal, not full business success: a request that
 * reaches the handler (any status other than 401/403) proves the guard let
 * it through, which is what P3.06's server-side authorization decides.
 *
 * Every cell that would otherwise mutate shared state (logout revokes the
 * session used; self-delete revokes it too; MFA enrol/confirm/challenge
 * change `mfa_enrolled` and consume a replay-tracked TOTP step *per user*,
 * not per session) uses a brand-new, single-use seeded user — never the
 * long-lived shared `actors` map other cells (GET session, GET sessions,
 * the two /control/* routes) safely reuse.
 */

type RoleToken = 'unauthenticated' | InternalRole | 'portal_user';
const ROLE_TOKENS: readonly RoleToken[] = ['unauthenticated', ...INTERNAL_ROLES, 'portal_user'];
const MFA_MANDATORY: readonly InternalRole[] = ['SUPER_ADMIN', 'ADMIN'];

interface Actor {
  cookieHeader: string;
  csrf: string;
  userId: string;
}

let t: TestApp;
let targetUserId: string; // an internal user, target of the two /control/users/{id}/* routes
const actors = new Map<RoleToken, Actor>();

function cookiesFrom(res: request.Response): { cookieHeader: string; csrf: string } {
  const cookies = res.headers['set-cookie'] as unknown as string[];
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  const csrfMatch = /vyra_csrf=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_csrf=')) ?? '');
  if (!csrfMatch) throw new Error('cookiesFrom: no vyra_csrf cookie in response');
  return { cookieHeader, csrf: csrfMatch[1]! };
}

/** A brand-new, fully authenticated (MFA-verified where mandatory) session for `role`. Never shared. */
async function freshDisposableSession(
  role: Exclude<RoleToken, 'unauthenticated'>,
): Promise<{ cookieHeader: string; csrf: string; userId: string; totpSecret?: string }> {
  if (role === 'portal_user') {
    const user = await t.seedPortalUser();
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
    return { ...cookiesFrom(login), userId: user.id };
  }
  if (MFA_MANDATORY.includes(role as InternalRole)) {
    const secret = newTestTotpSecret();
    const user = await t.seedInternalUser({
      internalRole: role as InternalRole,
      mfaEnrolled: true,
      mfaSecretEncrypted: encryptTestMfaSecret(secret),
    });
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
    const { cookieHeader, csrf } = cookiesFrom(login);
    await request(t.server)
      .post('/api/v1/auth/mfa/challenge')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ code: currentTestTotpCode(secret) });
    return { cookieHeader, csrf, userId: user.id, totpSecret: secret };
  }
  const user = await t.seedInternalUser({ internalRole: role as InternalRole });
  const login = await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
  return { ...cookiesFrom(login), userId: user.id };
}

/**
 * A brand-new MFA-enrolled user's session, pending challenge (never
 * consumed) — for the `mfa/challenge` cell specifically, which must present
 * its own code itself. `freshDisposableSession` already completes one
 * challenge internally (so its result is usable everywhere else without a
 * second step), which would make a second `currentTotpCode` call for the
 * same secret, moments later, a replay of the same 30s-window code.
 */
async function freshPendingMfaSession(
  role: InternalRole,
): Promise<{ cookieHeader: string; csrf: string; totpSecret: string }> {
  const secret = newTestTotpSecret();
  const user = await t.seedInternalUser({
    internalRole: role,
    mfaEnrolled: true,
    mfaSecretEncrypted: encryptTestMfaSecret(secret),
  });
  const login = await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
  return { ...cookiesFrom(login), totpSecret: secret };
}

/**
 * A fresh tenant + identity_owner + active consent, seeded directly (bypassing
 * governance's own HTTP surface, exactly as `test-app.ts` seeds `tenant`/
 * `user` directly). Used only so the digital-twin/voice-clone provisioning
 * routes' guard-allow cells reach a real business outcome instead of a
 * `consent_revoked` 403 that would be indistinguishable from a guard deny.
 */
async function seedActiveConsent(): Promise<{ tenantId: string; consentId: string }> {
  const tenantId = randomUUID();
  await t.admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1, $2, $3)`, [
    tenantId,
    `Matrix ${tenantId.slice(0, 8)}`,
    `matrix-${tenantId.slice(0, 8)}`,
  ]);
  const ownerId = randomUUID();
  await t.admin.query('BEGIN');
  await t.admin.query(`SET LOCAL ROLE vyra_app`);
  await t.admin.query(`SELECT set_config('vyra.tenant_id', $1, true)`, [tenantId]);
  await t.admin.query(`INSERT INTO identity_owner (id, tenant_id, full_name) VALUES ($1, $2, 'Matrix Owner')`, [
    ownerId,
    tenantId,
  ]);
  const consentId = randomUUID();
  await t.admin.query(
    `INSERT INTO consent (id, tenant_id, identity_owner_id, scope, prohibited_uses, consent_version, evidence_ref, valid_from, granted_by)
     VALUES ($1, $2, $3, '{"allowedUses":["marketing_video"]}', '[]', 1, 'matrix-evidence', now(), $4)`,
    [consentId, tenantId, ownerId, targetUserId],
  );
  await t.admin.query('COMMIT');
  return { tenantId, consentId };
}

/** A fresh, otherwise-empty tenant — for the commercial matrix cells, which need a real `tenant_id` FK but no other tenant state. */
async function seedTenant(): Promise<string> {
  const tenantId = randomUUID();
  await t.admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1, $2, $3)`, [
    tenantId,
    `Matrix ${tenantId.slice(0, 8)}`,
    `matrix-${tenantId.slice(0, 8)}`,
  ]);
  return tenantId;
}

/** `essential`, seeded by migration 0015 (fixed id, never re-created by a test). */
const ESSENTIAL_PLAN_ID = '00000000-0000-0000-0000-000000000e01';

async function fetchOwnSessionId(cookieHeader: string): Promise<string> {
  const list = await request(t.server).get('/api/v1/auth/sessions').set('Cookie', cookieHeader);
  const current = list.body.data.find((s: { current: boolean }) => s.current);
  return current.id;
}

beforeAll(async () => {
  t = await bootTestApp();

  const target = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
  targetUserId = target.id;

  for (const role of INTERNAL_ROLES) {
    const session = await freshDisposableSession(role);
    actors.set(role, session);
  }
  actors.set('portal_user', await freshDisposableSession('portal_user'));
}, 60_000);

afterAll(async () => {
  await t?.close();
  stopHarness();
});

/** One HTTP call for `role` against `routeKey`, returning the response. */
async function callAs(role: RoleToken, routeKey: string) {
  const actor = role === 'unauthenticated' ? null : actors.get(role)!;
  const cookie = actor ? { Cookie: actor.cookieHeader } : {};
  const csrf = actor ? { 'X-CSRF-Token': actor.csrf } : {};

  switch (routeKey) {
    case 'GET /api/v1/health':
      return request(t.server).get('/api/v1/health');

    case 'POST /api/v1/auth/logout': {
      if (role === 'unauthenticated') return request(t.server).post('/api/v1/auth/logout');
      const fresh = await freshDisposableSession(role);
      return request(t.server)
        .post('/api/v1/auth/logout')
        .set('Cookie', fresh.cookieHeader)
        .set('X-CSRF-Token', fresh.csrf);
    }

    case 'GET /api/v1/auth/session':
      return request(t.server).get('/api/v1/auth/session').set(cookie);

    case 'GET /api/v1/auth/sessions':
      return request(t.server).get('/api/v1/auth/sessions').set(cookie);

    case 'DELETE /api/v1/auth/sessions/:id': {
      if (role === 'unauthenticated') return request(t.server).delete('/api/v1/auth/sessions/no-session');
      const fresh = await freshDisposableSession(role);
      const id = await fetchOwnSessionId(fresh.cookieHeader);
      return request(t.server)
        .delete(`/api/v1/auth/sessions/${id}`)
        .set('Cookie', fresh.cookieHeader)
        .set('X-CSRF-Token', fresh.csrf);
    }

    case 'POST /api/v1/auth/mfa/enroll': {
      if (role === 'unauthenticated') return request(t.server).post('/api/v1/auth/mfa/enroll');
      const fresh = await freshDisposableSession(role);
      return request(t.server)
        .post('/api/v1/auth/mfa/enroll')
        .set('Cookie', fresh.cookieHeader)
        .set('X-CSRF-Token', fresh.csrf);
    }

    case 'POST /api/v1/auth/mfa/confirm': {
      // A never-enrolled (or already-enrolled, for the MFA-mandatory two)
      // disposable user always 409s before the code is even checked — a
      // guard-allow signal distinct from 401/403, regardless of code content.
      if (role === 'unauthenticated') {
        return request(t.server).post('/api/v1/auth/mfa/confirm').send({ code: '000000' });
      }
      const fresh = await freshDisposableSession(role);
      return request(t.server)
        .post('/api/v1/auth/mfa/confirm')
        .set('Cookie', fresh.cookieHeader)
        .set('X-CSRF-Token', fresh.csrf)
        .send({ code: '000000' });
    }

    case 'POST /api/v1/auth/mfa/challenge': {
      if (role === 'unauthenticated') {
        return request(t.server).post('/api/v1/auth/mfa/challenge').send({ code: '000000' });
      }
      if (MFA_MANDATORY.includes(role as InternalRole)) {
        // Genuinely pending (never challenged) — its current code is unused.
        const pending = await freshPendingMfaSession(role as InternalRole);
        return request(t.server)
          .post('/api/v1/auth/mfa/challenge')
          .set('Cookie', pending.cookieHeader)
          .set('X-CSRF-Token', pending.csrf)
          .send({ code: currentTestTotpCode(pending.totpSecret) });
      }
      // Not MFA-enrolled at all — MfaNotEnrolledError (409) regardless of code.
      const fresh = await freshDisposableSession(role);
      return request(t.server)
        .post('/api/v1/auth/mfa/challenge')
        .set('Cookie', fresh.cookieHeader)
        .set('X-CSRF-Token', fresh.csrf)
        .send({ code: '000000' });
    }

    case 'POST /api/v1/control/users/:id/roles':
      return request(t.server)
        .post(`/api/v1/control/users/${targetUserId}/roles`)
        .set(cookie)
        .set(csrf)
        .send({ internalRole: 'OPERATIONS_MANAGER' });

    case 'POST /api/v1/control/users/:id/sessions/revoke':
      return request(t.server).post(`/api/v1/control/users/${targetUserId}/sessions/revoke`).set(cookie).set(csrf);

    // ── P5 — governance, digital-twin, voice-identity ──────────────────────
    case 'POST /api/v1/studio/identity-owners':
      return request(t.server)
        .post('/api/v1/studio/identity-owners')
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID(), fullName: 'Matrix Test Owner' });

    case 'POST /api/v1/studio/consents':
      return request(t.server)
        .post('/api/v1/studio/consents')
        .set(cookie)
        .set(csrf)
        .send({
          tenantId: randomUUID(),
          identityOwnerId: randomUUID(),
          scope: { allowedUses: ['marketing_video'] },
          evidenceRef: 'matrix-test-evidence',
        });

    case 'POST /api/v1/studio/digital-twins/:id/provision': {
      const { tenantId, consentId } = await seedActiveConsent();
      return request(t.server)
        .post(`/api/v1/studio/digital-twins/${randomUUID()}/provision`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId, consentId, displayName: 'Matrix Test Twin' });
    }

    case 'POST /api/v1/studio/voice-clones/:id/verify-start': {
      const { tenantId, consentId } = await seedActiveConsent();
      return request(t.server)
        .post(`/api/v1/studio/voice-clones/${randomUUID()}/verify-start`)
        .set(cookie)
        .set(csrf)
        .send({
          tenantId,
          consentId,
          kind: 'INSTANT',
          displayName: 'Matrix Test Voice',
          sampleAssetRefs: ['sample-1'],
        });
    }

    case 'POST /api/v1/control/consents/:id/revoke':
      return request(t.server)
        .post(`/api/v1/control/consents/${randomUUID()}/revoke`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID(), reason: 'matrix test' });

    // No shared actor holds an `identity_owner_grant` (P5.02 AC-3, EX-P5-02a),
    // so every role — including portal_user — is correctly denied here;
    // apps/api/test/governance covers the positive (real owner) case.
    case 'POST /api/v1/consents/:id/revoke':
      if (role === 'unauthenticated') {
        return request(t.server).post(`/api/v1/consents/${randomUUID()}/revoke`).send({ reason: 'matrix test' });
      }
      return request(t.server)
        .post(`/api/v1/consents/${randomUUID()}/revoke`)
        .set(cookie)
        .set(csrf)
        .send({ reason: 'matrix test' });

    // ADR-0036 — same identity_owner_grant reasoning as the revoke case above.
    case 'GET /api/v1/consents/:id':
      return request(t.server).get(`/api/v1/consents/${randomUUID()}`).set(cookie);

    case 'GET /api/v1/digital-twin/status':
      return request(t.server).get('/api/v1/digital-twin/status').set(cookie);

    // P16.06, OQ-P16-02 — in-app notification read path.
    case 'GET /api/v1/notifications':
      return request(t.server).get('/api/v1/notifications').set(cookie);

    // ── P8 — content requests/items, workflow transitions ──────────────────
    case 'GET /api/v1/content-requests':
      return request(t.server).get('/api/v1/content-requests').set(cookie);

    case 'GET /api/v1/content-requests/:id':
      return request(t.server).get(`/api/v1/content-requests/${randomUUID()}`).set(cookie);

    case 'GET /api/v1/content-items':
      return request(t.server).get('/api/v1/content-items').set(cookie);

    case 'GET /api/v1/content-items/:id':
      return request(t.server).get(`/api/v1/content-items/${randomUUID()}`).set(cookie);

    case 'GET /api/v1/content-items/:id/script':
      return request(t.server).get(`/api/v1/content-items/${randomUUID()}/script`).set(cookie);

    case 'GET /api/v1/studio/content-items/:id/script':
      return request(t.server)
        .get(`/api/v1/studio/content-items/${randomUUID()}/script`)
        .query({ tenantId: randomUUID() })
        .set(cookie);

    case 'POST /api/v1/content-requests':
      return request(t.server)
        .post('/api/v1/content-requests')
        .set(cookie)
        .set(csrf)
        .send({ objective: 'Matrix test objective', channel: 'instagram' });

    case 'POST /api/v1/content-items/:id/script/approve':
      return request(t.server).post(`/api/v1/content-items/${randomUUID()}/script/approve`).set(cookie).set(csrf);

    case 'POST /api/v1/content-items/:id/script/reject':
      return request(t.server)
        .post(`/api/v1/content-items/${randomUUID()}/script/reject`)
        .set(cookie)
        .set(csrf)
        .send({ reason: 'matrix test' });

    case 'POST /api/v1/content-items/:id/video/approve':
      return request(t.server).post(`/api/v1/content-items/${randomUUID()}/video/approve`).set(cookie).set(csrf);

    case 'POST /api/v1/content-items/:id/video/reject':
      return request(t.server)
        .post(`/api/v1/content-items/${randomUUID()}/video/reject`)
        .set(cookie)
        .set(csrf)
        .send({ reason: 'matrix test' });

    case 'GET /api/v1/content-items/:id/media/signed-url':
      return request(t.server).get(`/api/v1/content-items/${randomUUID()}/media/signed-url`).set(cookie);

    case 'GET /api/v1/media-assets/:id':
      return request(t.server).get(`/api/v1/media-assets/${randomUUID()}`).set(cookie);

    case 'POST /api/v1/media-assets/:id/download-url':
      return request(t.server).post(`/api/v1/media-assets/${randomUUID()}/download-url`).set(cookie).set(csrf);

    case 'POST /api/v1/studio/content-items/:id/ingestion/retry':
      return request(t.server)
        .post(`/api/v1/studio/content-items/${randomUUID()}/ingestion/retry`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID() });

    case 'POST /api/v1/studio/content-items/:id/requeue':
      return request(t.server)
        .post(`/api/v1/studio/content-items/${randomUUID()}/requeue`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID() });

    case 'POST /api/v1/studio/content-items/:id/qa':
      return request(t.server)
        .post(`/api/v1/studio/content-items/${randomUUID()}/qa`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID(), verdict: 'pass' });

    case 'POST /api/v1/content-items/:id/cancel':
      return request(t.server).post(`/api/v1/content-items/${randomUUID()}/cancel`).set(cookie).set(csrf);

    // ── P13 — calendar, scheduling, social connections ──────────────────────
    case 'GET /api/v1/calendar':
      return request(t.server)
        .get('/api/v1/calendar')
        .query({ from: '2026-01-01T00:00:00Z', to: '2026-12-31T00:00:00Z' })
        .set(cookie);

    case 'GET /api/v1/studio/calendar':
      return request(t.server)
        .get('/api/v1/studio/calendar')
        .query({ tenantId: randomUUID(), from: '2026-01-01T00:00:00Z', to: '2026-12-31T00:00:00Z' })
        .set(cookie);

    case 'POST /api/v1/content-items/:id/schedule':
      return request(t.server)
        .post(`/api/v1/content-items/${randomUUID()}/schedule`)
        .set(cookie)
        .set(csrf)
        .send({ channelId: randomUUID(), scheduledFor: new Date(Date.now() + 60_000).toISOString() });

    case 'DELETE /api/v1/scheduled-publications/:id':
      return request(t.server).delete(`/api/v1/scheduled-publications/${randomUUID()}`).set(cookie).set(csrf);

    case 'GET /api/v1/social-connections':
      return request(t.server).get('/api/v1/social-connections').set(cookie);

    case 'POST /api/v1/social-connections/:platform/start':
      return request(t.server).post('/api/v1/social-connections/instagram/start').set(cookie).set(csrf);

    case 'DELETE /api/v1/social-connections/:id':
      return request(t.server).delete(`/api/v1/social-connections/${randomUUID()}`).set(cookie).set(csrf);

    // ── P14 — performance read path ──────────────────────────────────────────
    case 'GET /api/v1/performance':
      return request(t.server).get('/api/v1/performance').set(cookie);

    case 'GET /api/v1/studio/performance':
      return request(t.server).get('/api/v1/studio/performance').query({ tenantId: randomUUID() }).set(cookie);

    // ── P15 gap closure — commercial (plans, subscription, usage, provider cost) ──
    case 'GET /api/v1/usage/current-cycle':
      return request(t.server).get('/api/v1/usage/current-cycle').set(cookie);

    case 'GET /api/v1/subscription':
      return request(t.server).get('/api/v1/subscription').set(cookie);

    case 'GET /api/v1/control/plans':
      return request(t.server).get('/api/v1/control/plans').set(cookie);

    case 'POST /api/v1/control/subscriptions': {
      const tenantId = role === 'unauthenticated' ? randomUUID() : await seedTenant();
      return request(t.server)
        .post('/api/v1/control/subscriptions')
        .set(cookie)
        .set(csrf)
        .send({ tenantId, planId: ESSENTIAL_PLAN_ID });
    }

    case 'PATCH /api/v1/control/subscriptions/:id/payment':
      // Guard-allow signal only (AC-2's own comment): a non-existent
      // subscription under a random tenant renders 404, still distinct from
      // a guard 401/403.
      return request(t.server)
        .patch(`/api/v1/control/subscriptions/${randomUUID()}/payment`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID(), paymentStatus: 'paid' });

    case 'GET /api/v1/control/usage':
      return request(t.server).get('/api/v1/control/usage').query({ tenantId: randomUUID() }).set(cookie);

    case 'POST /api/v1/control/usage/adjustments':
      return request(t.server)
        .post('/api/v1/control/usage/adjustments')
        .set(cookie)
        .set(csrf)
        .send({
          tenantId: randomUUID(),
          cycleId: randomUUID(),
          seconds: 60,
          direction: 'credit',
          reasonCode: 'matrix test',
        });

    case 'PATCH /api/v1/control/billing-cycles/:id/revenue':
      // Guard-allow signal only, same convention as the payment PATCH above:
      // a non-existent cycle under a random tenant renders 404.
      return request(t.server)
        .patch(`/api/v1/control/billing-cycles/${randomUUID()}/revenue`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID(), amountMicros: '1000000', currency: 'USD' });

    case 'GET /api/v1/control/provider-costs':
      return request(t.server).get('/api/v1/control/provider-costs').set(cookie);

    case 'GET /api/v1/control/provider-health':
      return request(t.server).get('/api/v1/control/provider-health').set(cookie);

    case 'GET /api/v1/control/provider-balance':
      return request(t.server).get('/api/v1/control/provider-balance').set(cookie);

    // ── P15 gap closure — knowledge (api-contracts.md §3.6, §4) ─────────────
    case 'POST /api/v1/knowledge-sources/upload-url':
      return request(t.server)
        .post('/api/v1/knowledge-sources/upload-url')
        .set(cookie)
        .set(csrf)
        .send({ contentType: 'application/pdf', maxByteLength: 1_000_000 });

    case 'POST /api/v1/knowledge-sources':
      return request(t.server)
        .post('/api/v1/knowledge-sources')
        .set(cookie)
        .set(csrf)
        .send({
          kind: 'document',
          origin: 'link',
          declaredContentType: 'application/pdf',
          declaredByteSize: 1024,
          sourceRef: 'https://example.invalid/matrix-test.pdf',
        });

    case 'GET /api/v1/knowledge-sources':
      return request(t.server).get('/api/v1/knowledge-sources').set(cookie);

    case 'DELETE /api/v1/knowledge-sources/:id':
      return request(t.server).delete(`/api/v1/knowledge-sources/${randomUUID()}`).set(cookie).set(csrf);

    case 'GET /api/v1/studio/knowledge-sources':
      return request(t.server).get('/api/v1/studio/knowledge-sources').query({ tenantId: randomUUID() }).set(cookie);

    // ── P15 gap closure — Control tenants/audit (api-contracts.md §5) ───────
    case 'GET /api/v1/control/tenants':
      return request(t.server).get('/api/v1/control/tenants').set(cookie);

    case 'GET /api/v1/control/users':
      return request(t.server).get('/api/v1/control/users').set(cookie);

    case 'GET /api/v1/control/integrations':
      return request(t.server).get('/api/v1/control/integrations').set(cookie);

    case 'POST /api/v1/control/tenants':
      return request(t.server)
        .post('/api/v1/control/tenants')
        .set(cookie)
        .set(csrf)
        .send({ name: `Matrix Tenant ${randomUUID()}`, slug: `matrix-${randomUUID()}` });

    case 'PATCH /api/v1/control/tenants/:id/status':
      return request(t.server)
        .patch(`/api/v1/control/tenants/${randomUUID()}/status`)
        .set(cookie)
        .set(csrf)
        .send({ status: 'suspended' });

    case 'GET /api/v1/control/audit':
      return request(t.server).get('/api/v1/control/audit').set(cookie);

    // ── P15 gap closure — Studio ops (api-contracts.md §4) ───────────────────
    case 'GET /api/v1/studio/tenants':
      return request(t.server).get('/api/v1/studio/tenants').set(cookie);

    case 'GET /api/v1/studio/content-items':
      return request(t.server).get('/api/v1/studio/content-items').query({ tenantId: randomUUID() }).set(cookie);

    case 'GET /api/v1/studio/queues':
      return request(t.server).get('/api/v1/studio/queues').set(cookie);

    // ADR-0036 — P15 dependency closure additive routes.
    case 'GET /api/v1/studio/qa-queue':
      return request(t.server).get('/api/v1/studio/qa-queue').set(cookie);

    // ADR-0037 — P22.06 AC-3 tenant QA checklist configuration.
    case 'GET /api/v1/studio/qa-checklist':
      return request(t.server).get('/api/v1/studio/qa-checklist').query({ tenantId: randomUUID() }).set(cookie);

    case 'GET /api/v1/studio/retrieval-traces/:id':
      return request(t.server)
        .get(`/api/v1/studio/retrieval-traces/${randomUUID()}`)
        .query({ tenantId: randomUUID() })
        .set(cookie);

    case 'POST /api/v1/studio/generation-attempts/:id/reconcile':
      return request(t.server)
        .post(`/api/v1/studio/generation-attempts/${randomUUID()}/reconcile`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID() });

    // ── ADR-0037 — P22 dependency closure additive routes ───────────────────
    case 'GET /api/v1/studio/generation-jobs':
      return request(t.server).get('/api/v1/studio/generation-jobs').set(cookie);

    case 'PATCH /api/v1/studio/content-items/:id/script':
      return request(t.server)
        .patch(`/api/v1/studio/content-items/${randomUUID()}/script`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID(), body: 'hello' });

    case 'POST /api/v1/studio/content-items/:id/schedule':
      return request(t.server)
        .post(`/api/v1/studio/content-items/${randomUUID()}/schedule`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID(), channelId: randomUUID(), scheduledFor: new Date(Date.now() + 60_000).toISOString() });

    case 'DELETE /api/v1/studio/scheduled-publications/:id':
      return request(t.server)
        .delete(`/api/v1/studio/scheduled-publications/${randomUUID()}`)
        .query({ tenantId: randomUUID() })
        .set(cookie)
        .set(csrf);

    case 'GET /api/v1/studio/social-connections':
      return request(t.server).get('/api/v1/studio/social-connections').query({ tenantId: randomUUID() }).set(cookie);

    case 'GET /api/v1/studio/content-requests':
      return request(t.server).get('/api/v1/studio/content-requests').query({ tenantId: randomUUID() }).set(cookie);

    case 'GET /api/v1/studio/digital-twins':
      return request(t.server).get('/api/v1/studio/digital-twins').query({ tenantId: randomUUID() }).set(cookie);

    case 'GET /api/v1/studio/voice-clones':
      return request(t.server).get('/api/v1/studio/voice-clones').query({ tenantId: randomUUID() }).set(cookie);

    // ── P22 final closure — additive gap-closure routes ──────────────────────
    case 'POST /api/v1/studio/knowledge-sources/upload-url':
      return request(t.server)
        .post('/api/v1/studio/knowledge-sources/upload-url')
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID(), contentType: 'application/pdf', maxByteLength: 1_000_000 });

    case 'POST /api/v1/studio/knowledge-sources':
      return request(t.server)
        .post('/api/v1/studio/knowledge-sources')
        .set(cookie)
        .set(csrf)
        .send({
          tenantId: randomUUID(),
          kind: 'document',
          origin: 'link',
          declaredContentType: 'application/pdf',
          declaredByteSize: 1024,
          sourceRef: 'https://example.invalid/matrix-test.pdf',
        });

    case 'GET /api/v1/studio/knowledge-sources/:id/chunks':
      return request(t.server)
        .get(`/api/v1/studio/knowledge-sources/${randomUUID()}/chunks`)
        .query({ tenantId: randomUUID() })
        .set(cookie);

    case 'GET /api/v1/studio/consents':
      return request(t.server).get('/api/v1/studio/consents').query({ tenantId: randomUUID() }).set(cookie);

    case 'POST /api/v1/studio/content-items/:id/qa-claim':
      return request(t.server)
        .post(`/api/v1/studio/content-items/${randomUUID()}/qa-claim`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID() });

    case 'POST /api/v1/studio/content-items/:id/qa-release':
      return request(t.server)
        .post(`/api/v1/studio/content-items/${randomUUID()}/qa-release`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID() });

    case 'GET /api/v1/studio/content-items/:id/media/signed-url':
      return request(t.server)
        .get(`/api/v1/studio/content-items/${randomUUID()}/media/signed-url`)
        .query({ tenantId: randomUUID() })
        .set(cookie);

    case 'PATCH /api/v1/studio/scheduled-publications/:id':
      return request(t.server)
        .patch(`/api/v1/studio/scheduled-publications/${randomUUID()}`)
        .set(cookie)
        .set(csrf)
        .send({ tenantId: randomUUID(), scheduledFor: new Date(Date.now() + 60_000).toISOString() });

    case 'GET /api/v1/studio/queues/:queue/dlq':
      return request(t.server).get('/api/v1/studio/queues/publish/dlq').set(cookie);

    case 'GET /api/v1/studio/unscheduled-items':
      return request(t.server).get('/api/v1/studio/unscheduled-items').set(cookie);

    case 'GET /api/v1/studio/identity-versions':
      return request(t.server).get('/api/v1/studio/identity-versions').query({ tenantId: randomUUID() }).set(cookie);

    case 'GET /api/v1/studio/audit':
      return request(t.server).get('/api/v1/studio/audit').query({ tenantId: randomUUID() }).set(cookie);

    case 'POST /api/v1/studio/content-items/:id/script/lock':
      return request(t.server)
        .post(`/api/v1/studio/content-items/${randomUUID()}/script/lock`)
        .set(cookie).set(csrf).send({ tenantId: randomUUID() });

    case 'POST /api/v1/studio/content-items/:id/script/take-over':
      return request(t.server)
        .post(`/api/v1/studio/content-items/${randomUUID()}/script/take-over`)
        .set(cookie).set(csrf).send({ tenantId: randomUUID() });

    case 'POST /api/v1/studio/content-items/:id/script/release':
      return request(t.server)
        .post(`/api/v1/studio/content-items/${randomUUID()}/script/release`)
        .set(cookie).set(csrf).send({ tenantId: randomUUID() });

    case 'GET /api/v1/studio/content-items/:id/generation-attempts':
      return request(t.server)
        .get(`/api/v1/studio/content-items/${randomUUID()}/generation-attempts`)
        .query({ tenantId: randomUUID() })
        .set(cookie);

    default:
      throw new Error(`authorization-matrix: no request builder registered for "${routeKey}"`);
  }
}

type Verdict = 'allow' | 'deny';

function allFor(verdict: Verdict): Record<RoleToken, Verdict> {
  return Object.fromEntries(ROLE_TOKENS.map((r) => [r, verdict])) as Record<RoleToken, Verdict>;
}

function authenticatedOnly(): Record<RoleToken, Verdict> {
  return { ...allFor('allow'), unauthenticated: 'deny' };
}

function onlyFor(allowed: RoleToken[]): Record<RoleToken, Verdict> {
  const table = allFor('deny');
  for (const role of allowed) table[role] = 'allow';
  return table;
}

/** Every route × role cell, explicit. A missing key fails the suite (AC-2). */
const EXPECTATIONS: Record<string, Partial<Record<RoleToken, Verdict>>> = {
  'GET /api/v1/health': allFor('allow'),
  'POST /api/v1/auth/logout': authenticatedOnly(),
  'GET /api/v1/auth/session': authenticatedOnly(),
  'GET /api/v1/auth/sessions': authenticatedOnly(),
  'DELETE /api/v1/auth/sessions/:id': authenticatedOnly(),
  'POST /api/v1/auth/mfa/enroll': authenticatedOnly(),
  'POST /api/v1/auth/mfa/confirm': authenticatedOnly(),
  'POST /api/v1/auth/mfa/challenge': authenticatedOnly(),
  'POST /api/v1/control/users/:id/roles': onlyFor(['SUPER_ADMIN']),
  'POST /api/v1/control/users/:id/sessions/revoke': onlyFor(['SUPER_ADMIN', 'ADMIN']),
  // login is 'public' and role-invariant by construction (every caller is
  // allowed regardless of identity) — proven directly, not per-role, in
  // login.integration.test.ts; folding it into this per-role matrix would
  // conflate the route's own credential-validation 401 with a guard 401.

  // ── P5 — governance, digital-twin, voice-identity ──────────────────────
  'POST /api/v1/studio/identity-owners': onlyFor(['OPERATIONS_MANAGER']),
  'POST /api/v1/studio/consents': onlyFor(['OPERATIONS_MANAGER']),
  'POST /api/v1/studio/digital-twins/:id/provision': onlyFor(['OPERATIONS_MANAGER']),
  'POST /api/v1/studio/voice-clones/:id/verify-start': onlyFor(['OPERATIONS_MANAGER']),
  'POST /api/v1/control/consents/:id/revoke': onlyFor(['SUPER_ADMIN']),
  'GET /api/v1/digital-twin/status': onlyFor(['portal_user']),
  // P5.02 AC-3, EX-P5-02a — identity-owner-only, checked in the service
  // (session-wide roles never compute `identity_owner`, see
  // session.service.ts): no shared actor holds the grant, so every role
  // denies here, including portal_user. governance/consent-revoke.
  // integration.test.ts covers the positive case with a real identity owner.
  'POST /api/v1/consents/:id/revoke': allFor('deny'),

  // ── P8 — content requests/items, workflow transitions ──────────────────
  'GET /api/v1/notifications': onlyFor(['portal_user']),
  'GET /api/v1/content-requests': onlyFor(['portal_user']),
  'GET /api/v1/content-requests/:id': onlyFor(['portal_user']),
  'GET /api/v1/content-items': onlyFor(['portal_user']),
  'GET /api/v1/content-items/:id': onlyFor(['portal_user']),
  'POST /api/v1/content-requests': onlyFor(['portal_user', 'CONTENT_STRATEGIST']),
  'POST /api/v1/content-items/:id/script/approve': onlyFor(['portal_user']),
  'POST /api/v1/content-items/:id/script/reject': onlyFor(['portal_user']),
  'POST /api/v1/content-items/:id/video/approve': onlyFor(['portal_user']),
  'POST /api/v1/content-items/:id/video/reject': onlyFor(['portal_user']),
  'POST /api/v1/content-items/:id/cancel': onlyFor(['portal_user', 'OPERATIONS_MANAGER']),
  'GET /api/v1/content-items/:id/media/signed-url': onlyFor(['portal_user', 'OPERATIONS_MANAGER', 'QA_REVIEWER']),
  'GET /api/v1/media-assets/:id': onlyFor(['portal_user', 'OPERATIONS_MANAGER', 'QA_REVIEWER']),
  'POST /api/v1/media-assets/:id/download-url': onlyFor(['portal_user', 'OPERATIONS_MANAGER', 'QA_REVIEWER']),
  'POST /api/v1/studio/content-items/:id/qa': onlyFor(['QA_REVIEWER']),
  'POST /api/v1/studio/content-items/:id/ingestion/retry': onlyFor(['OPERATIONS_MANAGER']),
  'POST /api/v1/studio/content-items/:id/requeue': onlyFor(['OPERATIONS_MANAGER']),
  // ADR-0037 (P22.02, P22.05, P22.09) — explicit tenantId.
  'PATCH /api/v1/studio/content-items/:id/script': onlyFor(['OPERATIONS_MANAGER']),
  'GET /api/v1/studio/generation-jobs': onlyFor(['OPERATIONS_MANAGER']),
  'GET /api/v1/studio/content-requests': onlyFor(['OPERATIONS_MANAGER']),
  'GET /api/v1/studio/digital-twins': onlyFor(['OPERATIONS_MANAGER']),
  'GET /api/v1/studio/voice-clones': onlyFor(['OPERATIONS_MANAGER']),

  // ── P13 — calendar, scheduling, social connections ──────────────────────
  'GET /api/v1/calendar': onlyFor(['portal_user']),
  // ADR-0037 (P22.07/P22.08) — PUBLISHER added: Distribution is that role's own screen family.
  'GET /api/v1/studio/calendar': onlyFor(['OPERATIONS_MANAGER', 'PUBLISHER']),
  'POST /api/v1/content-items/:id/schedule': onlyFor(['portal_user', 'PUBLISHER']),
  'DELETE /api/v1/scheduled-publications/:id': onlyFor(['portal_user', 'PUBLISHER']),
  'GET /api/v1/social-connections': onlyFor(['portal_user']),
  'POST /api/v1/social-connections/:platform/start': onlyFor(['portal_user']),
  'DELETE /api/v1/social-connections/:id': onlyFor(['portal_user']),
  // ADR-0037 (P22.07) — Studio-side dispatchers/reads, explicit tenantId.
  'POST /api/v1/studio/content-items/:id/schedule': onlyFor(['PUBLISHER', 'OPERATIONS_MANAGER']),
  'DELETE /api/v1/studio/scheduled-publications/:id': onlyFor(['PUBLISHER', 'OPERATIONS_MANAGER']),
  'GET /api/v1/studio/social-connections': onlyFor(['OPERATIONS_MANAGER', 'PUBLISHER']),

  // ── P14 — performance read path ──────────────────────────────────────────
  'GET /api/v1/performance': onlyFor(['portal_user']),
  // ADR-0037 (P22.10) — cross-tenant fold; guard unchanged.
  'GET /api/v1/studio/performance': onlyFor(['OPERATIONS_MANAGER']),

  // ── P15 gap closure — commercial (api-contracts.md §3.5, §5) ────────────
  'GET /api/v1/usage/current-cycle': onlyFor(['portal_user']),
  'GET /api/v1/subscription': onlyFor(['portal_user']),
  'GET /api/v1/control/plans': onlyFor(['ADMIN']),
  'POST /api/v1/control/subscriptions': onlyFor(['ADMIN']),
  'PATCH /api/v1/control/subscriptions/:id/payment': onlyFor(['ADMIN']),
  'GET /api/v1/control/usage': onlyFor(['ADMIN']),
  'POST /api/v1/control/usage/adjustments': onlyFor(['ADMIN']),
  'PATCH /api/v1/control/billing-cycles/:id/revenue': onlyFor(['ADMIN']),
  'GET /api/v1/control/provider-costs': onlyFor(['ADMIN']),
  'GET /api/v1/control/provider-health': onlyFor(['ADMIN']),
  'GET /api/v1/control/provider-balance': onlyFor(['ADMIN']),

  // ── P15 gap closure — knowledge (api-contracts.md §3.6, §4) ─────────────
  'POST /api/v1/knowledge-sources/upload-url': onlyFor(['portal_user']),
  'POST /api/v1/knowledge-sources': onlyFor(['portal_user']),
  'GET /api/v1/knowledge-sources': onlyFor(['portal_user']),
  'DELETE /api/v1/knowledge-sources/:id': onlyFor(['portal_user']),
  'GET /api/v1/studio/knowledge-sources': onlyFor(['CONTENT_STRATEGIST']),

  // ── P15 gap closure — Control tenants/audit (api-contracts.md §5) ───────
  'GET /api/v1/control/tenants': onlyFor(['ADMIN']),
  'GET /api/v1/control/users': onlyFor(['SUPER_ADMIN']),
  'GET /api/v1/control/integrations': onlyFor(['ADMIN']),
  'POST /api/v1/control/tenants': onlyFor(['SUPER_ADMIN']),
  'PATCH /api/v1/control/tenants/:id/status': onlyFor(['ADMIN']),
  'GET /api/v1/control/audit': onlyFor(['SUPER_ADMIN']),

  // ── P15 gap closure — Studio ops (api-contracts.md §4) ───────────────────
  'GET /api/v1/studio/tenants': onlyFor(['ADMIN', 'OPERATIONS_MANAGER']),
  'GET /api/v1/studio/content-items': onlyFor(['OPERATIONS_MANAGER']),
  'GET /api/v1/studio/queues': onlyFor(['OPERATIONS_MANAGER']),

  // ── ADR-0036 — P15 dependency closure additive routes ───────────────────
  'GET /api/v1/content-items/:id/script': onlyFor(['portal_user']),
  'GET /api/v1/studio/content-items/:id/script': onlyFor(['OPERATIONS_MANAGER']),
  'GET /api/v1/consents/:id': allFor('deny'),
  'GET /api/v1/studio/qa-queue': onlyFor(['QA_REVIEWER']),
  'GET /api/v1/studio/qa-checklist': onlyFor(['QA_REVIEWER']),
  'GET /api/v1/studio/retrieval-traces/:id': onlyFor(['CONTENT_STRATEGIST']),
  'POST /api/v1/studio/generation-attempts/:id/reconcile': onlyFor(['OPERATIONS_MANAGER']),

  // ── P22 final closure — additive gap-closure routes ──────────────────────
  'POST /api/v1/studio/knowledge-sources/upload-url': onlyFor(['CONTENT_STRATEGIST']),
  'POST /api/v1/studio/knowledge-sources': onlyFor(['CONTENT_STRATEGIST']),
  'GET /api/v1/studio/knowledge-sources/:id/chunks': onlyFor(['CONTENT_STRATEGIST']),
  'GET /api/v1/studio/consents': onlyFor(['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN']),
  'POST /api/v1/studio/content-items/:id/qa-claim': onlyFor(['QA_REVIEWER']),
  'POST /api/v1/studio/content-items/:id/qa-release': onlyFor(['QA_REVIEWER']),
  'GET /api/v1/studio/content-items/:id/media/signed-url': onlyFor(['QA_REVIEWER', 'OPERATIONS_MANAGER']),
  'PATCH /api/v1/studio/scheduled-publications/:id': onlyFor(['PUBLISHER', 'OPERATIONS_MANAGER']),
  'GET /api/v1/studio/queues/:queue/dlq': onlyFor(['OPERATIONS_MANAGER']),
  'GET /api/v1/studio/unscheduled-items': onlyFor(['PUBLISHER', 'OPERATIONS_MANAGER']),
  'GET /api/v1/studio/identity-versions': onlyFor(['OPERATIONS_MANAGER']),
  'GET /api/v1/studio/audit': onlyFor(['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN']),
  'POST /api/v1/studio/content-items/:id/script/lock': onlyFor(['OPERATIONS_MANAGER']),
  'POST /api/v1/studio/content-items/:id/script/take-over': onlyFor(['OPERATIONS_MANAGER']),
  'POST /api/v1/studio/content-items/:id/script/release': onlyFor(['OPERATIONS_MANAGER']),
  'GET /api/v1/studio/content-items/:id/generation-attempts': onlyFor(['OPERATIONS_MANAGER']),
};

interface ManifestRoute {
  method: string;
  path: string;
}

describe('class 6 — authorization matrix, driven by the FF-17 manifest', () => {
  const { routes } = analyzeApiRoutes(process.cwd()) as { routes: ManifestRoute[] };
  // login and the webhook intake are both 'public' and role-invariant by
  // construction (every caller reaches the same guard-independent outcome
  // regardless of session identity) — each is proven directly, not per-role,
  // in its own suite (login.integration.test.ts; webhooks.integration.test.ts,
  // P7.06). Folding either into this per-role matrix would conflate the
  // route's own credential/signature-validation failure with a guard denial.
  // `GET /social-connections/callback` is excluded for the same reason: its
  // own OAuth `state` binding check (P13.02 AC-1) renders 403 on a mismatch
  // regardless of role, which would conflate that check with a guard denial
  // in this black-box, status-code-only harness. `social-connections.
  // integration.test.ts` covers the state-mismatch behaviour directly, with
  // a real matching/mismatching state rather than a role sweep.
  const EXCLUDED_FROM_MATRIX = new Set([
    'POST /api/v1/auth/login',
    'POST /api/v1/webhooks/:provider',
    'GET /api/v1/social-connections/callback',
  ]);
  const manifestKeys: string[] = [...new Set(routes.map((r) => `${r.method} ${r.path}`))].filter(
    (key: string) => !EXCLUDED_FROM_MATRIX.has(key),
  );

  it('AC-2 — every manifest route has an explicit expectation row (an unspecified cell fails the suite)', () => {
    const missing = manifestKeys.filter((key) => !(key in EXPECTATIONS));
    expect(missing, `routes with no EXPECTATIONS entry: ${missing.join(', ')}`).toEqual([]);
  });

  it('every EXPECTATIONS entry corresponds to a real manifest route (no stale rows)', () => {
    const stale = Object.keys(EXPECTATIONS).filter((key) => !manifestKeys.includes(key));
    expect(stale, `EXPECTATIONS rows with no matching route: ${stale.join(', ')}`).toEqual([]);
  });

  for (const routeKey of Object.keys(EXPECTATIONS)) {
    describe(routeKey, () => {
      for (const role of ROLE_TOKENS) {
        const expected = EXPECTATIONS[routeKey]![role];
        it(`${role} → ${expected}`, async () => {
          const res = await callAs(role, routeKey);
          if (expected === 'deny') {
            // AC-4/EX-P3-04 — a real deny, never a filtered 200.
            expect([401, 403]).toContain(res.status);
          } else {
            expect([401, 403]).not.toContain(res.status);
          }
        });
      }
    });
  }
});

describe('class 6 AC-3 — cross-tenant / cross-user attempts for tenant-scoped roles', () => {
  it("EX-P3-04 companion: a second portal user cannot revoke the first portal user's session (object-scope, not role)", async () => {
    const victim = await freshDisposableSession('portal_user');
    const victimSessionId = await fetchOwnSessionId(victim.cookieHeader);
    const attacker = actors.get('portal_user')!;

    const res = await request(t.server)
      .delete(`/api/v1/auth/sessions/${victimSessionId}`)
      .set('Cookie', attacker.cookieHeader)
      .set('X-CSRF-Token', attacker.csrf);

    // api-contracts.md §2 — object-scope mismatch renders 404, never 403:
    // distinct from a role-based deny, and still a real deny either way.
    expect(res.status).toBe(404);

    const stillWorks = await request(t.server).get('/api/v1/auth/session').set('Cookie', victim.cookieHeader);
    expect(stillWorks.status).toBe(200);
  });

  it("an internal role cannot be used to bypass a portal user's own-session object scope", async () => {
    const victim = await freshDisposableSession('portal_user');
    const victimSessionId = await fetchOwnSessionId(victim.cookieHeader);
    const internalActor = actors.get('OPERATIONS_MANAGER')!;

    const res = await request(t.server)
      .delete(`/api/v1/auth/sessions/${victimSessionId}`)
      .set('Cookie', internalActor.cookieHeader)
      .set('X-CSRF-Token', internalActor.csrf);
    expect(res.status).toBe(404);
  });
});
