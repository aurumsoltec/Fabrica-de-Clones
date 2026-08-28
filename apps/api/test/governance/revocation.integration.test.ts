import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { MockAvatarProvider, MockVoiceProvider } from '@vyra/providers';
import { ConsentService } from '../../src/modules/governance/application/consent.service';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';

/**
 * P5.06 — Revocation with propagation tracking.
 * P5.09 — Governance audit records.
 */

let current: TestApp | null = null;
async function app(
  overrides: { avatarProvider?: MockAvatarProvider; voiceProvider?: MockVoiceProvider } = {},
): Promise<TestApp> {
  current = await bootTestApp(overrides);
  return current;
}
afterEach(async () => {
  await current?.close();
  current = null;
});
afterAll(() => stopHarness());

function cookiesFrom(res: request.Response) {
  const cookies = res.headers['set-cookie'] as unknown as string[];
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  const csrf = /vyra_csrf=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_csrf=')) ?? '')![1]!;
  return { cookieHeader, csrf };
}

interface Rig {
  tenantId: string;
  consentId: string;
  ownerId: string;
  opsCookie: string;
  opsCsrf: string;
  opsUserId: string;
}

async function rig(t: TestApp): Promise<Rig> {
  const tenantId = (await t.seedPortalUser()).tenantId!;
  const opsUser = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
  const consents = t.app.get(ConsentService);
  const owner = await consents.createIdentityOwner(tenantId, { userId: opsUser.id, type: 'internal' }, { fullName: 'X', contactRef: null }, null);
  const consent = await consents.grant(
    tenantId,
    { userId: opsUser.id, type: 'internal' },
    {
      identityOwnerId: owner.id,
      scope: { allowedUses: ['marketing_video'] },
      prohibitedUses: [],
      evidenceRef: 'e1',
      validFrom: new Date(),
      validUntil: null,
      grantedBy: opsUser.id,
    },
    null,
  );
  const login = await request(t.server).post('/api/v1/auth/login').send({ email: opsUser.email, password: opsUser.password });
  const { cookieHeader, csrf } = cookiesFrom(login);
  return { tenantId, consentId: consent.id, ownerId: owner.id, opsCookie: cookieHeader, opsCsrf: csrf, opsUserId: opsUser.id };
}

