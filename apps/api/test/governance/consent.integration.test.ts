import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { ConsentService } from '../../src/modules/governance/application/consent.service';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';

/**
 * P5.01 — consent aggregate with versioning and scope.
 * P5.02 — identity owner distinct from portal user.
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

function cookiesFrom(res: request.Response): { cookieHeader: string; csrf: string } {
  const cookies = res.headers['set-cookie'] as unknown as string[];
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  const csrfMatch = /vyra_csrf=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_csrf=')) ?? '');
  if (!csrfMatch) throw new Error('no vyra_csrf cookie');
  return { cookieHeader, csrf: csrfMatch[1]! };
}

async function opsManagerSession(t: TestApp) {
  const user = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
  const login = await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
  return { ...cookiesFrom(login), userId: user.id };
}

describe('POST /api/v1/studio/identity-owners, POST /api/v1/studio/consents (P5.01, P5.02)', () => {
  it('P5.02 AC-1 — identity_owner exists as its own entity, distinct from the portal user', async () => {
    const t = await app();
    const ops = await opsManagerSession(t);
    const portal = await t.seedPortalUser();

    const res = await request(t.server)
      .post('/api/v1/studio/identity-owners')
      .set('Cookie', ops.cookieHeader)
      .set('X-CSRF-Token', ops.csrf)
      .send({ tenantId: portal.tenantId, fullName: 'Jane Doe', contactRef: 'jane@example.test' });

    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe(portal.id); // AC-2 — not collapsed into the portal user
    const row = await t.admin.query('SELECT full_name FROM identity_owner WHERE id = $1', [res.body.id]);
    expect(row.rows[0].full_name).toBe('Jane Doe');
  });

  it('AC-1, AC-2 — grant records scope/prohibited uses/validity/version; a second grant creates a new version, never mutates the first', async () => {
    const t = await app();
    const ops = await opsManagerSession(t);
    const portal = await t.seedPortalUser();

    const owner = await request(t.server)
      .post('/api/v1/studio/identity-owners')
      .set('Cookie', ops.cookieHeader)
      .set('X-CSRF-Token', ops.csrf)
      .send({ tenantId: portal.tenantId, fullName: 'Jane Doe' });

    const grant1 = await request(t.server)
      .post('/api/v1/studio/consents')
      .set('Cookie', ops.cookieHeader)
      .set('X-CSRF-Token', ops.csrf)
      .send({
        tenantId: portal.tenantId,
        identityOwnerId: owner.body.id,
        scope: { allowedUses: ['marketing_video'] },
        prohibitedUses: { prohibitedUses: ['political_content'] },
        evidenceRef: 'evidence-1',
      });
    expect(grant1.status).toBe(201);
    expect(grant1.body.consentVersion).toBe(1);

    const grant2 = await request(t.server)
      .post('/api/v1/studio/consents')
      .set('Cookie', ops.cookieHeader)
      .set('X-CSRF-Token', ops.csrf)
      .send({
        tenantId: portal.tenantId,
        identityOwnerId: owner.body.id,
        scope: { allowedUses: ['marketing_video', 'social_post'] },
        evidenceRef: 'evidence-2',
      });
    expect(grant2.status).toBe(201);
    expect(grant2.body.consentVersion).toBe(2);
    expect(grant2.body.id).not.toBe(grant1.body.id); // a new row, not a mutation

    // AC-2 — the first version's own fields were never rewritten.
    const firstRow = await t.admin.query('SELECT scope, evidence_ref FROM consent WHERE id = $1', [grant1.body.id]);
    expect(firstRow.rows[0].evidence_ref).toBe('evidence-1');
    expect(firstRow.rows[0].scope).toEqual({ allowedUses: ['marketing_video'] });
  });

  it('AC-3 — the active consent version at any instant is derivable', async () => {
    const t = await app();
    const service = t.app.get(ConsentService);
    const tenantId = (await t.seedPortalUser()).tenantId!;
    const opsUser = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const owner = await service.createIdentityOwner(tenantId, { userId: opsUser.id, type: 'internal' }, { fullName: 'X', contactRef: null }, null);

    const consent = await service.grant(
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

    const status = await service.getStatus(tenantId, consent.id);
    expect(status?.active).toBe(true);
    expect(status?.inactiveReason).toBeNull();
  });

  it('AC-5, EX-P5-01a — an expired validity window makes consent inactive without an explicit revocation', async () => {
    const t = await app();
    const service = t.app.get(ConsentService);
    const tenantId = (await t.seedPortalUser()).tenantId!;
    const opsUser = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const owner = await service.createIdentityOwner(tenantId, { userId: opsUser.id, type: 'internal' }, { fullName: 'X', contactRef: null }, null);

    const past = new Date(Date.now() - 1000 * 60 * 60 * 24 * 2);
    const yesterday = new Date(Date.now() - 1000 * 60 * 60 * 24);
    const consent = await service.grant(
      tenantId,
      { userId: opsUser.id, type: 'internal' },
      {
        identityOwnerId: owner.id,
        scope: { allowedUses: ['marketing_video'] },
        prohibitedUses: [],
        evidenceRef: 'e1',
        validFrom: past,
        validUntil: yesterday,
        grantedBy: opsUser.id,
      },
      null,
    );

    const status = await service.getStatus(tenantId, consent.id);
    expect(status?.active).toBe(false);
    expect(status?.inactiveReason).toBe('expired');
    // Never revoked explicitly.
    const row = await t.admin.query('SELECT revoked_at FROM consent WHERE id = $1', [consent.id]);
    expect(row.rows[0].revoked_at).toBeNull();
  });

  it('AC-4 — consent is tenant-scoped and RLS-protected; not visible cross-tenant', async () => {
    const t = await app();
    const service = t.app.get(ConsentService);
    const tenantA = (await t.seedPortalUser()).tenantId!;
    const tenantB = (await t.seedPortalUser()).tenantId!;
    const opsUser = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const owner = await service.createIdentityOwner(tenantA, { userId: opsUser.id, type: 'internal' }, { fullName: 'X', contactRef: null }, null);
    const consent = await service.grant(
      tenantA,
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

    const fromB = await service.findById(tenantB, consent.id);
    expect(fromB).toBeNull(); // FF-01/RLS: invisible from a different tenant context
  });

  it('negative — consent versioned fields are immutable at the database (a direct UPDATE is rejected)', async () => {
    const t = await app();
    const service = t.app.get(ConsentService);
    const tenantId = (await t.seedPortalUser()).tenantId!;
    const opsUser = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const owner = await service.createIdentityOwner(tenantId, { userId: opsUser.id, type: 'internal' }, { fullName: 'X', contactRef: null }, null);
    const consent = await service.grant(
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

    await t.admin.query('BEGIN');
    await t.admin.query('SET LOCAL ROLE vyra_app');
    await t.admin.query(`SELECT set_config('vyra.tenant_id', $1, true)`, [tenantId]);
    await expect(
      t.admin.query(`UPDATE consent SET scope = '{"allowedUses":["x"]}' WHERE id = $1`, [consent.id]),
    ).rejects.toThrow(/immutable/);
    await t.admin.query('ROLLBACK');
  });
});

describe('POST /api/v1/consents/{id}/revoke — portal, identity-owner-only (P5.02 AC-3, EX-P5-02a)', () => {
  it('the real identity owner can revoke their own consent', async () => {
    const t = await app();
    const ops = await opsManagerSession(t);
    const portal = await t.seedPortalUser();

    const owner = await request(t.server)
      .post('/api/v1/studio/identity-owners')
      .set('Cookie', ops.cookieHeader)
      .set('X-CSRF-Token', ops.csrf)
      .send({ tenantId: portal.tenantId, fullName: 'Jane Doe' });
    const consent = await request(t.server)
      .post('/api/v1/studio/consents')
      .set('Cookie', ops.cookieHeader)
      .set('X-CSRF-Token', ops.csrf)
      .send({
        tenantId: portal.tenantId,
        identityOwnerId: owner.body.id,
        scope: { allowedUses: ['marketing_video'] },
        evidenceRef: 'e1',
      });

    await t.grantIdentityOwner(portal.tenantId!, portal.id);
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: portal.email, password: portal.password });
    const { cookieHeader, csrf } = cookiesFrom(login);

    const res = await request(t.server)
      .post(`/api/v1/consents/${consent.body.id}/revoke`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ reason: 'no longer consenting' });

    expect(res.status).toBe(200);
    expect(res.body.revokedAt).not.toBeNull();
  });

  it('EX-P5-02a — a portal user who is not the identity owner is denied', async () => {
    const t = await app();
    const ops = await opsManagerSession(t);
    const portal = await t.seedPortalUser();

    const owner = await request(t.server)
      .post('/api/v1/studio/identity-owners')
      .set('Cookie', ops.cookieHeader)
      .set('X-CSRF-Token', ops.csrf)
      .send({ tenantId: portal.tenantId, fullName: 'Jane Doe' });
    const consent = await request(t.server)
      .post('/api/v1/studio/consents')
      .set('Cookie', ops.cookieHeader)
      .set('X-CSRF-Token', ops.csrf)
      .send({
        tenantId: portal.tenantId,
        identityOwnerId: owner.body.id,
        scope: { allowedUses: ['marketing_video'] },
        evidenceRef: 'e1',
      });

    // portal is NOT granted identity_owner rights.
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: portal.email, password: portal.password });
    const { cookieHeader, csrf } = cookiesFrom(login);

    const res = await request(t.server)
      .post(`/api/v1/consents/${consent.body.id}/revoke`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf)
      .send({ reason: 'attempted revoke' });

    expect(res.status).toBe(403);
    const row = await t.admin.query('SELECT revoked_at FROM consent WHERE id = $1', [consent.body.id]);
    expect(row.rows[0].revoked_at).toBeNull(); // not revoked
  });
});
