/**
 * P6.08 — verification gate: "FF-07 green on the clean tree and red on a
 * seeded mutable balance."
 *
 * EX-P6-05 / CASE 5 (P6.09 AC): "GIVEN code reading a mutable balance column
 * as authoritative, WHEN CI runs, THEN FF-07 fails." Every case below seeds a
 * concrete violation into a throwaway repository and asserts FF-07 turns red
 * for that specific reason — a check that has never been observed failing is
 * not a check (same discipline as ff-04.test.mjs).
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import {
  checkLedgerAuthority,
  checkCommitUniqueIndexExists,
  scanForMutableBalanceAssignment,
} from '../../scripts/fitness/lib/ledger-authority.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

/** A throwaway repository with the minimum shape checkLedgerAuthority scans. */
function seedRepo({ sourceFiles = {}, migrations = { include: true } } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff07-'));
  temporary.push(root);

  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }

  if (migrations.include) {
    const dir = join(root, 'packages', 'database', 'migrations');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, '0001_usage_ledger.sql'),
      migrations.sql ??
        `CREATE TABLE usage_ledger_entry (id uuid PRIMARY KEY);\n` +
          `CREATE UNIQUE INDEX usage_commit_once ON usage_ledger_entry (tenant_id, generation_attempt_id) WHERE entry_type = 'commit';\n`,
    );
  }

  return root;
}

describe('FF-07 is green on the real repository', () => {
  it('reports zero violations on this repo\'s clean tree', () => {
    expect(checkLedgerAuthority(REAL_ROOT)).toEqual([]);
  });
});

describe('EX-P6-05 / CASE 5 — a seeded mutable balance turns FF-07 red', () => {
  it('camelCase assignment: `remainingMinutes = ...`', () => {
    const root = seedRepo({
      sourceFiles: {
        'packages/usage/src/balance.ts': `
export class UsageTracker {
  remainingMinutes = 30;
  consume(n) { this.remainingMinutes = this.remainingMinutes - n; }
}
`,
      },
    });
    const violations = checkLedgerAuthority(root);
    const rules = violations.map((v) => v.rule);
    expect(rules).toContain('mutable-balance-assignment');
    const hit = violations.find((v) => v.rule === 'mutable-balance-assignment');
    expect(hit.file).toContain('balance.ts');
  });

  it('snake_case assignment (a column name leaking into application code): `remaining_minutes = ...`', () => {
    const root = seedRepo({
      sourceFiles: {
        'apps/api/src/modules/usage/guard.ts': `
function checkEntitlement(row) {
  row.remaining_minutes = row.remaining_minutes - 1;
  return row.remaining_minutes > 0;
}
`,
      },
    });
    const violations = scanForMutableBalanceAssignment(root);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0].message).toMatch(/FR-UC05/);
  });

  it('remainingSeconds assignment is caught too (same mistake, this schema\'s unit)', () => {
    const root = seedRepo({
      sourceFiles: {
        'packages/usage/src/cache.ts': `let remainingSeconds = 3600;\nfunction spend(n) { remainingSeconds = remainingSeconds - n; }\n`,
      },
    });
    expect(scanForMutableBalanceAssignment(root).length).toBeGreaterThan(0);
  });

  it('a READ of the name (no assignment) does not trigger a violation', () => {
    const root = seedRepo({
      sourceFiles: {
        'packages/usage/src/display.ts': `
function format(balance) {
  return \`\${balance.remainingMinutes} minutes left\`;
}
`,
      },
    });
    expect(scanForMutableBalanceAssignment(root)).toEqual([]);
  });

  it('a marked cache projection is exempt (usage-ledger.md §1)', () => {
    const root = seedRepo({
      sourceFiles: {
        'packages/usage/src/dashboard-cache.ts': `
// A recomputable, non-authoritative projection for the dashboard.
let remainingMinutes = 0; // FF-07: cache projection — recomputed from getUsageBalance() each refresh
`,
      },
    });
    expect(scanForMutableBalanceAssignment(root)).toEqual([]);
  });

  it('type/interface field declarations (no assignment) do not trigger a violation', () => {
    const root = seedRepo({
      sourceFiles: {
        'packages/usage/src/types.ts': `export interface Balance { remainingMinutes: number; }\n`,
      },
    });
    expect(scanForMutableBalanceAssignment(root)).toEqual([]);
  });
});

describe('EX-P6-04 (b) — a missing usage_commit_once index turns FF-07 red', () => {
  it('fails when no migration creates the unique index', () => {
    const root = seedRepo({
      migrations: { include: true, sql: `CREATE TABLE usage_ledger_entry (id uuid PRIMARY KEY);\n` },
    });
    const violations = checkCommitUniqueIndexExists(root);
    expect(violations.map((v) => v.rule)).toContain('missing-commit-unique-index');
  });

  it('fails when the migrations directory does not exist at all', () => {
    const root = seedRepo({ migrations: { include: false } });
    const violations = checkCommitUniqueIndexExists(root);
    expect(violations.map((v) => v.rule)).toContain('missing-commit-unique-index');
  });

  it('passes when the index is present, regardless of surrounding SQL', () => {
    const root = seedRepo(); // default seed includes the index
    expect(checkCommitUniqueIndexExists(root)).toEqual([]);
  });
});

describe('checkLedgerAuthority composes both static checks', () => {
  it('a clean fixture (index present, no mutable balance) is green', () => {
    const root = seedRepo({ sourceFiles: { 'packages/usage/src/ok.ts': 'export const ok = 1;\n' } });
    expect(checkLedgerAuthority(root)).toEqual([]);
  });

  it('a fixture failing BOTH checks reports BOTH violations', () => {
    const root = seedRepo({
      sourceFiles: { 'packages/usage/src/bad.ts': 'let remainingMinutes = 1;\nremainingMinutes = 0;\n' },
      migrations: { include: true, sql: 'CREATE TABLE usage_ledger_entry (id uuid PRIMARY KEY);\n' },
    });
    const rules = checkLedgerAuthority(root).map((v) => v.rule);
    expect(rules).toContain('mutable-balance-assignment');
    expect(rules).toContain('missing-commit-unique-index');
  });
});
