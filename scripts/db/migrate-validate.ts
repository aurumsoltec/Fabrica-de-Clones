#!/usr/bin/env -S npx tsx
/**
 * CI stage 8 — `migration validation` (cicd.md §1/§4, P17.10).
 *
 * Wires the existing destructive-change detector (P2.02) and migration
 * runner (`packages/database/src/migrate.ts`) into a dedicated pipeline
 * stage that touches only an ephemeral database, never a live environment:
 *
 *   1. Every migration file is checked for an unguarded destructive change
 *      (AC-2) — this runs before any connection is opened, so a flagged
 *      migration never even reaches a database.
 *   2. The full migration set is applied forward to a fresh ephemeral
 *      Postgres (AC-1). Reusing `VYRA_TEST_DATABASE_URL` — the same
 *      ephemeral instance the `integration` stage (stage 4) already attaches
 *      — rather than provisioning a second one.
 *   3. Elapsed time is recorded and compared against a budget (AC-4).
 *   4. A `production` target additionally requires a recorded operator
 *      identity (AC-5) — refused otherwise, before step 2 ever runs.
 *
 * Known simplification, recorded rather than hidden: AC-1 describes
 * restoring "the most recent staging snapshot." No live staging RDS exists
 * yet to snapshot (this is the live-AWS gate the fast-track report calls
 * out), so this stage applies the full migration set to a fresh instance
 * instead of a restored one. The destructive-change gate (step 1, the
 * property EX-P17-05 actually tests) is fully live either way; only the
 * "against realistic pre-existing data" half of AC-1 is pending live RDS.
 */
import { Pool } from 'pg';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../../packages/database/src/pool';
import { runMigrations } from '../../packages/database/src/migrate';
import { blockingFindings } from './destructive-change-detector.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const MIGRATIONS_DIR = join(ROOT, 'packages', 'database', 'migrations');
const DEFAULT_BUDGET_MS = 60_000;

export function findDestructiveViolations(migrationsDir = MIGRATIONS_DIR) {
  const violations = [];
  for (const filename of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'))) {
    const sql = readFileSync(join(migrationsDir, filename), 'utf8');
    const findings = blockingFindings(sql);
    for (const finding of findings) {
      violations.push({ filename, ...finding });
    }
  }
  return violations;
}

async function main() {
  const appEnv = process.env.APP_ENV ?? 'development';
  const budgetMs = Number(process.env.MIGRATE_VALIDATE_BUDGET_MS ?? DEFAULT_BUDGET_MS);

  if (appEnv === 'production' && !process.env.MIGRATION_OPERATOR) {
    console.error('FAIL  migration-validation — production requires MIGRATION_OPERATOR to be set and recorded (AC-5, cicd.md §4)');
    process.exit(1);
  }

  console.log(`── migration-validation: destructive-change scan (${MIGRATIONS_DIR})`);
  const violations = findDestructiveViolations();
  if (violations.length > 0) {
    console.error(`FAIL  migration-validation — ${violations.length} unguarded destructive change(s):`);
    for (const v of violations) {
      console.error(`  ${v.filename}: [${v.rule}] ${v.message} (${v.doc})`);
    }
    process.exit(1);
  }
  console.log('PASS  destructive-change scan — no unguarded destructive statement');

  const databaseUrl = process.env.VYRA_TEST_DATABASE_URL ?? process.env.MIGRATE_VALIDATE_DATABASE_URL;
  if (!databaseUrl) {
    console.error('FAIL  migration-validation — VYRA_TEST_DATABASE_URL is required (an ephemeral Postgres, matching the integration stage)');
    process.exit(1);
  }

  const database = createDatabase({ url: databaseUrl, role: 'vyra_migrator' });
  const client = await database.pool.connect();
  const startedAt = Date.now();
  try {
    console.log('── migration-validation: applying every migration forward');
    await runMigrations(client, MIGRATIONS_DIR);
  } catch (error) {
    console.error(`FAIL  migration-validation — forward apply failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  } finally {
    client.release();
    await database.close();
  }

  const elapsedMs = Date.now() - startedAt;
  console.log(`── migration-validation: applied in ${elapsedMs}ms (budget ${budgetMs}ms)`);
  if (elapsedMs > budgetMs) {
    console.error(`FAIL  migration-validation — exceeded the ${budgetMs}ms duration budget (AC-4)`);
    process.exit(1);
  }

  if (appEnv === 'production') {
    console.log(`── migration-validation: production apply recorded for operator "${process.env.MIGRATION_OPERATOR}"`);
  }

  console.log('PASS  migration-validation');
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  main();
}
