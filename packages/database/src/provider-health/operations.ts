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
  /** P16.05 AC-2 / GATE-HG03 — which balance this row is; `unspecified` for the status-only P15.18 rows. */
  balanceKind: string;
  balanceMicros: bigint | null;
  balanceCurrency: string | null;
  balanceReason: string | null;
  /** P16.05 AC-3 — configured per-provider-per-kind threshold this row was evaluated against. */
  lowBalanceThresholdMicros: bigint | null;
  /** P16.05 AC-3/AC-4 — true when the last sync observed the balance at or below its threshold. */
  depleted: boolean;
  capabilityNote: string;
  createdAt: Date;
}

/** P16.05 AC-2 / GATE-HG03 — the two balance kinds, never summed. `unspecified` is this module's own status-only row, carrying no balance at all. */
export const BALANCE_KINDS = ['unspecified', 'web_studio', 'api'] as const;
export type BalanceKind = (typeof BALANCE_KINDS)[number];

interface SnapshotRowDb {
  id: string;
  provider: string;
  provider_mode: 'mock' | 'live';
  status: string;
  observed_at: Date;
  balance_kind: BalanceKind;
  balance_micros: string | null;
  balance_currency: string | null;
  balance_reason: string | null;
  low_balance_threshold_micros: string | null;
  depleted: boolean;
  capability_note: string;
  created_at: Date;
}

const mapSnapshot = (r: SnapshotRowDb): ProviderSnapshotRow => ({
  id: r.id,
  provider: r.provider,
  providerMode: r.provider_mode,
  status: r.status,
  observedAt: r.observed_at,
  balanceKind: r.balance_kind,
  balanceMicros: r.balance_micros === null ? null : BigInt(r.balance_micros),
  balanceCurrency: r.balance_currency,
  balanceReason: r.balance_reason,
  lowBalanceThresholdMicros: r.low_balance_threshold_micros === null ? null : BigInt(r.low_balance_threshold_micros),
  depleted: r.depleted,
  capabilityNote: r.capability_note,
  createdAt: r.created_at,
});

const BALANCE_REASON = 'provider_does_not_expose_balance_capability';

/**
 * Upserts one status-only snapshot row (`balance_kind = 'unspecified'`) per
 * `PLATFORM_PROVIDERS` entry. Idempotent and cheap (no network call) — safe
 * to run on every boot. `P16.05`'s balance sync writes its own
 * `web_studio`/`api` rows through `upsertProviderBalance` below, never this
 * function — the two never collide because they key on different
 * `balance_kind` values.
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
         (id, provider, balance_kind, provider_mode, status, observed_at, balance_micros, balance_currency, balance_reason, capability_note)
       VALUES ($1, $2, 'unspecified', $3, $4, now(), NULL, NULL, $5, 'provider_mode')
       ON CONFLICT (provider, balance_kind) DO UPDATE SET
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
  const result = await client.query<SnapshotRowDb>('SELECT * FROM provider_operational_snapshot ORDER BY provider, balance_kind');
  return result.rows.map(mapSnapshot);
}

export async function getProviderSnapshot(
  client: PoolClient,
  provider: string,
  balanceKind: BalanceKind = 'unspecified',
): Promise<ProviderSnapshotRow | null> {
  const result = await client.query<SnapshotRowDb>(
    'SELECT * FROM provider_operational_snapshot WHERE provider = $1 AND balance_kind = $2',
    [provider, balanceKind],
  );
  return result.rows[0] ? mapSnapshot(result.rows[0]) : null;
}

export interface UpsertProviderBalanceInput {
  provider: string;
  balanceKind: 'web_studio' | 'api';
  providerMode: 'mock' | 'live';
  balanceMicros: bigint | null;
  balanceCurrency: string | null;
  balanceReason: string | null;
  lowBalanceThresholdMicros: bigint | null;
}

/**
 * `P16.05` AC-2 — the hourly balance sync's own writer, distinct kinds never
 * summed because they never share a row: `(provider, balance_kind)` is the
 * unique key. `depleted` is derived here, at write time, from the threshold
 * already known — never recomputed ad hoc by a reader.
 */
export async function upsertProviderBalance(
  client: PoolClient,
  input: UpsertProviderBalanceInput,
): Promise<ProviderSnapshotRow> {
  const status = input.providerMode === 'mock' ? 'mock' : 'unknown';
  const depleted =
    input.balanceMicros !== null &&
    input.lowBalanceThresholdMicros !== null &&
    input.balanceMicros <= input.lowBalanceThresholdMicros;

  const result = await client.query<SnapshotRowDb>(
    `INSERT INTO provider_operational_snapshot
       (id, provider, balance_kind, provider_mode, status, observed_at, balance_micros, balance_currency, balance_reason, low_balance_threshold_micros, depleted, capability_note)
     VALUES ($1, $2, $3, $4, $5, now(), $6, $7, $8, $9, $10, 'balance_sync')
     ON CONFLICT (provider, balance_kind) DO UPDATE SET
       provider_mode = EXCLUDED.provider_mode,
       status = EXCLUDED.status,
       observed_at = EXCLUDED.observed_at,
       balance_micros = EXCLUDED.balance_micros,
       balance_currency = EXCLUDED.balance_currency,
       balance_reason = EXCLUDED.balance_reason,
       low_balance_threshold_micros = EXCLUDED.low_balance_threshold_micros,
       depleted = EXCLUDED.depleted
     RETURNING *`,
    [
      randomUUID(),
      input.provider,
      input.balanceKind,
      input.providerMode,
      status,
      input.balanceMicros,
      input.balanceCurrency,
      input.balanceReason,
      input.lowBalanceThresholdMicros,
      depleted,
    ],
  );
  return mapSnapshot(result.rows[0]!);
}
