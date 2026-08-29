import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import { seedWorkflowFixture } from './support/fixtures';
import { walkHappyPath } from './support/walkthrough';

/**
 * P16.06 AC-1 — "Every trigger in FR-NT01 routes through
 * `NotificationProvider`: script awaiting approval, video awaiting
 * approval, ..., content published, ...". This covers the three
 * content-item-shaped triggers the happy path actually reaches (T04, T13,
 * T19); `generation_failed` (T12) is an alternate branch exercised
 * separately by the class-5 T12 suite's own fixture shape.
 */

let current: TestApp | null = null;
afterEach(async () => {
  await current?.close();
  current = null;
});
afterAll(() => stopHarness());

async function harness(t: TestApp) {
  const engine = t.app.get(WorkflowEngine);
  const catalog = t.app.get(WorkflowCatalog);
  const fixture = await seedWorkflowFixture(t);
  return { engine, catalog, fixture, admin: t.admin };
}

describe('the happy path notifies the requester at each FR-NT01 content-item trigger', () => {
  it('T04 creates a script_awaiting_approval notification for the requester', async () => {
    current = await bootTestApp();
    const { engine, catalog, fixture, admin } = await harness(current);

    await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');

    const rows = await admin.query(
      "SELECT kind, recipient_ref, status FROM notification WHERE tenant_id = $1 AND kind = 'script_awaiting_approval'",
      [fixture.tenantId],
    );
    expect(rows.rowCount).toBe(1);
    expect(rows.rows[0].recipient_ref).toBe(fixture.portalUserId);
    expect(rows.rows[0].status).toBe('pending');
  });

  it('T13 creates a video_awaiting_approval notification, and T19 a content_published one', async () => {
    current = await bootTestApp();
    const { engine, catalog, fixture, admin } = await harness(current);

    await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');

    const video = await admin.query(
      "SELECT count(*)::int AS c FROM notification WHERE tenant_id = $1 AND kind = 'video_awaiting_approval'",
      [fixture.tenantId],
    );
    expect(video.rows[0].c).toBe(1);

    const published = await admin.query(
      "SELECT count(*)::int AS c FROM notification WHERE tenant_id = $1 AND kind = 'content_published'",
      [fixture.tenantId],
    );
    expect(published.rows[0].c).toBe(1);

    // Exactly one notification per trigger — the happy path visits T04/T13/T19
    // once each, so a fourth-and-beyond row would mean a trigger fired twice.
    const total = await admin.query('SELECT count(*)::int AS c FROM notification WHERE tenant_id = $1', [fixture.tenantId]);
    expect(total.rows[0].c).toBe(3);
  });
});