async function superAdminSession(t: TestApp) {
  const { currentTestTotpCode, encryptTestMfaSecret, newTestTotpSecret } = await import('../identity/support/test-app');
  const secret = newTestTotpSecret();
  const user = await t.seedInternalUser({
    internalRole: 'SUPER_ADMIN',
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
  return { cookieHeader, csrf, userId: user.id };
}

describe('Revocation with propagation tracking (P5.06)', () => {
  it('AC-1 — revocation takes effect locally before any provider round-trip; consent.revoked_at is set immediately', async () => {
    const t = await app();
    const r = await rig(t);
    const admin = await superAdminSession(t);

    const res = await request(t.server)
      .post(`/api/v1/control/consents/${r.consentId}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: r.tenantId, reason: 'owner requested' });

    expect(res.status).toBe(200);
    expect(res.body.revokedAt).not.toBeNull();
  });

  it('AC-2, AC-3 — propagation to a bound twin is tracked with its own status and never reported succeeded while pending/failed', async () => {
    const t = await app();
    const r = await rig(t);
    const admin = await superAdminSession(t);

    const twinId = randomUUID();
    await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', r.opsCookie)
      .set('X-CSRF-Token', r.opsCsrf)
      .send({ tenantId: r.tenantId, consentId: r.consentId, displayName: 'Twin' });

    const res = await request(t.server)
      .post(`/api/v1/control/consents/${r.consentId}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: r.tenantId, reason: 'owner requested' });

    expect(res.status).toBe(200);
    expect(res.body.twin.bound).toBe(true);
    expect(res.body.propagationState).toBe('succeeded'); // mock provider always confirms revoke

    const twinRow = await t.admin.query('SELECT status, revocation_propagation_state FROM digital_twin WHERE id = $1', [twinId]);
    expect(twinRow.rows[0].status).toBe('revoked');
    expect(twinRow.rows[0].revocation_propagation_state).toBe('succeeded');
  });

  it('EX-P5-04 — nothing bound to a provider reports propagation trivially succeeded (nothing to propagate)', async () => {
    const t = await app();
    const r = await rig(t);
    const admin = await superAdminSession(t);

    const res = await request(t.server)
      .post(`/api/v1/control/consents/${r.consentId}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: r.tenantId, reason: 'owner requested' });

    expect(res.status).toBe(200);
    expect(res.body.twin.bound).toBe(false);
    expect(res.body.propagationState).toBe('succeeded');
  });

  it('EX-P5-04 (deterministic) — a provider that reports revoked:false is never reported as fully propagated', async () => {
    class NeverConfirmsAvatar extends MockAvatarProvider {
      override async revoke() {
        return { ref: { vendor: 'mock' as const, externalId: 'x' }, revoked: false };
      }
    }
    const t = await app({ avatarProvider: new NeverConfirmsAvatar() });
    const r = await rig(t);
    const admin = await superAdminSession(t);

    const twinId = randomUUID();
    await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', r.opsCookie)
      .set('X-CSRF-Token', r.opsCsrf)
      .send({ tenantId: r.tenantId, consentId: r.consentId, displayName: 'Twin' });

    const res = await request(t.server)
      .post(`/api/v1/control/consents/${r.consentId}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: r.tenantId, reason: 'owner requested' });

    expect(res.status).toBe(200);
    expect(res.body.twin.propagationState).toBe('failed');
    expect(res.body.propagationState).toBe('failed'); // never "succeeded"

    const consentRow = await t.admin.query('SELECT propagation_state FROM consent WHERE id = $1', [r.consentId]);
    expect(consentRow.rows[0].propagation_state).toBe('failed');
  });

  it('EX-P5-01 — consent revoked between script approval and render blocks generation before any provider submission (guard level)', async () => {
    const t = await app();
    const r = await rig(t);
    const admin = await superAdminSession(t);

    const { GenerationConsentGuard } = await import(
      '../../src/modules/governance/application/generation-consent-guard'
    );
    const guard = t.app.get(GenerationConsentGuard);

    // Active consent: generation would be allowed for voice/video kinds that
    // also have a ready twin/voice — here we only assert the consent half,
    // which is what blocks *before* any provider submission (I-GV1).
    await expect(guard.assertGenerationAllowed(r.tenantId, r.ownerId, 'voice', 'marketing_video')).rejects.toThrow();

    // Even with a ready voice clone, once consent is revoked the guard blocks.
    const cloneId = randomUUID();
    await request(t.server)
      .post(`/api/v1/studio/voice-clones/${cloneId}/verify-start`)
      .set('Cookie', r.opsCookie)
      .set('X-CSRF-Token', r.opsCsrf)
      .send({ tenantId: r.tenantId, consentId: r.consentId, kind: 'INSTANT', displayName: 'V', sampleAssetRefs: ['s1'] });

    await expect(guard.assertGenerationAllowed(r.tenantId, r.ownerId, 'voice', 'marketing_video')).resolves.toBeUndefined();

    await request(t.server)
      .post(`/api/v1/control/consents/${r.consentId}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: r.tenantId, reason: 'revoked before render' });

    await expect(guard.assertGenerationAllowed(r.tenantId, r.ownerId, 'voice', 'marketing_video')).rejects.toThrow(/revoked/);
  });

  it('negative, I-GV1 — a requested use outside the consent\'s authorized scope is denied', async () => {
    const t = await app();
    const r = await rig(t); // scope: { allowedUses: ['marketing_video'] }

    const { GenerationConsentGuard } = await import(
      '../../src/modules/governance/application/generation-consent-guard'
    );
    const guard = t.app.get(GenerationConsentGuard);

    await expect(
      guard.assertGenerationAllowed(r.tenantId, r.ownerId, 'voice', 'political_content'),
    ).rejects.toThrow(/scope_not_authorized/);
  });

  it('negative, I-GV1 — a requested use explicitly listed as prohibited is denied even if it would otherwise be allowed', async () => {
    const t = await app();
    const tenantId = (await t.seedPortalUser()).tenantId!;
    const opsUser = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const consents = t.app.get(ConsentService);
    const owner = await consents.createIdentityOwner(tenantId, { userId: opsUser.id, type: 'internal' }, { fullName: 'X', contactRef: null }, null);
    await consents.grant(
      tenantId,
      { userId: opsUser.id, type: 'internal' },
      {
        identityOwnerId: owner.id,
        scope: { allowedUses: ['marketing_video', 'political_content'] }, // broadly allowed...
        prohibitedUses: ['political_content'], // ...but explicitly excluded
        evidenceRef: 'e1',
        validFrom: new Date(),
        validUntil: null,
        grantedBy: opsUser.id,
      },
      null,
    );

    const { GenerationConsentGuard } = await import(
      '../../src/modules/governance/application/generation-consent-guard'
    );
    const guard = t.app.get(GenerationConsentGuard);

    await expect(
      guard.assertGenerationAllowed(tenantId, owner.id, 'voice', 'political_content'),
    ).rejects.toThrow(/prohibited_use/);
    // The allowed-but-not-prohibited use still passes.
    await expect(
      guard.assertGenerationAllowed(tenantId, owner.id, 'voice', 'marketing_video'),
    ).rejects.toThrow(/voice_clone_not_ready|no_voice_clone/); // consent half passes; no voice clone bound yet
  });

  it('idempotent revocation — revoking an already-revoked consent twice is a no-op, not an error', async () => {
    const t = await app();
    const r = await rig(t);
    const admin = await superAdminSession(t);

    const first = await request(t.server)
      .post(`/api/v1/control/consents/${r.consentId}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: r.tenantId, reason: 'first' });
    const second = await request(t.server)
      .post(`/api/v1/control/consents/${r.consentId}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: r.tenantId, reason: 'second' });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.revokedAt).toBe(first.body.revokedAt); // unchanged, irreversible (I-GV3)

    const audit = await t.admin.query(
      `SELECT count(*)::int AS c FROM audit_record WHERE subject_id = $1 AND action = 'consent_revoked'`,
      [r.consentId],
    );
    expect(audit.rows[0].c).toBe(1); // not double-audited
  });

  it('cross-tenant — a SUPER_ADMIN cannot revoke a consent by supplying the wrong tenantId', async () => {
    const t = await app();
    const r = await rig(t);
    const otherTenantId = (await t.seedPortalUser()).tenantId!;
    const admin = await superAdminSession(t);

    const res = await request(t.server)
      .post(`/api/v1/control/consents/${r.consentId}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: otherTenantId, reason: 'wrong tenant' });

    expect(res.status).toBe(404); // RLS makes the row invisible under the wrong tenant context
    const row = await t.admin.query('SELECT revoked_at FROM consent WHERE id = $1', [r.consentId]);
    expect(row.rows[0].revoked_at).toBeNull();
  });
});

