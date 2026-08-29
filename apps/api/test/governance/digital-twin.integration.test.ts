import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { MockAvatarProvider } from '@vyra/providers';
import { ConsentService } from '../../src/modules/governance/application/consent.service';
import { DigitalTwinService } from '../../src/modules/digital-twin/application/digital-twin.service';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';

/**
 * P5.04 — Digital Twin lifecycle (`workflows-state-machines.md` §3).
 * Module invariant: a revoked twin can never start a generation.
 */

let current: TestApp | null = null;
async function app(avatarProvider?: MockAvatarProvider): Promise<TestApp> {
  current = await bootTestApp(avatarProvider ? { avatarProvider } : {});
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

describe('Digital Twin lifecycle (P5.04)', () => {
  it('AC-1 — draft -> provisioning -> active, folded for the mock provider', async () => {
    const t = await app();
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const twinId = randomUUID();

    const res = await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Test Twin' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('active');
    expect(res.body.capabilitySnapshotId).toBeTruthy();

    // AC-2 — provider ref stored without leaking vendor types into the response.
    const row = await t.admin.query('SELECT provider_ref, engine FROM digital_twin WHERE id = $1', [twinId]);
    expect(row.rows[0].provider_ref.vendor).toBe('mock');
    expect(row.rows[0].engine).toBeTruthy();

    // FR-NT01 "Digital Twin active" (P16.06 AC-1).
    const notification = await t.admin.query(
      "SELECT recipient_ref, payload FROM notification WHERE tenant_id = $1 AND kind = 'digital_twin_active'",
      [tenantId],
    );
    expect(notification.rowCount).toBe(1);
    expect(notification.rows[0].payload.twinId).toBe(twinId);
  });

  it('is idempotent — provisioning an already-active twin again is a no-op returning the current state', async () => {
    const t = await app();
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const twinId = randomUUID();
    const first = await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Test Twin' });
    const second = await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Test Twin' });

    expect(second.status).toBe(200);
    expect(second.body.status).toBe('active');
    expect(second.body.capabilitySnapshotId).toBe(first.body.capabilitySnapshotId);
  });

  it('NG3 — at most one live Digital Twin per client', async () => {
    const t = await app();
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    await request(t.server)
      .post(`/api/v1/studio/digital-twins/${randomUUID()}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Twin 1' });

    const second = await request(t.server)
      .post(`/api/v1/studio/digital-twins/${randomUUID()}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Twin 2' });

    expect(second.status).toBe(409);
    expect(second.body.code).toBe('conflict');
  });

  it('provisioning is refused when consent is not active (consent_revoked)', async () => {
    const t = await app();
    const tenantId = (await t.seedPortalUser()).tenantId!;
    const opsUser = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: opsUser.email, password: opsUser.password });
    const { cookieHeader, csrf } = cookiesFrom(login);

    const res = await request(t.server)
      .post(`/api/v1/studio/digital-twins/${randomUUID()}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId: randomUUID(), displayName: 'Test Twin' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('consent_revoked');
  });

  it('AC-3 — only an active twin satisfies the T10 precondition (assertActiveForGeneration)', async () => {
    const t = await app();
    const service = t.app.get(DigitalTwinService);
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);

    const beforeProvision = await service.assertActiveForGeneration(tenantId);
    expect(beforeProvision.ok).toBe(false);

    const twinId = randomUUID();
    await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Test Twin' });

    const afterProvision = await service.assertActiveForGeneration(tenantId);
    expect(afterProvision.ok).toBe(true);
  });

  it('AC-4, EX-P5-04a — a suspended twin fails T10\'s precondition; suspension and revocation are distinct, with distinct recovery', async () => {
    const t = await app();
    const service = t.app.get(DigitalTwinService);
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const twinId = randomUUID();
    await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Test Twin' });

    await service.setSuspended(tenantId, { userId: null, type: 'internal' }, twinId, true, null);
    const whileSuspended = await service.assertActiveForGeneration(tenantId);
    expect(whileSuspended.ok).toBe(false);
    expect(whileSuspended.reason).toContain('suspended');

    // Distinct recovery path: suspended -> active (never suspended -> revoked -> active).
    await service.setSuspended(tenantId, { userId: null, type: 'internal' }, twinId, false, null);
    const reactivated = await service.assertActiveForGeneration(tenantId);
    expect(reactivated.ok).toBe(true);
  });

  it('negative — invalid Digital Twin transitions are rejected (revoked is terminal)', async () => {
    const t = await app();
    const service = t.app.get(DigitalTwinService);
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const twinId = randomUUID();
    await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Test Twin' });

    await service.markRevokedByConsent(tenantId, consentId, { userId: null, type: 'internal' }, null);
    await expect(
      service.setSuspended(tenantId, { userId: null, type: 'internal' }, twinId, true, null),
    ).rejects.toThrow(/cannot move from "revoked"/);
  });

  it('AC-1 — provisioning -> failed on a terminal provider error, audited, mapped to provider_unavailable', async () => {
    const t = await app(new MockAvatarProvider({ scenario: 'unavailable' }));
    const { tenantId, consentId, cookieHeader, csrf } = await seedConsent(t);
    const twinId = randomUUID();

    const res = await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Test Twin' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('provider_unavailable');

    const row = await t.admin.query('SELECT status FROM digital_twin WHERE id = $1', [twinId]);
    expect(row.rows[0].status).toBe('failed');

    const audit = await t.admin.query(
      `SELECT action FROM audit_record WHERE subject_id = $1 AND action = 'twin_provisioning_failed'`,
      [twinId],
    );
    expect(audit.rows).toHaveLength(1);

    // Terminal: retrying provisioning does not move a failed twin anywhere.
    const retry = await request(t.server)
      .post(`/api/v1/studio/digital-twins/${twinId}/provision`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ tenantId, consentId, displayName: 'Test Twin' });
    expect(retry.status).toBe(409);
    expect(retry.body.code).toBe('state_transition_not_allowed');
  });
});
