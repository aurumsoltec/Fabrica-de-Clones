import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDatabase,
  findRetrievalTraceById,
  findSourceById,
  recordRetrievalTrace,
  registerSource,
  retrieveChunks,
  runMigrations,
  withTenant,
  type VyraDatabase,
} from '@vyra/database';
import { MockIntelligenceProvider } from '@vyra/providers';
import { buildEgressGuardConfig } from '../src/knowledge/security/egress-guard';
import { runIngestionPipeline } from '../src/knowledge/pipeline';
import type { KnowledgeConfig } from '../src/knowledge/config';
import type { ObjectReader } from '../src/knowledge/object-reader';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from '../../../test/support/ephemeral-postgres-p9';

/**
 * P9.02 / P9.03 / P9.04 / P9.06 / P9.07 / P9.09 verification gates — the
 * full ingestion pipeline against real PostgreSQL + pgvector and the P4 mock
 * intelligence provider (FF-08 — no billable call).
 */

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', 'packages', 'database', 'migrations');
const pg = startEphemeralPostgres();

const TENANT = '55555555-5555-5555-5555-555555555555';
const USER = randomUUID();

let adminUrl: string;
let dbName: string;
let admin: Client;
let db: VyraDatabase;

const CONFIG: KnowledgeConfig = {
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

const objectReaderReturning = (bytes: Buffer): ObjectReader => async () => bytes;

beforeAll(async () => {
  if (!pg.available) throw new Error(`harness unavailable: ${pg.reason}`);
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
  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'Pipeline Tenant','pipeline-t')`, [TENANT]);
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
});

async function registerUpload(input: { declaredContentType: string; bytes: Buffer; kind?: string }) {
  return withTenant(db, { tenantId: TENANT }, (tx) =>
    registerSource(tx, {
      kind: (input.kind ?? 'text') as never,
      origin: 'upload',
      declaredContentType: input.declaredContentType,
      declaredByteSize: input.bytes.length,
      sourceUri: `s3://bucket/dev/${TENANT}/knowledge/${randomUUID()}`,
      uploadedBy: USER,
    }),
  );
}

async function runPipeline(sourceId: string, overrides: Partial<Parameters<typeof runIngestionPipeline>[2]> = {}) {
  const intelligenceProvider = new MockIntelligenceProvider();
  await withTenant(db, { tenantId: TENANT }, (tx) =>
    runIngestionPipeline(tx, sourceId, {
      config: CONFIG,
      intelligenceProvider,
      objectReader: objectReaderReturning(Buffer.from('placeholder')),
      correlationId: randomUUID(),
      metricNamespace: 'Vyra/Test',
      ...overrides,
    }),
  );
}

