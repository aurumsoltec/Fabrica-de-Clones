import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { MOCK_PORTS } from '@vyra/providers';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import { blockItemsForDepletedBalance, syncHeyGenBalances } from '../../src/modules/workflow/application/balance-sync';
import { seedWorkflowFixture } from './support/fixtures';
import { walkHappyPath } from './support/walkthrough';

/**
 * P16.05 verification gate — "Integration coverage of the loop against the
 * provider mock, including the depleted-balance path to T22."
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
  return { engine, catalog, fixture, admin: t.admin, db: t.database };
}

const THRESHOLDS = {
  webStudioLowBalanceThresholdMicros: 10_000_000n,
  apiLowBalanceThresholdMicros: 10_000_000n,
};

describe('AC-1/AC-2 — the hourly sync records distinct, never-summed balance kinds', () => {
  it('a healthy balance is recorded and not depleted', async () => {
    current = await bootTestApp();
    const { db } = await harness(current);
    const reader = MOCK_PORTS.balance();

    const outcomes = await syncHeyGenBalances(db, reader, THRESHOLDS, 'mock', 'Vyra/Test');

    expect(outcomes).toHaveLength(2);
    expect(outcomes.find((o) => o.kind === 'web_studio')?.depleted).toBe(false);
    expect(outcomes.find((o) => o.kind === 'api')?.depleted).toBe(false);
  });

  it('a balance at or below the threshold is recorded as depleted', async () => {
    current = await bootTestApp();
    const { db } = await harness(current);
    const reader = MOCK_PORTS.balance({
      balances: [
        { kind: 'web_studio', amountMicros: '0', currency: 'USD' },
        { kind: 'api', amountMicros: '50000000', currency: 'USD' },
      ],
    });

    const outcomes = await syncHeyGenBalances(db, reader, THRESHOLDS, 'mock', 'Vyra/Test');

    expect(outcomes.find((o) => o.kind === 'web_studio')?.depleted).toBe(true);
    expect(outcomes.find((o) => o.kind === 'api')?.depleted).toBe(false);
  });
});

describe('EX-P16-04 — a depleted balance moves affected items to BLOCKED via T22, not repeated failure', () => {
  it('an item in RENDERING is blocked, notified, and never resubmitted', async () => {
    current = await bootTestApp();
    const { engine, catalog, fixture, admin, db } = await harness(current);

    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');
    expect(item.state).toBe('RENDERING');

    const result = await blockItemsForDepletedBalance(db, engine, catalog);

    expect(result.blockedItemIds).toContain(item.id);

    const row = await admin.query('SELECT state, blocked_reason_code FROM content_item WHERE id = $1', [item.id]);
    expect(row.rows[0].state).toBe('BLOCKED');
    expect(row.rows[0].blocked_reason_code).toBe('provider_balance_depleted');

    const notified = await admin.query(
      `SELECT recipient_ref FROM notification WHERE tenant_id = $1 AND kind = 'low_provider_balance'`,
      [fixture.tenantId],
    );
    expect(notified.rowCount).toBe(1);
    expect(notified.rows[0].recipient_ref).toBe(fixture.portalUserId);

    // Repeat trigger (T22's own idempotency key) — calling again must not
    // double-block or double-notify.
    await blockItemsForDepletedBalance(db, engine, catalog);
    const notifiedAgain = await admin.query(
      `SELECT count(*)::int AS c FROM notification WHERE tenant_id = $1 AND kind = 'low_provider_balance'`,
      [fixture.tenantId],
    );
    expect(notifiedAgain.rows[0].c).toBe(1);
  });

  it('an item not in RENDER_QUEUED/RENDERING is left untouched', async () => {
    current = await bootTestApp();
    const { engine, catalog, fixture, admin, db } = await harness(current);

    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    expect(item.state).toBe('SCRIPT_REVIEW');

    const result = await blockItemsForDepletedBalance(db, engine, catalog);
    expect(result.blockedItemIds).not.toContain(item.id);

    const row = await admin.query('SELECT state FROM content_item WHERE id = $1', [item.id]);
    expect(row.rows[0].state).toBe('SCRIPT_REVIEW');
  });
});
