/**
 * FF-07 — "All consumption is derived from the ledger."
 * fitness-functions.md FF-07 · usage-ledger.md §1 · ADR-0018 · P6.08
 *
 * "Verifies: no stored mutable balance is authoritative.
 *  How: (a) `grep -rEn "remaining_minutes|remainingMinutes\s*=" apps packages`
 *  finds no assignment outside a clearly named cache projection;
 *  (b) the unique index `usage_commit_once` exists;
 *  (c) property test: for random sequences of reserve/commit/release/
 *  adjustment, the ledger fold equals the independently computed
 *  expectation."
 *
 * Parts (a) and (b) are structural/static — they need no database — so they
 * live here as a pure analysis library, driven against seeded fixture trees
 * by `test/architecture/ff-07.test.mjs`, exactly as FF-04's `lib/graph.mjs`
 * is. Part (c) is `packages/database/test/ledger-fold.test.ts`, run by
 * `pnpm test` — a property test needs no filesystem scan.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', 'coverage', '.git', 'build']);

function walk(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SOURCE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

/**
 * The names a mutable, authoritative balance would be spelled — in either
 * TypeScript/JavaScript camelCase or SQL/migration snake_case (FR-UC05 names
 * `remaining_minutes` explicitly; `remaining_seconds` is the same mistake in
 * this schema's unit).
 */
const BALANCE_NAMES = [
  'remaining_minutes', 'remainingMinutes',
  'remaining_seconds', 'remainingSeconds',
];

/** An assignment: the name followed by `=` (not `==`, `=>` or `:`). */
const ASSIGNMENT = new RegExp(
  `\\b(?:${BALANCE_NAMES.join('|')})\\b\\s*=(?![=>])`,
);

/**
 * The one sanctioned escape hatch (usage-ledger.md §1: "A cached projection
 * may exist for dashboards but is never authoritative"). A line claiming the
 * exemption must say so explicitly, on the same line, so grep-for-violations
 * and grep-for-exemptions never disagree about which line is which.
 */
const CACHE_PROJECTION_MARKER = /FF-07:\s*cache projection/i;

/**
 * (a) — no assignment to a mutable-balance-shaped name outside an explicitly
 * marked cache projection.
 */
export function scanForMutableBalanceAssignment(root, areas = ['apps', 'packages']) {
  const violations = [];
  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = relative(root, file);
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        if (!ASSIGNMENT.test(line)) return;
        if (CACHE_PROJECTION_MARKER.test(line)) return;
        violations.push({
          rule: 'mutable-balance-assignment',
          file: rel,
          line: idx + 1,
          message:
            `${rel}:${idx + 1} assigns a mutable balance-shaped field ` +
            `("${line.trim()}") — FR-UC05 forbids a stored remaining-capacity ` +
            `column/variable as authoritative; balance must be a fold over the ` +
            `ledger (usage-ledger.md §1). Mark a genuine dashboard cache with ` +
            `"FF-07: cache projection" on the same line if the ledger truly ` +
            `remains the source and the value is recomputable.`,
        });
      });
    }
  }
  return violations;
}

/**
 * (b) — the decisive constraint (ADR-0018) exists in the migrations that
 * define the live schema.
 */
export function checkCommitUniqueIndexExists(
  root,
  migrationsDir = join('packages', 'database', 'migrations'),
) {
  const dir = join(root, migrationsDir);
  if (!existsSync(dir)) {
    return [{
      rule: 'missing-commit-unique-index',
      message: `${migrationsDir} does not exist — usage_commit_once cannot be present`,
    }];
  }
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql'));
  const combined = files.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  const hasIndex = /CREATE\s+UNIQUE\s+INDEX\s+usage_commit_once/i.test(combined);
  if (!hasIndex) {
    return [{
      rule: 'missing-commit-unique-index',
      message:
        'no migration creates the usage_commit_once unique index (ADR-0018) — ' +
        'a duplicate commit for the same generation attempt would not be ' +
        'structurally impossible',
    }];
  }
  return [];
}

/** Run every FF-07 static check. */
export function checkLedgerAuthority(root) {
  return [
    ...scanForMutableBalanceAssignment(root),
    ...checkCommitUniqueIndexExists(root),
  ];
}
