import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { DigitalIdentityService } from '../../src/modules/digital-identity/application/digital-identity.service';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';

/**
 * P5.03 — digital identity composition with element versioning.
 * `digital-identity` has no HTTP surface (none of this epic's ACs require
 * one; see digital-identity.module.ts), so the application service is
 * exercised directly through the booted app's real DI container against
 * real PostgreSQL — the same production code path an HTTP handler would use.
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

describe('digital-identity — element versioning (P5.03)', () => {
  it('AC-1 — each element is versioned independently', async () => {
    const t = await app();
    const service = t.app.get(DigitalIdentityService);
    const tenantId = (await t.seedPortalUser()).tenantId!;

    const visual = await service.setElementVersion(tenantId, 'visual', { look: 'a' });
    const voice = await service.setElementVersion(tenantId, 'voice', { tone: 'a' });

    expect(visual.versionNumber).toBe(1);
    expect(voice.versionNumber).toBe(1);
    expect(visual.element).toBe('visual');
    expect(voice.element).toBe('voice');
  });

  it('AC-3 — superseding an element version never rewrites or deletes the prior one', async () => {
    const t = await app();
    const service = t.app.get(DigitalIdentityService);
    const tenantId = (await t.seedPortalUser()).tenantId!;

    const v1 = await service.setElementVersion(tenantId, 'brand', { rule: 'v1' });
    await new Promise((r) => setTimeout(r, 5));
    const v2 = await service.setElementVersion(tenantId, 'brand', { rule: 'v2' });

    expect(v2.versionNumber).toBe(2);

    const row = await t.admin.query('SELECT payload, active_to FROM identity_version WHERE id = $1', [v1.id]);
    expect(row.rows[0].payload).toEqual({ rule: 'v1' }); // never rewritten
    expect(row.rows[0].active_to).not.toBeNull(); // closed, not deleted

    const still = await t.admin.query('SELECT count(*)::int AS c FROM identity_version WHERE id = $1', [v1.id]);
    expect(still.rows[0].c).toBe(1); // never deleted
  });

  it('AC-4 — the composite identity resolves to a coherent set of active element versions', async () => {
    const t = await app();
    const service = t.app.get(DigitalIdentityService);
    const tenantId = (await t.seedPortalUser()).tenantId!;

    await service.setElementVersion(tenantId, 'visual', { a: 1 });
    await service.setElementVersion(tenantId, 'voice', { b: 1 });
    await new Promise((r) => setTimeout(r, 5));
    await service.setElementVersion(tenantId, 'visual', { a: 2 }); // supersedes

    const active = await service.getActiveVersions(tenantId);
    const byElement = Object.fromEntries(active.map((v) => [v.element, v])) as Record<
      string,
      (typeof active)[number]
    >;
    expect(active).toHaveLength(2);
    expect(byElement.visual?.payload).toEqual({ a: 2 });
    expect(byElement.voice?.payload).toEqual({ b: 1 });
  });

  it('AC-2, EX-P5-03a — a script\'s provenance names the version that actually produced it', async () => {
    const t = await app();
    const service = t.app.get(DigitalIdentityService);
    const tenantId = (await t.seedPortalUser()).tenantId!;

    const v1 = await service.setElementVersion(tenantId, 'brand', { rule: 'old' });
    const atV1 = new Date();
    await new Promise((r) => setTimeout(r, 20));
    await service.setElementVersion(tenantId, 'brand', { rule: 'new' });

    const provenance = await service.getVersionActiveAt(tenantId, 'brand', atV1);
    expect(provenance?.id).toBe(v1.id);
    expect(provenance?.payload).toEqual({ rule: 'old' });
  });

  it('negative — identity element overlap is rejected at the database (EXCLUDE constraint), not only in application code', async () => {
    const t = await app();
    const tenantId = (await t.seedPortalUser()).tenantId!;

    await t.admin.query('BEGIN');
    await t.admin.query('SET LOCAL ROLE vyra_app');
    await t.admin.query(`SELECT set_config('vyra.tenant_id', $1, true)`, [tenantId]);
    const diId = crypto.randomUUID();
    await t.admin.query('INSERT INTO digital_identity (id, tenant_id) VALUES ($1, $2)', [diId, tenantId]);
    await t.admin.query(
      `INSERT INTO identity_version (id, tenant_id, digital_identity_id, element, version_number, payload, active_from)
       VALUES ($1, $2, $3, 'visual', 1, '{}', now())`,
      [crypto.randomUUID(), tenantId, diId],
    );
    await expect(
      t.admin.query(
        `INSERT INTO identity_version (id, tenant_id, digital_identity_id, element, version_number, payload, active_from)
         VALUES ($1, $2, $3, 'visual', 2, '{}', now())`,
        [crypto.randomUUID(), tenantId, diId],
      ),
    ).rejects.toThrow(/exclusion constraint/);
    await t.admin.query('ROLLBACK');
  });

  it('tenancy — a digital identity is not visible cross-tenant', async () => {
    const t = await app();
    const service = t.app.get(DigitalIdentityService);
    const tenantA = (await t.seedPortalUser()).tenantId!;
    const tenantB = (await t.seedPortalUser()).tenantId!;

    await service.setElementVersion(tenantA, 'visual', { a: 1 });
    const activeForB = await service.getActiveVersions(tenantB);
    expect(activeForB).toEqual([]);
  });
});
