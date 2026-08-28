import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { TenantTransaction } from '../tenant-context';
import type { ProviderCostSource } from '../schema/provider-cost';

/**
 * `provider_cost_entry` operations — `provider-cost-ledger.md` (P6.04).
 *
 * Deliberately separate from `../usage/operations.ts`: no function here
 * writes a `usage_ledger_entry` row, and no usage operation writes here.
 * Client usage and VYRA provider cost never share a row (module 19
 * invariant, ADR-0025).
 */

export interface ProviderCostEntryRow {
  id: string;
  tenantId: string | null;
  provider: string;
  costType: string;
  providerRef: string;
  generationAttemptId: string | null;
  amountMicros: bigint | null;
  currency: string;
  source: ProviderCostSource;
  costUnavailableReason: string | null;
  recordedAt: Date;
}

interface CostRowDb {
  id: string;
  tenant_id: string | null;
  provider: string;
  cost_type: string;
  provider_ref: string;
  generation_attempt_id: string | null;
  amount_micros: string | null;
  currency: string;
  source: ProviderCostSource;
  cost_unavailable_reason: string | null;
  recorded_at: Date;
}

const mapCost = (r: CostRowDb): ProviderCostEntryRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  provider: r.provider,
  costType: r.cost_type,
  providerRef: r.provider_ref,
  generationAttemptId: r.generation_attempt_id,
  amountMicros: r.amount_micros === null ? null : BigInt(r.amount_micros),
  currency: r.currency,
  source: r.source,
  costUnavailableReason: r.cost_unavailable_reason,
  recordedAt: r.recorded_at,
});

/**
 * A known cost: `amountMicros` is required and `costUnavailableReason` must
 * be absent — GATE-COST01 forbids a value with no basis, and this shape
 * forbids the opposite mistake (a reason alongside a number, which would be
 * ambiguous about which one is authoritative).
 */
export interface KnownProviderCostInput {
  provider: string;
  costType: string;
  providerRef: string;
  generationAttemptId?: string;
  amountMicros: bigint;
  currency: string;
  source: ProviderCostSource;
}

/**
 * An unknown cost (GATE-COST01): the provider does not expose a per-job
 * figure. `costUnavailableReason` is required — the gap is recorded, never
 * invented (AC-3, EX-P6-04a).
 */
export interface UnknownProviderCostInput {
  provider: string;
  costType: string;
  providerRef: string;
  generationAttemptId?: string;
  currency: string;
  source: ProviderCostSource;
  costUnavailableReason: string;
}

export type RecordProviderCostInput = KnownProviderCostInput | UnknownProviderCostInput;

export interface RecordProviderCostResult {
  entry: ProviderCostEntryRow;
  /** `false` when this call observed an existing entry for the same key (idempotent). */
  created: boolean;
}

/**
 * Record a cost entry for `tenantId` (or platform-scope, `tenantId: null`).
 *
 * Takes a raw client plus an explicit tenant id rather than only
 * `TenantTransaction`, because a cost is legitimately unallocable
 * (`tenantId: null`, database-schema.md §2.1) — a case `TenantTransaction`
 * cannot express since it always carries a concrete tenant id. Callers with
 * a `TenantTransaction` in hand should pass `tx.client` and `tx.tenantId`;
 * `recordTenantProviderCost` below is the convenience wrapper for that case.
 */
