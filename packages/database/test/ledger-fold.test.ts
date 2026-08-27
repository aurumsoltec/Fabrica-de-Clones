import { describe, expect, it } from 'vitest';
import { foldUsageBalance, type FoldableLedgerEntry } from '../src/usage/ledger';

/**
 * FF-07 part (c) — `fitness-functions.md`: "property test: for random
 * sequences of reserve/commit/release/adjustment, the ledger fold equals the
 * independently computed expectation."
 *
 * No database is needed: `foldUsageBalance` is pure (P6.08 AC-2 — a
 * derivation stays recomputable). The "independent expectation" here is a
 * running accumulator updated incrementally as each simulated event happens,
 * which is a genuinely different code path from the batch fold that
 * recomputes the balance from the recorded history afterward — the property
 * under test is that live incremental tracking and after-the-fact
 * recomputation from the ledger never disagree.
 */

// mulberry32 — small, dependency-free, seedable PRNG so a failing seed is
// reproducible without adding fast-check or another property-testing library.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimReservation {
  id: number;
  seconds: number;
}

function simulate(seed: number, steps: number) {
  const rand = mulberry32(seed);
  const ENTITLEMENT = 100_000;

  let expected = ENTITLEMENT;
  const ledgerEntries: FoldableLedgerEntry[] = [];
  const held: SimReservation[] = [];
  let nextId = 1;

  for (let i = 0; i < steps; i += 1) {
    const roll = rand();
    const seconds = 1 + Math.floor(rand() * 120);

    if (roll < 0.35 || held.length === 0) {
      // reserve
      held.push({ id: nextId, seconds });
      nextId += 1;
      expected -= seconds;
      ledgerEntries.push({ entryType: 'reserve', seconds, direction: 'debit' });
    } else if (roll < 0.65) {
      // commit — settles a held reservation via release(settled) + commit,
      // exactly as usage-ledger.md §4.1 describes.
      const idx = Math.floor(rand() * held.length);
      const reservation = held.splice(idx, 1)[0]!;
      expected += reservation.seconds; // the reserve's debit is cancelled...
      const committedSeconds = 1 + Math.floor(rand() * 120);
      expected -= committedSeconds; // ...and the commit's own debit applies.
      ledgerEntries.push({ entryType: 'release', seconds: reservation.seconds, direction: 'credit' });
      ledgerEntries.push({ entryType: 'commit', seconds: committedSeconds, direction: 'debit' });
    } else if (roll < 0.85) {
      // release without commit (provider failure / cancel / block / expiry)
      const idx = Math.floor(rand() * held.length);
      const reservation = held.splice(idx, 1)[0]!;
      expected += reservation.seconds;
      ledgerEntries.push({ entryType: 'release', seconds: reservation.seconds, direction: 'credit' });
    } else {
      // adjustment — credit or debit, chosen independently of history.
      const direction = rand() < 0.5 ? 'credit' : 'debit';
      expected += direction === 'credit' ? seconds : -seconds;
      ledgerEntries.push({ entryType: 'adjustment', seconds, direction });
    }
  }

  const recomputed = foldUsageBalance({
    entitlementSeconds: ENTITLEMENT,
    ledgerEntries,
    heldReservationSeconds: held.map((r) => r.seconds),
  });

  return { expected, recomputed, eventCount: ledgerEntries.length, heldCount: held.length };
}

describe('FF-07 (c) — ledger fold matches independently tracked expectation', () => {
  it.each(Array.from({ length: 200 }, (_, i) => i))(
    'seed %i: 50-event random reserve/commit/release/adjustment sequence',
    (seed) => {
      const { expected, recomputed } = simulate(seed, 50);
      expect(recomputed, `seed ${seed} diverged`).toBe(expected);
    },
  );

  it('the empty ledger returns exactly the entitlement', () => {
    expect(
      foldUsageBalance({ entitlementSeconds: 900, ledgerEntries: [], heldReservationSeconds: [] }),
    ).toBe(900);
  });

  it('reserve and release entries never affect the fold directly (only commit/adjustment do)', () => {
    const entries: FoldableLedgerEntry[] = [
      { entryType: 'reserve', seconds: 500, direction: 'debit' },
      { entryType: 'release', seconds: 500, direction: 'credit' },
    ];
    expect(
      foldUsageBalance({ entitlementSeconds: 900, ledgerEntries: entries, heldReservationSeconds: [] }),
    ).toBe(900);
  });

  it('three commits reduce the balance by exactly their sum, regardless of approval', () => {
    const entries: FoldableLedgerEntry[] = [
      { entryType: 'commit', seconds: 60, direction: 'debit' },
      { entryType: 'commit', seconds: 60, direction: 'debit' },
      { entryType: 'commit', seconds: 60, direction: 'debit' },
    ];
    expect(
      foldUsageBalance({ entitlementSeconds: 900, ledgerEntries: entries, heldReservationSeconds: [] }),
    ).toBe(720);
  });

  it('a held reservation is subtracted once, not doubled with a ledger reserve entry', () => {
    const entries: FoldableLedgerEntry[] = [
      { entryType: 'reserve', seconds: 60, direction: 'debit' },
    ];
    expect(
      foldUsageBalance({ entitlementSeconds: 900, ledgerEntries: entries, heldReservationSeconds: [60] }),
    ).toBe(840);
  });
});
