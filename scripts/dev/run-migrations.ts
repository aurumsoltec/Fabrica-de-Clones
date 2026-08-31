#!/usr/bin/env -S npx tsx

import { Client } from 'pg';
import { runMigrations } from '../../packages/database/src/migrate';
import { join } from 'path';

const databaseUrl = 'postgres://vyra_superuser:vyra_local_dev_only@127.0.0.1:5434/vyra_development';
const migrationsDir = join(process.cwd(), 'packages/database/migrations');

async function main() {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    console.log('Running migrations...');
    const result = await runMigrations(client, migrationsDir);
    console.log('\nMigrations completed:');
    console.log('  Applied:', result.applied.join(', ') || 'none');
    console.log('  Skipped:', result.skipped.length > 0 ? result.skipped.join(', ') : 'none');
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error('Migration failed:', error);
  process.exit(1);
});
