import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

/**
 * `provider_operational_snapshot` operations — ADR-0036, P15.18.
 *
 * `refreshProviderSnapshots` is the only writer, called once at process
 * boot (`apps/api/src/main.ts`), never from the `GET /control/provider-
 * health`/`provider-balance` request handlers themselves — those read the
 * stored row only, so opening the screen never makes a call to a provider
 * (`performance.md`/FF-16's same principle, applied here).
 *
 * `status` is derived from `PROVIDER_MODE` (`packages/config`, an
 * already-real, already-loaded signal): `'mock'` in a fixture-only
 * deployment, `'unknown'` in a live deployment, because no per-vendor
 * health-check capability exists in `packages/providers` yet — this is a
 * disclosed, genuine limit, not a fabricated `'healthy'`. `balance*` stays
 * `null` + `balanceReason` for every provider for the same reason: none of
 * the five adapters expose a balance figure.
 */

export const PLATFORM_PROVIDERS = ['heygen', 'elevenlabs', 'deepseek', 'openai', 'meta', 'tiktok'] as const;
export type PlatformProvider = (typeof PLATFORM_PROVIDERS)[number];

export interface ProviderSnapshotRow {
  id: string;
  provider: string;
  providerMode: 'mock' | 'live';
  status: string;
  observedAt: Date;
  balanceMicros: bigint | null;
  balanceCurrency: string | null;
  balanceReason: string | null;
  capabilityNote: string;
  createdAt: Date;
}

interface SnapshotRowDb {
  id: string;
  provider: string;
  provider_mode: 'mock' | 'live';
  status: string;
  observed_at: Date;
  balance_micros: string | null;
  balance_currency: string | null;
  balance_reason: string | null;
  capability_note: string;
  created_at: Date;
}

const mapSnapshot = (r: SnapshotRowDb): ProviderSnapshotRow => ({
  id: r.id,
  provider: r.provider,
  providerMode: r.provider_mode,
  status: r.status,
  observedAt: r.observed_at,
  balanceMicros: r.balance_micros === null ? null : BigInt(r.balance_micros),
  balanceCurrency: r.balance_currency,
  balanceReason: r.balance_reason,
  capabilityNote: r.capability_note,
  createdAt: r.created_at,
});

const BALANCE_REASON = 'provider_does_not_expose_balance_capability';

/**
 * Upserts one snapshot row per `PLATFORM_PROVIDERS` entry. Idempotent and
 * cheap (no network call) — safe to run on every boot.
 */
export async function refreshProviderSnapshots(
  client: PoolClient,
  providerMode: 'mock' | 'live',
): Promise<ProviderSnapshotRow[]> {
  const status = providerMode === 'mock' ? 'mock' : 'unknown';
  const rows: ProviderSnapshotRow[] = [];
  for (const provider of PLATFORM_PROVIDERS) {
    const result = await client.query<SnapshotRowDb>(
      `INSERT INTO provider_operational_snapshot
         (id, provider, provider_mode, status, observed_at, balance_micros, balance_currency, balance_reason, capability_note)
       VALUES ($1, $2, $3, $4, now(), NULL, NULL, $5, 'provider_mode')
       ON CONFLICT (provider) DO UPDATE SET
         provider_mode = EXCLUDED.provider_mode,
         status = EXCLUDED.status,
         observed_at = EXCLUDED.observed_at,
         balance_reason = EXCLUDED.balance_reason
       RETURNING *`,
      [randomUUID(), provider, providerMode, status, BALANCE_REASON],
    );
    rows.push(mapSnapshot(result.rows[0]!));
  }
  return rows;
}

/** `plan`-style platform read: no tenant scoping (database-schema.md §2). */
export async function listProviderSnapshots(client: PoolClient): Promise<ProviderSnapshotRow[]> {
  const result = await client.query<SnapshotRowDb>('SELECT * FROM provider_operational_snapshot ORDER BY provider');
  return result.rows.map(mapSnapshot);
}

export async function getProviderSnapshot(client: PoolClient, provider: string): Promise<ProviderSnapshotRow | null> {
  const result = await client.query<SnapshotRowDb>(
    'SELECT * FROM provider_operational_snapshot WHERE provider = $1',
    [provider],
  );
  return result.rows[0] ? mapSnapshot(result.rows[0]) : null;
}
