import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PoolClient } from 'pg';

/**
 * Migration runner (P2.02).
 *
 * `migrations.md` §1 and ADR-0008: migrations are plain SQL, forward-only,
 * reviewable. Ordering is lexicographic over the filename, which is why the
 * naming convention is a zero-padded numeric prefix — ordering must not depend
 * on filesystem enumeration order (AC-4).
 *
 * Re-running an applied migration is a no-op: each is recorded with the SHA-256
 * of its contents, and a checksum mismatch is an error rather than a silent
 * re-apply, because an edited applied migration means the database and the
 * repository disagree about history.
 */

export const MIGRATIONS_TABLE = 'vyra_migration';

export interface Migration {
  /** Zero-padded ordinal, e.g. `0001`. */
  id: string;
  name: string;
  filename: string;
  sql: string;
  checksum: string;
}

const FILENAME = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export const checksumOf = (sql: string): string =>
  createHash('sha256').update(sql, 'utf8').digest('hex');

/** Load migrations in deterministic order. */
export function loadMigrations(directory: string): Migration[] {
  if (!existsSync(directory)) return [];

  const files = readdirSync(directory)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b, 'en'));

  const seen = new Set<string>();
  return files.map((filename) => {
    const match = FILENAME.exec(filename);
    if (!match) {
      throw new Error(
        `migration "${filename}" does not match NNNN_snake_case.sql — ordering must be explicit`,
      );
    }
    const [, id, name] = match;
    if (seen.has(id!)) throw new Error(`duplicate migration ordinal ${id}`);
    seen.add(id!);

    const sql = readFileSync(join(directory, filename), 'utf8');
    return { id: id!, name: name!, filename, sql, checksum: checksumOf(sql) };
  });
}

async function ensureLedger(client: PoolClient): Promise<void> {
  // The table name is written literally rather than interpolated: FF-22 rejects
  // template interpolation into an execution sink, and an identifier cannot be
  // bound as a parameter anyway.
  await client.query(
    'CREATE TABLE IF NOT EXISTS vyra_migration (' +
      'id text PRIMARY KEY, ' +
      'name text NOT NULL, ' +
      'checksum text NOT NULL, ' +
      'applied_at timestamptz NOT NULL DEFAULT now())',
  );
}

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

/**
 * Apply every pending migration inside a single transaction.
 *
 * Run as `vyra_migrator`: it owns the schema. `vyra_app` has DML only and must
 * never be able to run DDL (`database-schema.md` §2, AC-1).
 */
export async function runMigrations(
  client: PoolClient,
  directory: string,
): Promise<MigrationResult> {
  const migrations = loadMigrations(directory);
  const applied: string[] = [];
  const skipped: string[] = [];

  await client.query('BEGIN');
  try {
    await ensureLedger(client);

    const existing = await client.query<{ id: string; checksum: string; name: string }>(
      'SELECT id, checksum, name FROM vyra_migration',
    );
    const byId = new Map(existing.rows.map((r) => [r.id, r]));

    for (const migration of migrations) {
      const record = byId.get(migration.id);

      if (record) {
        if (record.checksum !== migration.checksum) {
          throw new Error(
            `migration ${migration.id}_${migration.name} was modified after being applied ` +
              `(checksum mismatch). Migrations are forward-only: add a new migration instead.`,
          );
        }
        skipped.push(migration.id);
        continue;
      }

      await client.query(migration.sql);
      await client.query(
        'INSERT INTO vyra_migration (id, name, checksum) VALUES ($1, $2, $3)',
        [migration.id, migration.name, migration.checksum],
      );
      applied.push(migration.id);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }

  return { applied, skipped };
}
