import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '../tenant-context';
import type { UsageEntryDirection, UsageEntryType, UsageReservationStatus } from '../schema/usage';

/**
 * Reserve, commit, release and adjustment — `usage-ledger.md` §4, §4.1, §5
 * (P6.03).
 *
 * Every operation here is idempotent **by construction**: each catches the
 * specific unique-index violation its key produces and returns the existing
 * effect rather than surfacing an error (ADR-0030). None of them ever
 * UPDATEs or DELETEs a `usage_ledger_entry` row — the table has no such
 * grant (P6.01) — so a "correction" is only ever a new `adjustment` entry
 * (AC-6).
 *
 * Out of scope here (P6.03 "Out of scope"): calling these from the T08/T11/
 * T12/T22 transitions, which is P8.05. These are the operations transitions
 * will call, not the transitions themselves.
 */

export interface UsageLedgerEntryRow {
  id: string;
  tenantId: string;
  cycleId: string;
  entryType: UsageEntryType;
  seconds: number;
  direction: UsageEntryDirection;
  generationAttemptId: string | null;
  reservationId: string | null;
  idempotencyKey: string | null;
  reasonCode: string;
  createdAt: Date;
  createdBy: string;
}

export interface UsageReservationRow {
  id: string;
  tenantId: string;
  cycleId: string;
  contentItemId: string;
  seconds: number;
  status: UsageReservationStatus;
  idempotencyKey: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Thrown when an operation would reverse a commit (AC-2 — commit is final). */
export class UsageCommitIsFinalError extends Error {
  constructor(public readonly reservationId: string) {
    super(
      `usage_reservation ${reservationId} is already committed; a commit is final ` +
        `and no operation reverses it (usage-ledger.md §4, ADR-0034).`,
    );
    this.name = 'UsageCommitIsFinalError';
  }
}

// ── row mapping ──────────────────────────────────────────────────────────

interface EntryRowDb {
  id: string;
  tenant_id: string;
  cycle_id: string;
  entry_type: UsageEntryType;
  seconds: number;
  direction: UsageEntryDirection;
  generation_attempt_id: string | null;
  reservation_id: string | null;
  idempotency_key: string | null;
  reason_code: string;
  created_at: Date;
  created_by: string;
}

interface ReservationRowDb {
  id: string;
  tenant_id: string;
  cycle_id: string;
  content_item_id: string;
  seconds: number;
  status: UsageReservationStatus;
  idempotency_key: string | null;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const mapEntry = (r: EntryRowDb): UsageLedgerEntryRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  cycleId: r.cycle_id,
  entryType: r.entry_type,
  seconds: r.seconds,
  direction: r.direction,
  generationAttemptId: r.generation_attempt_id,
  reservationId: r.reservation_id,
  idempotencyKey: r.idempotency_key,
  reasonCode: r.reason_code,
  createdAt: r.created_at,
  createdBy: r.created_by,
});

const mapReservation = (r: ReservationRowDb): UsageReservationRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  cycleId: r.cycle_id,
  contentItemId: r.content_item_id,
  seconds: r.seconds,
  status: r.status,
  idempotencyKey: r.idempotency_key,
  expiresAt: r.expires_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

// ── reserve (T08) ────────────────────────────────────────────────────────

export interface ReserveUsageInput {
  cycleId: string;
  contentItemId: string;
  estimatedDurationSeconds: number;
  /** FR-UC08 — configuration, read from `plan.minimum_billable_seconds`. */
  minimumBillableSeconds: number;
  /** T08 sha256(scriptVersionId+voiceCloneId+params) representability. */
  idempotencyKey?: string;
  expiresAt?: Date;
  reasonCode?: string;
  createdBy: string;
}

export interface ReserveUsageResult {
  reservation: UsageReservationRow;
  /** `false` when a concurrent/repeat call observed an existing reservation (AC-4). */
  created: boolean;
}

/**
 * T08 — before any billable provider call.
 *
 * `usage-ledger.md` §4: amount is `max(estimatedDurationSeconds,
 * minimumBillableSeconds)`. AC-4 (P6.02): the `ON CONFLICT` targets the
 * partial unique index directly, so the loser of a race observes the
 * winner's row instead of the request failing.
 */