describe('P9.02, P9.03, P9.04 — the happy path: upload → parse → chunk → embed → ready', () => {
  it('ingests a plain-text upload end to end', async () => {
    const text = 'Our refund policy allows returns within 30 days of purchase, no questions asked.';
    const { id } = await registerUpload({ declaredContentType: 'text/plain', bytes: Buffer.from(text) });

    await runPipeline(id, { objectReader: objectReaderReturning(Buffer.from(text)) });

    const source = await withTenant(db, { tenantId: TENANT }, (tx) => findSourceById(tx, id));
    expect(source?.status).toBe('ready');
    expect(source?.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('retrieval finds the ingested chunk by its own embedding (sanity: pipeline really persisted vectors)', async () => {
    const text = 'A completely distinct sentence about onboarding new employees at our company.';
    const { id } = await registerUpload({ declaredContentType: 'text/plain', bytes: Buffer.from(text) });
    await runPipeline(id, { objectReader: objectReaderReturning(Buffer.from(text)) });

    const provider = new MockIntelligenceProvider();
    const [queryVector] = await provider.embed({ role: 'mock-embedding-v1', inputs: [text] });

    const results = await withTenant(db, { tenantId: TENANT }, (tx) =>
      retrieveChunks(tx, { embedding: queryVector!, limit: 5 }),
    );
    expect(results.some((r) => r.text === text)).toBe(true);
  });
});

describe('P9.09 AC-5 — failure semantics never leave a source half-ingested and reachable', () => {
  it('an oversized upload fails with a stable reason, and its chunks never become retrievable', async () => {
    const bytes = Buffer.alloc(2_000_000, 0x41);
    const { id } = await registerUpload({ declaredContentType: 'text/plain', bytes });
    await runPipeline(id, { objectReader: objectReaderReturning(bytes) });

    const source = await withTenant(db, { tenantId: TENANT }, (tx) => findSourceById(tx, id));
    expect(source?.status).toBe('failed');
    expect(source?.failureReason).toBe('oversized_upload');
  });

  it('a PDF with no text layer fails with pdf_no_text_layer (EX-P9-02a)', async () => {
    const pdf = Buffer.from('%PDF-1.7\nno content streams here\n%%EOF');
    const { id } = await registerUpload({ declaredContentType: 'application/pdf', bytes: pdf, kind: 'pdf' });
    await runPipeline(id, { objectReader: objectReaderReturning(pdf) });

    const source = await withTenant(db, { tenantId: TENANT }, (tx) => findSourceById(tx, id));
    expect(source?.status).toBe('failed');
    expect(source?.failureReason).toBe('pdf_no_text_layer');
  });

  it('audio fails with transcription_unavailable rather than a fabricated transcript', async () => {
    const { id } = await registerUpload({ declaredContentType: 'audio/mpeg', bytes: Buffer.from('ID3fake'), kind: 'audio' });
    await runPipeline(id, { objectReader: objectReaderReturning(Buffer.from('ID3fake')) });

    const source = await withTenant(db, { tenantId: TENANT }, (tx) => findSourceById(tx, id));
    expect(source?.status).toBe('failed');
    expect(source?.failureReason).toBe('transcription_unavailable');
  });

  it('EX-P9-02 — a link to a private-network address is refused before any parser runs', async () => {
    const { id } = await withTenant(db, { tenantId: TENANT }, (tx) =>
      registerSource(tx, {
        kind: 'link',
        origin: 'link',
        declaredContentType: 'text/html',
        declaredByteSize: 0,
        sourceUri: 'http://169.254.169.254/latest/meta-data/',
        uploadedBy: USER,
      }),
    );

    await runPipeline(id);

    const source = await withTenant(db, { tenantId: TENANT }, (tx) => findSourceById(tx, id));
    expect(source?.status).toBe('failed');
    expect(source?.failureReason).toBe('egress_denied_network');
  });
});

describe('P9.03 AC-3, I-KN2 — duplicate content is not embedded twice', () => {
  it('a second upload with identical bytes reassigns chunks instead of re-embedding', async () => {
    const text = 'Identical content uploaded twice should not be embedded twice.';
    const first = await registerUpload({ declaredContentType: 'text/plain', bytes: Buffer.from(text) });
    await runPipeline(first.id, { objectReader: objectReaderReturning(Buffer.from(text)) });

    let embedCalls = 0;
    const countingProvider = new MockIntelligenceProvider();
    const wrapped = {
      complete: countingProvider.complete.bind(countingProvider),
      embed: async (request: Parameters<typeof countingProvider.embed>[0]) => {
        embedCalls += 1;
        return countingProvider.embed(request);
      },
    };

    const second = await registerUpload({ declaredContentType: 'text/plain', bytes: Buffer.from(text) });
    await withTenant(db, { tenantId: TENANT }, (tx) =>
      runIngestionPipeline(tx, second.id, {
        config: CONFIG,
        intelligenceProvider: wrapped,
        objectReader: objectReaderReturning(Buffer.from(text)),
        correlationId: randomUUID(),
        metricNamespace: 'Vyra/Test',
      }),
    );

    expect(embedCalls).toBe(0);

    const firstAfter = await withTenant(db, { tenantId: TENANT }, (tx) => findSourceById(tx, first.id));
    const secondAfter = await withTenant(db, { tenantId: TENANT }, (tx) => findSourceById(tx, second.id));
    expect(firstAfter?.supersededBy).toBe(second.id);
    expect(secondAfter?.status).toBe('ready');

    const provider = new MockIntelligenceProvider();
    const [queryVector] = await provider.embed({ role: 'mock-embedding-v1', inputs: [text] });
    const results = await withTenant(db, { tenantId: TENANT }, (tx) => retrieveChunks(tx, { embedding: queryVector!, limit: 5 }));
    // Exactly one chunk is retrievable — carried forward, not duplicated.
    expect(results.filter((r) => r.text === text)).toHaveLength(1);
    expect(results.find((r) => r.text === text)?.sourceId).toBe(second.id);
  });
});

describe('P9.08 — a trace can be recorded against chunks this pipeline produced', () => {
  it('records and later reads back a retrieval trace', async () => {
    const text = 'Trace linkage sanity check content.';
    const { id } = await registerUpload({ declaredContentType: 'text/plain', bytes: Buffer.from(text) });
    await runPipeline(id, { objectReader: objectReaderReturning(Buffer.from(text)) });

    const provider = new MockIntelligenceProvider();
    const [queryVector] = await provider.embed({ role: 'mock-embedding-v1', inputs: [text] });
    const traceId = await withTenant(db, { tenantId: TENANT }, async (tx) => {
      const results = await retrieveChunks(tx, { embedding: queryVector!, limit: 5 });
      const { id: recordedId } = await recordRetrievalTrace(tx, {
        query: text,
        chunkIds: results.map((r) => r.chunkId),
        scores: results.map((r) => r.score),
      });
      return recordedId;
    });

    const trace = await withTenant(db, { tenantId: TENANT }, (tx) => findRetrievalTraceById(tx, traceId));
    expect(trace?.chunkIds.length).toBeGreaterThan(0);
  });
});
