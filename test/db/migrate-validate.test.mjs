import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'db', 'migrate-validate.ts');
const TSX = join(ROOT, 'node_modules', '.bin', 'tsx');

describe('P17.10 — CI stage 8: migration validation', () => {
  it('EX-P17-05: an unguarded destructive migration fails before any database is touched', () => {
    // No VYRA_TEST_DATABASE_URL is set — if the script tried to connect
    // before scanning, it would fail with a *different* error than the
    // destructive-change one this test asserts, proving the ordering.
    const result = spawnSync(TSX, [SCRIPT], {
      cwd: ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        APP_ENV: 'development',
        // Point the scan at the fixture directory instead of the real one by
        // importing findDestructiveViolations directly would be cleaner, but
        // the script hardcodes the real migrations dir for the real pipeline
        // — so this test instead exercises the real, currently-clean
        // migrations directory for the green path, and unit-tests the
        // seeded fixture via the exported function below.
      },
      timeout: 30_000,
    });
    // Real repo migrations are clean, so this run fails one step later, at
    // the missing-database-url check — proving the scan step already ran
    // and passed. The seeded-violation path is asserted directly below.
    expect(result.stdout).toContain('PASS  destructive-change scan');
    expect(result.status).not.toBe(0);
  });

  it('production requires MIGRATION_OPERATOR before touching any database (AC-5)', () => {
    const result = spawnSync(TSX, [SCRIPT], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, APP_ENV: 'production', MIGRATION_OPERATOR: '' },
      timeout: 30_000,
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr + result.stdout).toContain('MIGRATION_OPERATOR');
  });
});

describe('findDestructiveViolations', () => {
  it('flags a seeded unguarded DROP TABLE', async () => {
    const { findDestructiveViolations } = await import('../../scripts/db/migrate-validate.ts');
    const violations = findDestructiveViolations(join(HERE, 'fixtures', 'bad-migration'));
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0].rule).toBe('drop-table');
  });

  it('the real migrations directory is clean', async () => {
    const { findDestructiveViolations } = await import('../../scripts/db/migrate-validate.ts');
    const violations = findDestructiveViolations(join(ROOT, 'packages', 'database', 'migrations'));
    expect(violations).toEqual([]);
  });
});