export async function reserveUsage(
  tx: TenantTransaction,
  input: ReserveUsageInput,
): Promise<ReserveUsageResult> {
  const seconds = Math.max(input.estimatedDurationSeconds, input.minimumBillableSeconds);
  const reservationId = randomUUID();

  const insert = await tx.client.query<ReservationRowDb>(
    `INSERT INTO usage_reservation
       (id, tenant_id, cycle_id, content_item_id, seconds, status, idempotency_key, expires_at)
     VALUES ($1, $2, $3, $4, $5, 'held', $6, $7)
     ON CONFLICT (tenant_id, content_item_id) WHERE status = 'held' DO NOTHING
     RETURNING *`,
    [
      reservationId,
      tx.tenantId,
      input.cycleId,
      input.contentItemId,
      seconds,
      input.idempotencyKey ?? null,
      input.expiresAt ?? null,
    ],
  );

  if (insert.rowCount === 1) {
    const reservation = mapReservation(insert.rows[0]!);
    await tx.client.query(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, reservation_id, reason_code, created_by)
       VALUES ($1, $2, $3, 'reserve', $4, 'debit', $5, $6, $7)`,
      [
        randomUUID(),
        tx.tenantId,
        input.cycleId,
        seconds,
        reservation.id,
        input.reasonCode ?? 'capacity_reserved',
        input.createdBy,
      ],
    );
    return { reservation, created: true };
  }

  // AC-4 — the loser observes the existing held reservation.
  const existing = await tx.client.query<ReservationRowDb>(
    `SELECT * FROM usage_reservation
      WHERE tenant_id = $1 AND content_item_id = $2 AND status = 'held'`,
    [tx.tenantId, input.contentItemId],
  );
  const row = existing.rows[0];
  if (!row) {
    // Vanishingly unlikely (the reservation would have to be released between
    // the conflicting INSERT and this SELECT), but fail loudly rather than
    // fabricate a result.
    throw new Error(
      `reserveUsage: conflict observed for content item ${input.contentItemId} but no held reservation found`,
    );
  }
  return { reservation: mapReservation(row), created: false };
}

// ── commit (T11) ─────────────────────────────────────────────────────────

export interface CommitUsageInput {
  reservationId: string;
  generationAttemptId: string;
  cycleId: string;
  producedDurationSeconds: number;
  minimumBillableSeconds: number;
  reasonCode?: string;
  createdBy: string;
}

export interface CommitUsageResult {
  entry: UsageLedgerEntryRow;
  /** `false` when this call observed an already-committed attempt (idempotent). */
  created: boolean;
}

/**
 * T11 — the provider reports a completed billable generation. Ingestion is
 * *not* a precondition (ADR-0034): nothing about ingestion is checked or
 * called here.
 *
 * §4.1 — reserve→commit is not a transfer: the reservation is released
 * (`reservation_settled`) and the commit is written as two entries in the
 * same transaction.
 *
 * The unique index `usage_commit_once` is the actual guarantee (AC-2 of
 * P6.09's "double-charge impossible"); the pre-check below is a fast path
 * that avoids needlessly touching the reservation on a retry, not the
 * enforcement mechanism itself.
 */
export async function commitUsage(
  tx: TenantTransaction,
  input: CommitUsageInput,
): Promise<CommitUsageResult> {
  const existing = await tx.client.query<EntryRowDb>(
    `SELECT * FROM usage_ledger_entry
      WHERE tenant_id = $1 AND generation_attempt_id = $2 AND entry_type = 'commit'`,
    [tx.tenantId, input.generationAttemptId],
  );
  if (existing.rowCount && existing.rowCount > 0) {
    return { entry: mapEntry(existing.rows[0]!), created: false };
  }

  const seconds = Math.max(input.producedDurationSeconds, input.minimumBillableSeconds);

  const settle = await tx.client.query<ReservationRowDb>(
    `UPDATE usage_reservation SET status = 'committed', updated_at = now()
      WHERE id = $1 AND tenant_id = $2 AND status = 'held'
      RETURNING *`,
    [input.reservationId, tx.tenantId],
  );
  if (settle.rowCount === 1) {
    const reservation = mapReservation(settle.rows[0]!);
    await tx.client.query(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reservation_id, reason_code, created_by)
       VALUES ($1, $2, $3, 'release', $4, 'credit', $5, $6, 'reservation_settled', $7)`,
      [
        randomUUID(), tx.tenantId, input.cycleId, reservation.seconds,
        input.generationAttemptId, reservation.id, input.createdBy,
      ],
    );
  }
  // If the reservation was not `held` (already committed/released, or a
  // reservation was never made for this attempt), the commit still proceeds:
  // the unique index on generation_attempt_id is the actual guard, not the
  // reservation's presence.

  // usage-ledger.md §4 — "constraint violation ⇒ already committed ⇒ treat
  // as success (idempotent)". `ON CONFLICT ... DO NOTHING` targets the
  // partial unique index directly (ADR-0030): a concurrent racer's commit
  // never raises an exception here, which matters inside a transaction —
  // catching a *thrown* unique-violation would otherwise leave the
  // transaction aborted for every statement that follows it.
  const insert = await tx.client.query<EntryRowDb>(
    `INSERT INTO usage_ledger_entry
       (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reason_code, created_by)
     VALUES ($1, $2, $3, 'commit', $4, 'debit', $5, $6, $7)
     ON CONFLICT (tenant_id, generation_attempt_id) WHERE entry_type = 'commit' DO NOTHING
     RETURNING *`,
    [
      randomUUID(), tx.tenantId, input.cycleId, seconds,
      input.generationAttemptId, input.reasonCode ?? 'render_completed', input.createdBy,
    ],
  );
  if (insert.rowCount === 1) {
    return { entry: mapEntry(insert.rows[0]!), created: true };
  }

  // A concurrent racer won between the pre-check above and this insert.
  const winner = await tx.client.query<EntryRowDb>(
    `SELECT * FROM usage_ledger_entry
      WHERE tenant_id = $1 AND generation_attempt_id = $2 AND entry_type = 'commit'`,
    [tx.tenantId, input.generationAttemptId],
  );
  const row = winner.rows[0];
  if (!row) {
    throw new Error(
      `commitUsage: conflict observed for attempt ${input.generationAttemptId} but no commit row found`,
    );
  }
  return { entry: mapEntry(row), created: false };
}

