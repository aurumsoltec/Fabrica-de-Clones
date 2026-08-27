import type { TenantTransaction } from './tenant-context';

/**
 * Database-enforced idempotency (P7.05, ADR-0030).
 *
 * "Idempotency is enforced by database constraints, not by application
 * checks... Handlers catch the unique violation and return success"
 * (ADR-0030). Concretely: this INSERTs a placeholder row for `(key,
 * actor_id, route)` *before* running the effect. A concurrent duplicate's
 * INSERT blocks on Postgres's own row lock until the first transaction
 * commits or rolls back — that block is what makes this safe under
 * concurrent delivery, unlike a `SELECT` check followed by an INSERT (the
 * exact race ADR-0030 rejects "check-then-act in application code" for).
 *
 * A caught unique violation aborts the current transaction until a
 * `ROLLBACK` (or `ROLLBACK TO SAVEPOINT`) is issued (Postgres 25P02) — the
 * `SAVEPOINT` here is what lets this function keep running statements on
 * `tx.client` afterwards, since it always operates inside the caller's own
 * open transaction (P2.06's `withTenant`).
 */

const UNIQUE_VIOLATION = '23505';

export class IdempotencyKeyConflictError extends Error {
  constructor(key: string, actorId: string, route: string) {
    super(
      `Idempotency-Key "${key}" was already used by actor "${actorId}" on route "${route}" ` +
        `with a different request body. Reusing a key for a different request is a conflict, ` +
        `not a replay.`,
    );
    this.name = 'IdempotencyKeyConflictError';
  }
}

export interface WithIdempotencyKeyParams {
  key: string;
  actorId: string;
  route: string;
  /** A hash of the request body — detects key reuse against a different request. */
  requestHash: string;
  /** Defaults to `DEFAULT_IDEMPOTENCY_TTL_MS` (AC-4 — a bounded retention horizon). */
  ttlMs?: number;
}

/** No canonical horizon is fixed anywhere in the architecture; this is a sane, overridable default. */
export const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === UNIQUE_VIOLATION
  );
}

/**
 * Run `effect` at most once for `(key, actor_id, route)`.
 *
 * AC-1 — uniqueness is a database constraint (the table's primary key), not a
 * prior read.
 *
 * AC-3 — a repeated invocation returns the original outcome. The caller never
 * sees an error for the duplicate case, only for a genuine conflict (the same
 * key reused for a materially different request).
 */
export async function withIdempotencyKey<T>(
  tx: TenantTransaction,
  params: WithIdempotencyKeyParams,
  effect: () => Promise<T>,
): Promise<T> {
  const ttlMs = params.ttlMs ?? DEFAULT_IDEMPOTENCY_TTL_MS;

  await tx.client.query('SAVEPOINT idempotency_reserve');
  let owner: boolean;
  try {
    await tx.client.query(
      `INSERT INTO idempotency_key (key, actor_id, route, request_hash, expires_at)
       VALUES ($1, $2, $3, $4, now() + ($5 || ' milliseconds')::interval)`,
      [params.key, params.actorId, params.route, params.requestHash, String(ttlMs)],
    );
    owner = true;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Un-abort the transaction: a caught unique violation otherwise poisons
    // every later statement on this connection until rolled back.
    await tx.client.query('ROLLBACK TO SAVEPOINT idempotency_reserve');
    owner = false;
  }

  if (owner) {
    const result = await effect();
    await tx.client.query(
      `UPDATE idempotency_key SET response_snapshot = $4
         WHERE key = $1 AND actor_id = $2 AND route = $3`,
      [params.key, params.actorId, params.route, JSON.stringify(result)],
    );
    return result;
  }

  // A concurrent (or prior) transaction owns this key. Because our own INSERT
  // blocked until it resolved, its row — and, once it committed, the
  // snapshot the UPDATE above writes — is guaranteed visible now.
  const existing = await tx.client.query<{ request_hash: string; response_snapshot: T | null }>(
    `SELECT request_hash, response_snapshot FROM idempotency_key
      WHERE key = $1 AND actor_id = $2 AND route = $3`,
    [params.key, params.actorId, params.route],
  );
  const row = existing.rows[0];
  if (!row) {
    // Unreachable in practice: the unique violation just proved a row exists.
    throw new Error(`idempotency_key row for "${params.key}" vanished after a unique violation`);
  }
  if (row.request_hash !== params.requestHash) {
    throw new IdempotencyKeyConflictError(params.key, params.actorId, params.route);
  }
  return row.response_snapshot as T;
}
