import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import type { TenantTransaction } from '../src/tenant-context';
import {
  runReconciliationOnce,
  type ReconciliationItem,
  type ReconciliationSource,
} from '../src/reconciliation';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P7.07 verification gate — integration tests covering the missing-webhook
 * and crash-recovery paths (EX-P7-07a).
 *
 * No provider-pending domain table exists yet (P11), so these drive the
 * harness against a synthetic in-memory `ReconciliationSource` — exactly the
 * shape a real one (render/ingestion reconciler, P11) will implement against
 * `generation_attempt`. `withTenant` still opens a real transaction per call,
 * proving the harness's actual DB-facing behaviour, not just its control flow.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

let adminUrl: string;
let dbName: string;
let admin: Client;
let db: VyraDatabase;

beforeAll(async () => {
  if (!pg.available) throw new Error(`harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;
  dbName = uniqueDatabaseName();

  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  const dbUrl = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);

  db = createDatabase({ url: dbUrl, role: 'vyra_app' });
}, 180_000);

afterAll(async () => {
  await db?.close();
  await admin?.end();
  if (!pg.available) return;
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await bootstrap.end();
  stopEphemeralPostgres();
});

interface FixtureItem extends ReconciliationItem {
  /**
   * What the PROVIDER reports when polled. Distinct from whether *our*
   * system has recorded the item as resolved yet (`resolvedInOurSystem`) —
   * a provider can be "completed" while our own record is still pending
   * exactly because the webhook that would have told us never arrived.
   */
  providerStatus: 'pending' | 'completed';
}

/**
 * A synthetic provider-pending set. `poll` inspects `providerStatus`; `submit`
 * is a spy that must NEVER be called by a correct reconciler (AC-2).
 */
class FixtureSource implements ReconciliationSource<FixtureItem> {
  submitCalls: string[] = [];
  pollCalls: string[] = [];
  throwOnPollFor = new Set<string>();
  private resolvedInOurSystem = new Set<string>();

  constructor(private items: FixtureItem[]) {}

  async findPending(_tx: TenantTransaction, limit: number): Promise<FixtureItem[]> {
    return this.items.filter((i) => !this.resolvedInOurSystem.has(i.id)).slice(0, limit);
  }

  /** Simulates the real port's "poll, never resubmit" contract (AC-2). */
  async reconcileOne(_tx: TenantTransaction, item: FixtureItem) {
    if (this.throwOnPollFor.has(item.id)) {
      throw new Error(`simulated crash polling ${item.id}`);
    }
    this.pollCalls.push(item.id);
    const live = this.items.find((i) => i.id === item.id)!;
    if (live.providerStatus === 'completed') {
      this.resolvedInOurSystem.add(item.id);
      return 'resolved' as const;
    }
    return 'still-pending' as const;
  }

  /** Never called by `runReconciliationOnce` — exists only so a test can assert that. */
  submit(item: FixtureItem): void {
    this.submitCalls.push(item.id);
  }
}

describe('EX-P7-07a — a job whose webhook never arrived is resolved by polling', () => {
  it('reconciliation resolves the item via poll, without resubmitting', async () => {
    const item: FixtureItem = {
      id: randomUUID(),
      providerJobRef: 'provider-job-1',
      lastCheckedAt: new Date(Date.now() - 60_000),
      providerStatus: 'completed', // the provider finished; only the webhook was lost
    };
    const source = new FixtureSource([item]);

    const result = await runReconciliationOnce(db, source);

    expect(result.resolved).toBe(1);
    expect(result.stillPending).toBe(0);
    expect(source.pollCalls).toEqual([item.id]);
    expect(source.submitCalls).toEqual([]); // AC-2 — never resubmitted
  });

  it('an item the provider has not finished yet stays pending, still without resubmission', async () => {
    const item: FixtureItem = {
      id: randomUUID(),
      providerJobRef: 'provider-job-2',
      lastCheckedAt: new Date(),
      providerStatus: 'pending',
    };
    const source = new FixtureSource([item]);

    const result = await runReconciliationOnce(db, source);

    expect(result.resolved).toBe(0);
    expect(result.stillPending).toBe(1);
    expect(source.submitCalls).toEqual([]);
  });
});

describe('AC-3 — crash recovery re-enters reconciliation rather than restarting the operation', () => {
  it('a pass that throws for one item leaves it pending; the next pass resolves it exactly once', async () => {
    const itemId = randomUUID();
    const item: FixtureItem = {
      id: itemId,
      providerJobRef: 'provider-job-3',
      lastCheckedAt: new Date(),
      providerStatus: 'completed',
    };
    const source = new FixtureSource([item]);
    source.throwOnPollFor.add(itemId); // simulate the crash

    const first = await runReconciliationOnce(db, source);
    expect(first.resolved).toBe(0);
    expect(first.stillPending).toBe(1); // the throw is absorbed, not propagated

    source.throwOnPollFor.delete(itemId); // "restart": the next pass tries again
    const second = await runReconciliationOnce(db, source);
    expect(second.resolved).toBe(1);

    // Resolved exactly once across both passes — not restarted, not duplicated.
    expect(source.pollCalls).toEqual([itemId]);
    expect(source.submitCalls).toEqual([]);
  });

  it('one item throwing does not abort the rest of the batch', async () => {
    const stuckId = randomUUID();
    const items: FixtureItem[] = [
      { id: stuckId, providerJobRef: 'p-a', lastCheckedAt: new Date(), providerStatus: 'completed' },
      { id: randomUUID(), providerJobRef: 'p-b', lastCheckedAt: new Date(), providerStatus: 'completed' },
      { id: randomUUID(), providerJobRef: 'p-c', lastCheckedAt: new Date(), providerStatus: 'completed' },
    ];
    const source = new FixtureSource(items);
    source.throwOnPollFor.add(stuckId);

    const result = await runReconciliationOnce(db, source);

    expect(result.checked).toBe(3);
    expect(result.resolved).toBe(2);
    expect(result.stillPending).toBe(1);
  });
});

describe('AC-4 — stuck-item count and loop lag are observable', () => {
  it('an item pending past the threshold counts as stuck, and lag reflects the oldest pending item', async () => {
    const stale: FixtureItem = {
      id: randomUUID(), providerJobRef: 'p-stale',
      lastCheckedAt: new Date(Date.now() - 120_000), providerStatus: 'pending',
    };
    const fresh: FixtureItem = {
      id: randomUUID(), providerJobRef: 'p-fresh',
      lastCheckedAt: new Date(Date.now() - 1_000), providerStatus: 'pending',
    };
    const source = new FixtureSource([stale, fresh]);

    const result = await runReconciliationOnce(db, source, { stuckAfterMs: 60_000 });

    expect(result.stuckCount).toBe(1);
    expect(result.lagMs).not.toBeNull();
    expect(result.lagMs!).toBeGreaterThanOrEqual(120_000 - 2_000);
  });

  it('reports null lag when nothing is pending', async () => {
    const source = new FixtureSource([]);
    const result = await runReconciliationOnce(db, source);
    expect(result.lagMs).toBeNull();
  });
});

describe('AC-1 — bounded: a pass examines at most `limit` items', () => {
  it('respects the limit option', async () => {
    const items: FixtureItem[] = Array.from({ length: 10 }, () => ({
      id: randomUUID(),
      providerJobRef: randomUUID(),
      lastCheckedAt: new Date(),
      providerStatus: 'pending' as const,
    }));
    const source = new FixtureSource(items);

    const result = await runReconciliationOnce(db, source, { limit: 3 });
    expect(result.checked).toBe(3);
  });
});