// ── release (T12, T21, T22, expiry) ─────────────────────────────────────

export interface ReleaseUsageInput {
  reservationId: string;
  cycleId: string;
  /** e.g. `provider_timeout`, `cancelled`, `blocked`, `expired`. */
  reasonCode: string;
  generationAttemptId?: string;
  createdBy: string;
}

export interface ReleaseUsageResult {
  /** `null` when this call observed an already-released reservation (idempotent no-op). */
  entry: UsageLedgerEntryRow | null;
  reservation: UsageReservationRow;
}

/**
 * T12 (provider terminal failure, no completed generation), T21 (cancel),
 * T22 (block), or reservation expiry.
 *
 * AC-3 — releases only a `held` reservation. AC-2 — a `committed`
 * reservation cannot be released (`UsageCommitIsFinalError`); releasing an
 * already-`released` reservation is a no-op (`usage-ledger.md` §4).
 */
export async function releaseUsage(
  tx: TenantTransaction,
  input: ReleaseUsageInput,
): Promise<ReleaseUsageResult> {
  const settle = await tx.client.query<ReservationRowDb>(
    `UPDATE usage_reservation SET status = 'released', updated_at = now()
      WHERE id = $1 AND tenant_id = $2 AND status = 'held'
      RETURNING *`,
    [input.reservationId, tx.tenantId],
  );

  if (settle.rowCount === 1) {
    const reservation = mapReservation(settle.rows[0]!);
    const entry = await tx.client.query<EntryRowDb>(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reservation_id, reason_code, created_by)
       VALUES ($1, $2, $3, 'release', $4, 'credit', $5, $6, $7, $8)
       RETURNING *`,
      [
        randomUUID(), tx.tenantId, input.cycleId, reservation.seconds,
        input.generationAttemptId ?? null, reservation.id, input.reasonCode, input.createdBy,
      ],
    );
    return { entry: mapEntry(entry.rows[0]!), reservation };
  }

  const current = await tx.client.query<ReservationRowDb>(
    `SELECT * FROM usage_reservation WHERE id = $1 AND tenant_id = $2`,
    [input.reservationId, tx.tenantId],
  );
  const row = current.rows[0];
  if (!row) throw new Error(`releaseUsage: reservation ${input.reservationId} not found`);

  const reservation = mapReservation(row);
  if (reservation.status === 'released') {
    return { entry: null, reservation }; // idempotent no-op (usage-ledger.md §4)
  }
  // status === 'committed' — AC-2: no operation reverses a commit.
  throw new UsageCommitIsFinalError(reservation.id);
}

// ── adjustment (manual operator credit/debit) ───────────────────────────

export interface AdjustUsageInput {
  cycleId: string;
  seconds: number;
  direction: UsageEntryDirection;
  reasonCode: string;
  /** usage-ledger.md §5 — required; enforced uniquely per tenant. */
  idempotencyKey: string;
  createdBy: string;
}

export interface AdjustUsageResult {
  entry: UsageLedgerEntryRow;
  created: boolean;
}

/**
 * Manual operator credit/debit. AC-6 — the *only* mechanism for correcting a
 * past entry; it appends a new row and never edits one (structurally
 * guaranteed: this module contains no UPDATE/DELETE against
 * `usage_ledger_entry`, and the grant does not exist — P6.01).
 *
 * Authorization (`ADMIN` actor) is the caller's responsibility; this
 * function's job is the ledger write, not the authorization check.
 */
export async function adjustUsage(
  tx: TenantTransaction,
  input: AdjustUsageInput,
): Promise<AdjustUsageResult> {
  if (!(input.seconds > 0)) {
    throw new RangeError('adjustUsage: seconds must be a positive magnitude (usage-ledger.md §3)');
  }

  // `ON CONFLICT ... DO NOTHING` (see commitUsage's comment): a repeated
  // Idempotency-Key never raises inside the transaction.
  const insert = await tx.client.query<EntryRowDb>(
    `INSERT INTO usage_ledger_entry
       (id, tenant_id, cycle_id, entry_type, seconds, direction, idempotency_key, reason_code, created_by)
     VALUES ($1, $2, $3, 'adjustment', $4, $5, $6, $7, $8)
     ON CONFLICT (tenant_id, idempotency_key)
       WHERE entry_type = 'adjustment' AND idempotency_key IS NOT NULL DO NOTHING
     RETURNING *`,
    [
      randomUUID(), tx.tenantId, input.cycleId, input.seconds,
      input.direction, input.idempotencyKey, input.reasonCode, input.createdBy,
    ],
  );
  if (insert.rowCount === 1) {
    return { entry: mapEntry(insert.rows[0]!), created: true };
  }

  const existing = await tx.client.query<EntryRowDb>(
    `SELECT * FROM usage_ledger_entry
      WHERE tenant_id = $1 AND idempotency_key = $2 AND entry_type = 'adjustment'`,
    [tx.tenantId, input.idempotencyKey],
  );
  const row = existing.rows[0];
  if (!row) {
    throw new Error(
      `adjustUsage: conflict observed for idempotency key ${input.idempotencyKey} but no row found`,
    );
  }
  return { entry: mapEntry(row), created: false };
}

// ── read (P15.17/P15.19 — GET /control/usage) ───────────────────────────────

export interface ListLedgerEntriesOptions {
  cycleId?: string;
  cursor?: string;
  limit?: number;
}

export interface LedgerEntryPage {
  entries: UsageLedgerEntryRow[];
  nextCursor: string | null;
}

/**
 * FF-11 read-only view over `usage_ledger_entry` (append-only; no UPDATE/
 * DELETE grant exists — see this module's own doc comment). Cursor is
 * `(created_at, id)`, matching the pattern `content-repositories.ts` already
 * uses for the same reason (stable under concurrent inserts, no offset).
 */
export async function listLedgerEntries(
  tx: TenantTransaction,
  options: ListLedgerEntriesOptions = {},
): Promise<LedgerEntryPage> {
  const limit = options.limit ?? 50;
  const conditions = ['tenant_id = $1'];
  const values: unknown[] = [tx.tenantId];
  if (options.cycleId) {
    values.push(options.cycleId);
    conditions.push(`cycle_id = $${values.length}`);
  }
  if (options.cursor) {
    const decoded = Buffer.from(options.cursor, 'base64url').toString('utf8');
    const [createdAt, id] = decoded.split('|');
    values.push(createdAt, id);
    conditions.push(`(created_at, id) < ($${values.length - 1}, $${values.length})`);
  }
  values.push(limit + 1);

  const result = await tx.client.query<EntryRowDb>(
    `SELECT * FROM usage_ledger_entry WHERE ${conditions.join(' AND ')}
     ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
    values,
  );
  const rows = result.rows.slice(0, limit).map(mapEntry);
  const hasMore = result.rows.length > limit;
  const last = rows[rows.length - 1];
  const nextCursor =
    hasMore && last ? Buffer.from(`${last.createdAt.toISOString()}|${last.id}`).toString('base64url') : null;
  return { entries: rows, nextCursor };
}