export async function recordProviderCost(
  client: PoolClient,
  tenantId: string | null,
  input: RecordProviderCostInput,
): Promise<RecordProviderCostResult> {
  const amountMicros = 'amountMicros' in input ? input.amountMicros : null;
  const costUnavailableReason = 'costUnavailableReason' in input ? input.costUnavailableReason : null;

  // `ON CONFLICT ... DO NOTHING` targets `provider_cost_once` directly
  // (ADR-0025) rather than catching a thrown unique violation: a caught
  // exception would otherwise leave the surrounding transaction aborted for
  // every statement that follows it (Postgres error semantics), which a
  // caller composing this inside a larger transaction cannot recover from.
  const insert = await client.query<CostRowDb>(
    `INSERT INTO provider_cost_entry
       (id, tenant_id, provider, cost_type, provider_ref, generation_attempt_id,
        amount_micros, currency, source, cost_unavailable_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (provider, provider_ref, cost_type) DO NOTHING
     RETURNING *`,
    [
      randomUUID(), tenantId, input.provider, input.costType, input.providerRef,
      input.generationAttemptId ?? null, amountMicros?.toString() ?? null,
      input.currency, input.source, costUnavailableReason,
    ],
  );
  if (insert.rowCount === 1) {
    return { entry: mapCost(insert.rows[0]!), created: true };
  }

  const existing = await client.query<CostRowDb>(
    `SELECT * FROM provider_cost_entry WHERE provider = $1 AND provider_ref = $2 AND cost_type = $3`,
    [input.provider, input.providerRef, input.costType],
  );
  const row = existing.rows[0];
  if (!row) {
    throw new Error(
      `recordProviderCost: conflict observed for ${input.provider}/${input.providerRef}/${input.costType} but no row found`,
    );
  }
  return { entry: mapCost(row), created: false };
}

/** Convenience wrapper for a tenant-attributable cost inside a `TenantTransaction`. */
export async function recordTenantProviderCost(
  tx: TenantTransaction,
  input: RecordProviderCostInput,
): Promise<RecordProviderCostResult> {
  return recordProviderCost(tx.client, tx.tenantId, input);
}

/**
 * Convenience wrapper for a platform-level, unallocable cost (e.g. the AWS
 * monthly allocation job). Requires `vyra.scope = 'platform'` to already be
 * set on `client` (§2.1) — this function does not set it itself, so the
 * caller's authorization check (already-passed, per §2.1) is visible at the
 * call site rather than hidden inside this helper.
 */
export async function recordPlatformProviderCost(
  client: PoolClient,
  input: RecordProviderCostInput,
): Promise<RecordProviderCostResult> {
  return recordProviderCost(client, null, input);
}

export interface ListProviderCostsOptions {
  /** Omitted = every tenant's costs plus platform-level (unallocable) ones — the Control administration view (api-contracts.md §5). */
  tenantId?: string;
  cursor?: string;
  limit?: number;
}

export interface ProviderCostPage {
  entries: ProviderCostEntryRow[];
  nextCursor: string | null;
}

/**
 * Read-only view over `provider_cost_entry` for `GET /control/provider-costs`
 * (ADMIN). Requires `vyra.scope = 'platform'` already set on `client` (§2.1)
 * — same precondition `recordPlatformProviderCost` documents — because a
 * cross-tenant read of a nullable-tenant_id table needs that scope widened.
 */
export async function listProviderCosts(
  client: PoolClient,
  options: ListProviderCostsOptions = {},
): Promise<ProviderCostPage> {
  const limit = options.limit ?? 50;
  const conditions: string[] = [];
  const values: unknown[] = [];
  if (options.tenantId) {
    values.push(options.tenantId);
    conditions.push(`tenant_id = $${values.length}`);
  }
  if (options.cursor) {
    const decoded = Buffer.from(options.cursor, 'base64url').toString('utf8');
    const [recordedAt, id] = decoded.split('|');
    values.push(recordedAt, id);
    conditions.push(`(recorded_at, id) < ($${values.length - 1}, $${values.length})`);
  }
  values.push(limit + 1);
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const result = await client.query<CostRowDb>(
    `SELECT * FROM provider_cost_entry ${where}
     ORDER BY recorded_at DESC, id DESC LIMIT $${values.length}`,
    values,
  );
  const rows = result.rows.slice(0, limit).map(mapCost);
  const hasMore = result.rows.length > limit;
  const last = rows[rows.length - 1];
  const nextCursor =
    hasMore && last ? Buffer.from(`${last.recordedAt.toISOString()}|${last.id}`).toString('base64url') : null;
  return { entries: rows, nextCursor };
}
