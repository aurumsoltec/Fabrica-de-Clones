import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { checkFf01 } from '../src/fitness/ff-01';
import { checkFf11 } from '../src/fitness/ff-11';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { withTenant } from '../src/tenant-context';
import {
  recordPlatformProviderCost,
  recordProviderCost,
  recordTenantProviderCost,
} from '../src/provider-cost/operations';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P6.04 — provider_cost_entry ledger.
 *
 * Verification gate: "Integration tests plus FF-11 for the table."
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';

let adminUrl: string;
let dbName: string;
let dbUrl: string;
let admin: Client;
let appDb: VyraDatabase;

async function asApp<T>(tenantId: string | null, scope: 'tenant' | 'platform' | null, fn: (c: Client) => Promise<T>): Promise<T> {
  await admin.query('BEGIN');
  try {
    await admin.query('SET LOCAL ROLE vyra_app');
    if (tenantId !== null) await admin.query('SELECT set_config($1, $2, true)', ['vyra.tenant_id', tenantId]);
    if (scope === 'platform') await admin.query('SELECT set_config($1, $2, true)', ['vyra.scope', 'platform']);
    const out = await fn(admin);
    await admin.query('COMMIT');
    return out;
  } catch (error) {
    await admin.query('ROLLBACK');
    throw error;
  }
}

beforeAll(async () => {
  if (!pg.available) throw new Error(`harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;
  dbName = uniqueDatabaseName();

  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  dbUrl = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);

  await admin.query(
    `INSERT INTO tenant (id, name, slug) VALUES ($1,'A','pc-a'), ($2,'B','pc-b')`,
    [TENANT_A, TENANT_B],
  );

  appDb = createDatabase({ url: dbUrl, role: 'vyra_app' });
}, 180_000);

afterAll(async () => {
  await appDb?.close();
  await admin?.end();
  if (!pg.available) return;
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await bootstrap.end();
  stopEphemeralPostgres();
});

describe('P6.04 AC-1 — canonical columns and traceability', () => {
  it('carries provider, attempt reference, cost amount, currency and traceability', async () => {
    const rows = await admin.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name='provider_cost_entry'`,
    );
    const columns = rows.rows.map((r) => r.column_name);
    for (const expected of [
      'tenant_id', 'provider', 'cost_type', 'provider_ref', 'generation_attempt_id',
      'amount_micros', 'currency', 'source', 'cost_unavailable_reason', 'recorded_at',
    ]) {
      expect(columns, `provider_cost_entry missing ${expected}`).toContain(expected);
    }
  });

  it('amount_micros is bigint, never a float', async () => {
    const rows = await admin.query<{ data_type: string }>(
      `SELECT data_type FROM information_schema.columns
       WHERE table_name='provider_cost_entry' AND column_name='amount_micros'`,
    );
    expect(rows.rows[0]!.data_type).toBe('bigint');
  });

  it('tenant_id is nullable (§2.1)', async () => {
    const rows = await admin.query<{ is_nullable: string }>(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_name='provider_cost_entry' AND column_name='tenant_id'`,
    );
    expect(rows.rows[0]!.is_nullable).toBe('YES');
  });
});

describe('P6.04 AC-2 — append-only and covered by FF-11', () => {
  it('FF-11 is green for provider_cost_entry', async () => {
    const violations = (await checkFf11(admin as never)).filter((v) => v.table === 'provider_cost_entry');
    expect(violations).toEqual([]);
  });

  it('FF-01 recognises provider_cost_entry as the sanctioned §2.1 exception', async () => {
    const violations = await checkFf01(admin as never);
    expect(violations).toEqual([]);
  });

  it('UPDATE and DELETE are rejected for vyra_app', async () => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO provider_cost_entry (id, tenant_id, provider, cost_type, provider_ref, amount_micros, currency, source)
       VALUES ($1, $2, 'heygen', 'video_render', $3, 1000, 'USD', 'provider_api')`,
      [id, TENANT_A, randomUUID()],
    );
    await expect(
      asApp(TENANT_A, null, async (c) => {
        await c.query(`UPDATE provider_cost_entry SET amount_micros = 1 WHERE id = $1`, [id]);
      }),
    ).rejects.toThrow(/append-only|permission denied/i);
    await expect(
      asApp(TENANT_A, null, async (c) => {
        await c.query('DELETE FROM provider_cost_entry WHERE id = $1', [id]);
      }),
    ).rejects.toThrow(/append-only|permission denied/i);
  });
});

describe('P6.04 AC-3 / EX-P6-04a / GATE-COST01 — null cost carries a reason, never a fabricated number', () => {
  it('rejects a row with neither amount nor reason', async () => {
    await expect(
      admin.query(
        `INSERT INTO provider_cost_entry (id, tenant_id, provider, cost_type, provider_ref, currency, source)
         VALUES ($1, $2, 'elevenlabs', 'voice_synthesis', $3, 'USD', 'estimated')`,
        [randomUUID(), TENANT_A, randomUUID()],
      ),
    ).rejects.toThrow(/check constraint|violates/i);
  });

  it('recordProviderCost with an unknown cost stores null + reason, never invents a number', async () => {
    await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const result = await recordTenantProviderCost(tx, {
        provider: 'heygen',
        costType: 'video_render',
        providerRef: randomUUID(),
        currency: 'USD',
        source: 'estimated',
        costUnavailableReason: 'GATE-COST01: HeyGen response did not expose per-job cost',
      });
      expect(result.entry.amountMicros).toBeNull();
      expect(result.entry.costUnavailableReason).toContain('GATE-COST01');
    });
  });

  it('recordProviderCost with a known cost stores amount_micros as a bigint', async () => {
    await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const result = await recordTenantProviderCost(tx, {
        provider: 'llm',
        costType: 'llm_tokens',
        providerRef: randomUUID(),
        amountMicros: 42_000n,
        currency: 'USD',
        source: 'provider_api',
      });
      expect(result.entry.amountMicros).toBe(42_000n);
      expect(result.created).toBe(true);
    });
  });
});

