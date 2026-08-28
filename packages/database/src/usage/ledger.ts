/**
 * Pure ledger fold — `usage-ledger.md` §1 (P6.01, P6.08 / FF-07).
 *
 * This is the same arithmetic `src/usage/balance.ts` runs as SQL against a
 * real database, expressed as a pure function so it can be:
 *
 *  1. property-tested against independently tracked expectations without a
 *     database (FF-07 part (c), `fitness-functions.md`);
 *  2. read by anyone auditing "what does remaining capacity mean" without
 *     reading SQL.
 *
 * It never becomes the source of truth itself — the database fold in
 * `balance.ts` is what a caller actually uses. This module exists so the
 * *rule* the SQL implements is independently checkable.
 *
 * "Held reservations are subtracted from `usage_reservation`... not from the
 * ledger — release entries already neutralise settled reservations, so
 * counting both would double-subtract" (`usage-ledger.md` §1) — that is why
 * `reserve` and `release` entries do not appear in this arithmetic at all;
 * only `commit` and `adjustment` entries do, plus the live held reservations
 * passed in separately.
 */

export type LedgerEntryType = 'reserve' | 'commit' | 'release' | 'adjustment';
export type LedgerEntryDirection = 'debit' | 'credit';

export interface FoldableLedgerEntry {
  entryType: LedgerEntryType;
  /** Always a positive magnitude (`usage-ledger.md` §3). */
  seconds: number;
  direction: LedgerEntryDirection;
}

export interface UsageBalanceInput {
  entitlementSeconds: number;
  ledgerEntries: readonly FoldableLedgerEntry[];
  /** Seconds of every reservation currently `status = 'held'` for this cycle. */
  heldReservationSeconds: readonly number[];
}

/**
 * The fold: entitlement minus committed consumption, plus credit
 * adjustments, minus debit adjustments, minus live held reservations.
 *
 * "The production query filters on `direction` rather than assuming a sign"
 * (`usage-ledger.md` §1) — this function does the same: an adjustment's
 * effect on the balance is read from `direction`, never inferred from
 * `entryType` alone.
 */
export function foldUsageBalance(input: UsageBalanceInput): number {
  let committed = 0;
  let adjustmentCredit = 0;
  let adjustmentDebit = 0;

  for (const entry of input.ledgerEntries) {
    if (entry.entryType === 'commit') {
      committed += entry.seconds;
    } else if (entry.entryType === 'adjustment') {
      if (entry.direction === 'credit') adjustmentCredit += entry.seconds;
      else adjustmentDebit += entry.seconds;
    }
    // 'reserve' and 'release' entries are audit trail only (see module doc).
  }

  const held = input.heldReservationSeconds.reduce((sum, s) => sum + s, 0);

  return input.entitlementSeconds - committed + adjustmentCredit - adjustmentDebit - held;
}
