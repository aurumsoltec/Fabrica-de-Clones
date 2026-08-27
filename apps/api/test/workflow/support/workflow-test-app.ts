import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Client } from 'pg';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { createDatabase, runMigrations, type VyraDatabase } from '@vyra/database';
import { MOCK_PORTS } from '@vyra/providers';
import { AppModule } from '../../../src/app.module';
import { WorkflowEngine } from '../../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../../src/modules/workflow/application/catalog';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
  type EphemeralPostgres,
} from '../../../../../packages/database/test/support/ephemeral-postgres';

/**
 * P8.12's own harness — engine-direct (no HTTP/session layer), since class 5
 * ("every transition T01-T23 including T11/T11a/T11b/T11c: allowed actor,
 * unauthorized actor, precondition violation, repeat trigger") tests the
 * transition itself, not the resource sub-action routes (a handful of which
 * don't exist yet — most transitions are system-triggered with no HTTP
 * caller at all). Registers `content` and `workflow` alongside `governance`
 * (workflow's own dependency) but not `identity` — no login/session is
 * needed when `TransitionActor` objects are constructed directly.
 *
 * Deliberately does not import `apps/api/test/identity/support/test-app.ts`:
 * that shared P3/P5 harness boots `identity`+`governance` only, and every
 * other test file in the repo depends on its exact current wiring — adding
 * `content`/`workflow` there would be a global change with no benefit to
 * this suite (P8's own fast-track instruction: avoid unnecessary global
 * changes).
 */

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', '..', '..', 'packages', 'database', 'migrations');

export interface WorkflowTestApp {
  app: INestApplication;
  admin: Client;
  database: VyraDatabase;
  engine: WorkflowEngine;
  catalog: WorkflowCatalog;
  close(): Promise<void>;
}

let pgHarness: EphemeralPostgres | null = null;

export async function bootWorkflowTestApp(): Promise<WorkflowTestApp> {
  if (!pgHarness) pgHarness = startEphemeralPostgres();
  if (!pgHarness.available) {
    throw new Error(`class 2 harness unavailable: ${pgHarness.reason}`);
  }

  const dbName = uniqueDatabaseName();
  const bootstrap = new Client({ connectionString: pgHarness.adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  const dbUrl = `${pgHarness.adminUrl.replace(/\/[^/]+$/, `/${dbName}`)}?application_name=vyra-development-test`;
  const admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);

  const database = createDatabase({ url: dbUrl, role: 'vyra_app' });

  const app = await NestFactory.create(
    AppModule.register({
      commitSha: 'p812testsha',
      database,
      governance: {
        database,
        avatarProvider: MOCK_PORTS.avatar(),
        voiceProvider: MOCK_PORTS.voice(),
      },
      content: { database },
      workflow: {
        catalog: {
          // Small, deterministic values a test can reach the edge of quickly.
          maxScriptRevisions: 3,
          ingestionRetryBudget: 2,
          retentionDays: 1,
        },
      },
    }),
    { logger: false },
  );
  await app.init();

  const engine = app.get(WorkflowEngine);
  const catalog = app.get(WorkflowCatalog);

  return {
    app,
    admin,
    database,
    engine,
    catalog,
    close: async () => {
      await app.close();
      await database.close();
      await admin.end();
      const cleanup = new Client({ connectionString: pgHarness!.adminUrl });
      await cleanup.connect();
      await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await cleanup.end();
    },
  };
}

export function stopWorkflowHarness(): void {
  stopEphemeralPostgres();
}

export const newId = (): string => randomUUID();