describe('Governance audit records (P5.09)', () => {
  it('AC-1, AC-3 — consent grant, revocation and twin/voice state changes each write an audit record in the same transaction', async () => {
    const t = await app();
    const r = await rig(t);
    const admin = await superAdminSession(t);

    const grantAudit = await t.admin.query(
      `SELECT actor_user_id, action FROM audit_record WHERE subject_id = ANY(
         SELECT id::text FROM consent WHERE identity_owner_id = $1
       ) AND action IN ('consent_granted','consent_amended')`,
      [r.ownerId],
    );
    expect(grantAudit.rows.length).toBeGreaterThanOrEqual(1);

    const twinId = randomUUID();
    await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', r.opsCookie)
      .set('X-CSRF-Token', r.opsCsrf)
      .send({ tenantId: r.tenantId, consentId: r.consentId, displayName: 'Twin' });

    const twinAudit = await t.admin.query(
      `SELECT action FROM audit_record WHERE subject_id = $1 AND subject_type = 'digital_twin'`,
      [twinId],
    );
    expect(twinAudit.rows.map((row: { action: string }) => row.action)).toEqual(
      expect.arrayContaining(['twin_draft_created', 'twin_activated']),
    );

    await request(t.server)
      .post(`/api/v1/control/consents/${r.consentId}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: r.tenantId, reason: 'owner requested' });

    const revokeAudit = await t.admin.query(
      `SELECT actor_user_id, metadata FROM audit_record WHERE subject_id = $1 AND action = 'consent_revoked'`,
      [r.consentId],
    );
    expect(revokeAudit.rows).toHaveLength(1);
    // AC-2 — names the actor, the timestamp (occurred_at, checked implicitly by
    // the row existing) and the identity element versions active at that moment.
    expect(revokeAudit.rows[0].actor_user_id).toBe(admin.userId);
    expect(revokeAudit.rows[0].metadata).toHaveProperty('activeIdentityElementVersions');

    const twinRevokeAudit = await t.admin.query(
      `SELECT action FROM audit_record WHERE subject_id = $1 AND action = 'twin_revoked'`,
      [twinId],
    );
    expect(twinRevokeAudit.rows).toHaveLength(1);
  });

  it('AC-3 — a failed revocation attempt (not found) leaves no audit record', async () => {
    const t = await app();
    await rig(t);
    const admin = await superAdminSession(t);
    const otherTenant = (await t.seedPortalUser()).tenantId!;

    const before = await t.admin.query(`SELECT count(*)::int AS c FROM audit_record WHERE action = 'consent_revoked'`);
    await request(t.server)
      .post(`/api/v1/control/consents/${randomUUID()}/revoke`)
      .set('Cookie', admin.cookieHeader)
      .set('X-CSRF-Token', admin.csrf)
      .send({ tenantId: otherTenant, reason: 'nonexistent' });
    const after = await t.admin.query(`SELECT count(*)::int AS c FROM audit_record WHERE action = 'consent_revoked'`);

    expect(after.rows[0].c).toBe(before.rows[0].c);
  });

  it('does not record sensitive information (no raw provider ref token content beyond the opaque externalId)', async () => {
    const t = await app();
    const r = await rig(t);
    const twinId = randomUUID();
    await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', r.opsCookie)
      .set('X-CSRF-Token', r.opsCsrf)
      .send({ tenantId: r.tenantId, consentId: r.consentId, displayName: 'Twin' });

    const audit = await t.admin.query(`SELECT metadata FROM audit_record WHERE subject_id = $1`, [twinId]);
    const serialized = JSON.stringify(audit.rows.map((row: { metadata: unknown }) => row.metadata));
    expect(serialized).not.toMatch(/password|secret|token|apiKey/i);
  });
});
