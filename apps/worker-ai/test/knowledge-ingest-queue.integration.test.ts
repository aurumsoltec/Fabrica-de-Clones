import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDatabase,
  findSourceById,
  queue,
  registerAndEnqueueSource,
  runMigrations,
  runRelayOnce,
  withTenant,
  type VyraDatabase,
} from '@vyra/database';
import { createLogger } from '@vyra/observability';
import { MockIntelligenceProvider } from '@vyra/providers';
import type { KnowledgeConfig } from '../src/knowledge/config';
import { runConsumeLoop } from '../src/knowledge/consume-loop';
import { createKnowledgeIngestHandler } from '../src/knowledge/handler';
import type { ObjectReader } from '../src/knowledge/object-reader';
import { buildEgressGuardConfig } from '../src/knowledge/security/egress-guard';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from '../../../test/support/ephemeral-postgres-p9';
import {
  startEphemeralLocalstack,
  stopEphemeralLocalstack,
  uniqueQueueName,
} from '../../../packages/database/test/support/ephemeral-localstack';

/**
 * P9.01 AC-4 / P9.02 AC-4 verification gate — the queue-driven path,
 * end to end: outbox write → relay → SQS → `consumeOnce` → this epic's
 * handler → the ingestion pipeline. `worker-harness.integration.test.ts`
 * (P7.04) already proves `consumeOnce`'s own mechanics generically; this
 * proves *this* handler's wiring specifically.
 */

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', 'packages', 'database', 'migrations');
const pg = startEphemeralPostgres();
const ls = startEphemeralLocalstack();

const TENANT = '66666666-6666-6666-6666-666666666666';
const USER = randomUUID();

let adminUrl: string;
let dbName: string;
let admin: Client;
let db: VyraDatabase;
const sqs = ls.available ? queue.createSqsClient({ endpoint: ls.endpoint }) : undefined;

beforeAll(async () => {
  if (!pg.available) throw new Error(`postgres harness unavailable: ${pg.reason}`);
  if (!ls.available) throw new Error(`localstack harness unavailable: ${ls.reason}`);

  adminUrl = pg.adminUrl;
  dbName = uniqueDatabaseName();
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  const dbUrl = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);
  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'Queue Tenant','queue-t')`, [TENANT]);
  await admin.query(`INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user')`, [
    randomUUID(), TENANT, USER,
  ]);

  db = createDatabase({ url: dbUrl, role: 'vyra_app' });
}, 180_000);

afterAll(async () => {
  await db?.close();
  await admin?.end();
  if (pg.available) {
    const bootstrap = new Client({ connectionString: adminUrl });
    await bootstrap.connect();
    await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await bootstrap.end();
  }
  stopEphemeralPostgres();
  stopEphemeralLocalstack();
});

describe('KnowledgeSourceReceived: outbox → relay → SQS → handler → pipeline', () => {
  it('a registered source reaches ready via the real queue path', async () => {
    const { queueUrl, dlqUrl } = await queue.ensureQueueTopology(sqs!, uniqueQueueName('ki') as never, {
      visibilityTimeoutSeconds: 30,
      maxReceiveCount: 3,
    });

    const text = 'Queue-driven ingestion end-to-end sanity check.';
    const { id: sourceId } = await withTenant(db, { tenantId: TENANT }, (tx) =>
      registerAndEnqueueSource(
        tx,
        {
          kind: 'text',
          origin: 'upload',
          declaredContentType: 'text/plain',
          declaredByteSize: text.length,
          sourceUri: `s3://bucket/dev/${TENANT}/knowledge/${randomUUID()}`,
          uploadedBy: USER,
        },
        randomUUID(),
      ),
    );

    // The relay is a separate process in production (P7.02); driving one
    // pass here is the documented way P7's own tests exercise it.
    const publisher = new queue.SqsOutboxPublisher(sqs!, () => queueUrl);
    const relayResult = await runRelayOnce(db, publisher);
    expect(relayResult.publishedCount).toBe(1);

    const objectReader: ObjectReader = async () => Buffer.from(text);
    const config: KnowledgeConfig = {
      maxUploadBytes: 1_000_000,
      maxSourcesPerTenant: 500,
      maxTotalBytesPerTenant: 2_000_000_000,
      chunkSizeTokens: 400,
      chunkOverlapTokens: 40,
      embeddingModel: 'mock-embedding-v1',
      embeddingDimensions: 8,
      retrievalDefaultLimit: 8,
      egress: buildEgressGuardConfig({
        allowedSchemes: 'https,http',
        allowedPorts: '443,80',
        maxRedirects: 3,
        fetchTimeoutMs: 5_000,
        maxResponseBytes: 1_000_000,
      }),
      upload: { maxUploadBytes: 1_000_000, archiveMaxRatio: 100, archiveMaxUncompressedBytes: 5_000_000 },
    };
    const handler = createKnowledgeIngestHandler({
      config,
      intelligenceProvider: new MockIntelligenceProvider(),
      objectReader,
      metricNamespace: 'Vyra/Test',
    });

    let iterations = 0;
    const fakeWorker = {
      accepting: () => iterations < 1,
      beginWork: () => {
        iterations += 1;
      },
      endWork: () => {},
    };

    await runConsumeLoop({
      worker: fakeWorker,
      db,
      sqsClient: sqs!,
      queueUrl,
      dlqUrl,
      handler,
      logger: createLogger({ service: 'test', level: 'fatal', commitSha: '0000000' }),
      waitTimeSeconds: 2,
    });

    const source = await withTenant(db, { tenantId: TENANT }, (tx) => findSourceById(tx, sourceId));
    expect(source?.status).toBe('ready');
  }, 30_000);
});
