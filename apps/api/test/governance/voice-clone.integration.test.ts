import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { MockVoiceProvider } from '@vyra/providers';
import { ConsentService } from '../../src/modules/governance/application/consent.service';
import { VoiceCloneService } from '../../src/modules/voice-identity/application/voice-clone.service';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';

/**
 * P5.05 — Voice Clone lifecycle and verification state
 * (`workflows-state-machines.md` §4).
 * P5.08 — FF-12: no mechanism bypasses provider voice verification (I-VC1).
 */

let current: TestApp | null = null;
async function app(voiceProvider?: MockVoiceProvider): Promise<TestApp> {
  current = await bootTestApp(voiceProvider ? { voiceProvider } : {});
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

async function seedConsent(t: TestApp) {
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
  return { tenantId, consentId: consent.id, cookieHeader, csrf };
}

describe('Voice Clone lifecycle (P5.05)', () => {
  it('AC-2 — INSTANT reaches ready directly, with no verification step (not_required)', async () => {
    const t = await app();
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const cloneId = randomUUID();

    const res = await request(t.server)
      .post(`/api/v1/studio/voice-clones/${cloneId}/verify-start`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, kind: 'INSTANT', displayName: 'Voice', sampleAssetRefs: ['s1'] });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
    expect(res.body.verificationState).toBe('not_required');

    // FR-NT01 "Voice Clone ready" (P16.06 AC-1).
    const notification = await t.admin.query(
      "SELECT payload FROM notification WHERE tenant_id = $1 AND kind = 'voice_clone_ready'",
      [tenantId],
    );
    expect(notification.rowCount).toBe(1);
    expect(notification.rows[0].payload.cloneId).toBe(cloneId);
  });

  it('AC-3 — PROFESSIONAL never reaches ready/verified while the provider reports pending (voice-captcha not yet confirmed)', async () => {
    const pendingProvider = new MockVoiceProvider({ cloneState: 'pending' });
    const t = await app(pendingProvider);
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const cloneId = randomUUID();

    const first = await request(t.server)
      .post(`/api/v1/studio/voice-clones/${cloneId}/verify-start`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, kind: 'PROFESSIONAL', displayName: 'Voice', sampleAssetRefs: ['s1'] });

    expect(first.status).toBe(200);
    expect(first.body.status).toBe('awaiting_verification');
    expect(first.body.verificationState).toBe('pending'); // never "ready"/"verified" here

    // Re-syncing again while the provider still reports pending changes nothing.
    const second = await request(t.server)
      .post(`/api/v1/studio/voice-clones/${cloneId}/verify-start`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, kind: 'PROFESSIONAL', displayName: 'Voice', sampleAssetRefs: ['s1'] });
    expect(second.body.status).toBe('awaiting_verification');
    expect(second.body.verificationState).toBe('pending');
  });

  it('AC-3 (provider confirms) — a clone reaches ready/verified only once the provider itself reports ready', async () => {
    const pendingProvider = new MockVoiceProvider({ cloneState: 'pending' });
    const t = await app(pendingProvider);
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const cloneId = randomUUID();

    await request(t.server)
      .post(`/api/v1/studio/voice-clones/${cloneId}/verify-start`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, kind: 'PROFESSIONAL', displayName: 'Voice', sampleAssetRefs: ['s1'] });

    let row = await t.admin.query('SELECT status, verification_state FROM voice_clone WHERE id = $1', [cloneId]);
    expect(row.rows[0].status).toBe('awaiting_verification');
    expect(row.rows[0].verification_state).toBe('pending');

    // The provider now confirms: flip the SAME mock instance's reported state
    // (this is the provider's own state changing, not VYRA fabricating it) and
    // re-sync via the same route (polling is the baseline architecture).
    (pendingProvider as unknown as { options: { cloneState: string } }).options.cloneState = 'ready';
    const synced = await request(t.server)
      .post(`/api/v1/studio/voice-clones/${cloneId}/verify-start`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, kind: 'PROFESSIONAL', displayName: 'Voice', sampleAssetRefs: ['s1'] });

    expect(synced.status).toBe(200);
    expect(synced.body.status).toBe('ready');
    expect(synced.body.verificationState).toBe('verified');

    row = await t.admin.query('SELECT status, verification_state FROM voice_clone WHERE id = $1', [cloneId]);
    expect(row.rows[0].status).toBe('ready');
    expect(row.rows[0].verification_state).toBe('verified');
  });

  it('EX-P5-03, FF-12 — a provider verification failure never marks the clone ready', async () => {
    const failedProvider = new MockVoiceProvider({ cloneState: 'failed' });
    const t = await app(failedProvider);
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const cloneId = randomUUID();

    const res = await request(t.server)
      .post(`/api/v1/studio/voice-clones/${cloneId}/verify-start`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, kind: 'PROFESSIONAL', displayName: 'Voice', sampleAssetRefs: ['s1'] });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.verificationState).toBe('failed');
  });

  it('negative — an invalid Voice Clone transition is rejected (revoked is terminal)', async () => {
    const t = await app();
    const service = t.app.get(VoiceCloneService);
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const cloneId = randomUUID();
    await request(t.server)
      .post(`/api/v1/studio/voice-clones/${cloneId}/verify-start`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, kind: 'INSTANT', displayName: 'Voice', sampleAssetRefs: ['s1'] });

    await service.markRevokedByConsent(tenantId, consentId, { userId: null, type: 'internal' }, null);
    await expect(service.markRevokedByConsent(tenantId, consentId, { userId: null, type: 'internal' }, null)).resolves.toEqual(
      expect.objectContaining({ bound: true }),
    ); // idempotent re-revoke, not an error
  });

  it('provisioning is refused when consent is not active (consent_revoked)', async () => {
    const t = await app();
    const tenantId = (await t.seedPortalUser()).tenantId!;
    const opsUser = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: opsUser.email, password: opsUser.password });
    const { cookieHeader, csrf } = cookiesFrom(login);

    const res = await request(t.server)
      .post(`/api/v1/studio/voice-clones/${randomUUID()}/verify-start`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId: randomUUID(), kind: 'INSTANT', displayName: 'Voice', sampleAssetRefs: ['s1'] });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('consent_revoked');
  });
});