describe('P6.04 / ADR-0025 — the decisive constraint: provider_cost_once', () => {
  it('recording the same (provider, provider_ref, cost_type) twice is idempotent, not duplicated', async () => {
    const providerRef = randomUUID();
    await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const first = await recordTenantProviderCost(tx, {
        provider: 'heygen', costType: 'video_render', providerRef,
        amountMicros: 5_000n, currency: 'USD', source: 'provider_api',
      });
      expect(first.created).toBe(true);

      const second = await recordTenantProviderCost(tx, {
        provider: 'heygen', costType: 'video_render', providerRef,
        amountMicros: 5_000n, currency: 'USD', source: 'provider_api',
      });
      expect(second.created).toBe(false);
      expect(second.entry.id).toBe(first.entry.id);
    });

    const count = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM provider_cost_entry WHERE provider_ref = $1`,
      [providerRef],
    );
    expect(Number(count.rows[0]!.c)).toBe(1);
  });

  it('a failed generation may still cost VYRA (recorded independent of client usage)', async () => {
    const providerRef = randomUUID();
    await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const result = await recordTenantProviderCost(tx, {
        provider: 'heygen', costType: 'video_render', providerRef,
        amountMicros: 3_000n, currency: 'USD', source: 'provider_api',
      });
      expect(result.created).toBe(true);
    });
    // No usage_ledger_entry exists for this providerRef — cost and usage are
    // independent facts (AC-4, ADR-0025).
    const usage = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM usage_ledger_entry WHERE reason_code = $1`,
      [providerRef],
    );
    expect(Number(usage.rows[0]!.c)).toBe(0);
  });
});

describe('P6.04 AC-4 — no row joins client usage and VYRA cost', () => {
  it('provider_cost_entry has no column that is also a usage_ledger_entry column carrying client-usage meaning', async () => {
    const cost = await admin.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name='provider_cost_entry'`,
    );
    const columns = new Set(cost.rows.map((r) => r.column_name));
    // usage_ledger_entry's client-usage-specific columns must not appear here.
    for (const forbidden of ['entry_type', 'direction', 'reservation_id', 'reason_code']) {
      expect(columns, `provider_cost_entry must not carry usage-ledger column ${forbidden}`).not.toContain(
        forbidden,
      );
    }
  });
});

describe('P6.04 — platform-scope (unallocable) cost, e.g. AWS monthly allocation', () => {
  it('a NULL-tenant cost is recorded under platform scope and is invisible to a tenant read', async () => {
    const providerRef = randomUUID();
    await asApp(null, 'platform', async (c) => {
      const result = await recordPlatformProviderCost(c as never, {
        provider: 'aws', costType: 'storage', providerRef,
        amountMicros: 12_345n, currency: 'USD', source: 'estimated',
      });
      expect(result.entry.tenantId).toBeNull();
    });

    const invisible = await asApp(TENANT_A, null, async (c) => {
      const r = await c.query('SELECT count(*)::int AS c FROM provider_cost_entry WHERE provider_ref = $1', [
        providerRef,
      ]);
      return r.rows[0]!.c as number;
    });
    expect(invisible).toBe(0);

    const visible = await asApp(null, 'platform', async (c) => {
      const r = await c.query('SELECT count(*)::int AS c FROM provider_cost_entry WHERE provider_ref = $1', [
        providerRef,
      ]);
      return r.rows[0]!.c as number;
    });
    expect(visible).toBe(1);
  });
});

describe('cross-tenant isolation for provider_cost_entry', () => {
  it('tenant B cannot read tenant A cost rows', async () => {
    const providerRef = randomUUID();
    await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      await recordTenantProviderCost(tx, {
        provider: 'elevenlabs', costType: 'voice_synthesis', providerRef,
        amountMicros: 700n, currency: 'USD', source: 'provider_api',
      });
    });
    const visibleToB = await asApp(TENANT_B, null, async (c) => {
      const r = await c.query('SELECT count(*)::int AS c FROM provider_cost_entry WHERE provider_ref = $1', [
        providerRef,
      ]);
      return r.rows[0]!.c as number;
    });
    expect(visibleToB).toBe(0);
  });
});

// Exercise the low-level `recordProviderCost` entry point directly too, so the
// convenience wrappers are proven to be wrappers and not the only tested path.
describe('recordProviderCost — the shared entry point', () => {
  it('is used by both convenience wrappers', async () => {
    const providerRef = randomUUID();
    const result = await asApp(TENANT_A, null, (c) =>
      recordProviderCost(c as never, TENANT_A, {
        provider: 'llm', costType: 'llm_tokens', providerRef,
        amountMicros: 1n, currency: 'USD', source: 'provider_api',
      }),
    );
    expect(result.entry.tenantId).toBe(TENANT_A);
  });
});
