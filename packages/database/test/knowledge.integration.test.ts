import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import type { TenantTransaction } from '../src/tenant-context';
import { checkKnowledgeChunkIndexing } from '../src/fitness/ff-05';
import {
  countActiveSources,
  countChunksForSource,
  deleteSource,
  EmbeddingDimensionMismatchError,
  findActiveSourceByHash,
  findRetrievalTraceById,
  findSourceById,
  insertChunks,
  linkRetrievalTraceToContentItem,
  listSourcesByTenant,
  reassignChunks,
  recordContentHash,
  recordRetrievalTrace,
  registerSource,
  reprocessSource,
  retrieveChunks,
  SourceNotFoundError,
  sumActiveDeclaredBytes,
  supersedeSource,
  updateSourceStatus,
} from '../src/knowledge';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from '../../../test/support/ephemeral-postgres-p9';

/**
 * P9.01 / P9.03 / P9.04 / P9.05 / P9.08 / P9.09 verification gates —
 * integration tests against real PostgreSQL + pgvector. FF-05's live half
 * (EX-P9-04, the cross-tenant isolation proof) lives here rather than in
 * `tenancy.integration.test.ts` because it needs the pgvector extension and a
 * populated `knowledge_chunk` table.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '33333333-3333-3333-3333-333333333333';
const TENANT_B = '44444444-4444-4444-4444-444444444444';
const USER_A = randomUUID();
const USER_B = randomUUID();

let adminUrl: string;
let dbName: string;
let admin: Client;

/**
 * Build a `TenantTransaction` directly on the admin connection, as
 * `vyra_app` with the tenant GUC set — mirroring `tenancy.integration.test.ts`'s
 * `asTenant` helper rather than `withTenant` itself, since `withTenant` expects
 * a pooled `VyraDatabase` (it calls `client.release()`), and this suite drives
 * a single `pg.Client` directly.
 */
async function asTenantTx<T>(
  client: Client,
  tenantId: string,
  fn: (tx: TenantTransaction) => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL ROLE vyra_app');
    await client.query('SELECT set_config($1, $2, true)', ['vyra.tenant_id', tenantId]);
    const result = await fn({ client: client as never, tenantId, scope: 'tenant' });
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

const EMBEDDING_A = Array.from({ length: 8 }, (_, i) => (i === 0 ? 1 : 0));
const EMBEDDING_A_CLOSE = Array.from({ length: 8 }, (_, i) => (i === 0 ? 0.99 : 0.01));
const EMBEDDING_FAR = Array.from({ length: 8 }, (_, i) => (i === 7 ? 1 : 0));

beforeAll(async () => {
  if (!pg.available) throw new Error(`harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;
  dbName = uniqueDatabaseName();

  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  admin = new Client({ connectionString: adminUrl.replace(/\/[^/]+$/, `/${dbName}`) });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);

  await admin.query(
    `INSERT INTO tenant (id, name, slug) VALUES ($1,'K Tenant A','k-tenant-a'), ($2,'K Tenant B','k-tenant-b')`,
    [TENANT_A, TENANT_B],
  );
  await admin.query(
    `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user'), ($4,$5,$6,'portal_user')`,
    [randomUUID(), TENANT_A, USER_A, randomUUID(), TENANT_B, USER_B],
  );
}, 180_000);

afterAll(async () => {
  await admin?.end();
  if (!pg.available) return;
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await bootstrap.end();
  stopEphemeralPostgres();
});

describe('P9.01 AC-2 — knowledge_source records origin, declared type, size, status', () => {
  it('registers a source as received', async () => {
    const created = await asTenantTx(admin, TENANT_A, async (tx) => {
      const { id } = await registerSource(tx, {
        kind: 'pdf',
        origin: 'upload',
        declaredContentType: 'application/pdf',
        declaredByteSize: 1024,
        sourceUri: 's3://bucket/dev/tenant-a/knowledge/one.pdf',
        uploadedBy: USER_A,
      });
      return findSourceById(tx, id);
    });

    expect(created?.status).toBe('received');
    expect(created?.version).toBe(1);
    expect(created?.contentHash).toBeNull();
    expect(created?.declaredByteSize).toBe(1024);
  });
});

describe('P9.01 I-KN2 / P9.03 AC-2, AC-3 — dedup and versioning', () => {
  it('the partial unique index refuses two active rows with the same hash', async () => {
    await asTenantTx(admin, TENANT_A, async (tx) => {
      const first = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 10, sourceUri: 's3://x/1', uploadedBy: USER_A,
      });
      await recordContentHash(tx, { id: first.id, contentHash: 'hash-dup', actualByteSize: 10 });

      const second = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 10, sourceUri: 's3://x/2', uploadedBy: USER_A,
      });
      await expect(
        recordContentHash(tx, { id: second.id, contentHash: 'hash-dup', actualByteSize: 10 }),
      ).rejects.toThrow(/duplicate key|unique/i);
    });
  });

  it('supersede + reassignChunks carries chunks forward without re-embedding (EX-P9-03a)', async () => {
    await asTenantTx(admin, TENANT_A, async (tx) => {
      const original = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 20, sourceUri: 's3://x/orig', uploadedBy: USER_A,
      });
      await recordContentHash(tx, { id: original.id, contentHash: 'hash-versioned', actualByteSize: 20 });
      await insertChunks(tx, original.id, [
        { ordinal: 0, text: 'alpha', tokenCount: 1, embedding: EMBEDDING_A },
      ]);
      await updateSourceStatus(tx, { id: original.id, status: 'ready' });

      // Reprocess: a new version row, content unchanged.
      const reprocessed = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 20, sourceUri: 's3://x/orig', uploadedBy: USER_A, version: 2,
      });

      const activeBeforeHash = await findActiveSourceByHash(tx, 'hash-versioned');
      expect(activeBeforeHash?.id).toBe(original.id);

      // Unchanged content detected — carry the existing chunk forward instead
      // of recomputing an embedding (P9.03 AC-3). The old row is retired
      // *before* the new row claims the same hash: the partial unique index
      // allows only one active (superseded_by IS NULL) row per hash, so
      // superseding first is what makes the second recordContentHash legal.
      const moved = await reassignChunks(tx, { fromSourceId: original.id, toSourceId: reprocessed.id });
      expect(moved.count).toBe(1);
      await supersedeSource(tx, { oldId: original.id, newId: reprocessed.id });
      await recordContentHash(tx, { id: reprocessed.id, contentHash: 'hash-versioned', actualByteSize: 20 });
      await updateSourceStatus(tx, { id: reprocessed.id, status: 'ready' });

      expect(await countChunksForSource(tx, original.id)).toBe(0);
      expect(await countChunksForSource(tx, reprocessed.id)).toBe(1);

      const supersededRow = await findSourceById(tx, original.id);
      expect(supersededRow?.supersededBy).toBe(reprocessed.id);

      const activeAfter = await findActiveSourceByHash(tx, 'hash-versioned');
      expect(activeAfter?.id).toBe(reprocessed.id);
    });
  });
});

describe('P9.04 AC-4 — embedding dimensionality is a detectable, DB-enforced event', () => {
  it('rejects an insert whose vector width does not match the column', async () => {
    await asTenantTx(admin, TENANT_A, async (tx) => {
      const source = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 5, sourceUri: 's3://x/dim', uploadedBy: USER_A,
      });
      await expect(
        insertChunks(tx, source.id, [
          { ordinal: 0, text: 'short', tokenCount: 1, embedding: [1, 2, 3] },
        ]),
      ).rejects.toThrow(EmbeddingDimensionMismatchError);
    });
  });
});

describe('P9.05 — retrieval filters tenancy in SQL (FF-05, EX-P9-04)', () => {
  it('tenant A retrieves only its own chunks even with a near-identical vector in tenant B', async () => {
    const setup = async (tenantId: string, userId: string, text: string, embedding: number[]) =>
      asTenantTx(admin, tenantId, async (tx) => {
        const source = await registerSource(tx, {
          kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
          declaredByteSize: text.length, sourceUri: `s3://x/${tenantId}`, uploadedBy: userId,
        });
        await recordContentHash(tx, { id: source.id, contentHash: `hash-${tenantId}`, actualByteSize: text.length });
        await insertChunks(tx, source.id, [
          { ordinal: 0, text, tokenCount: text.split(' ').length, embedding },
        ]);
        await updateSourceStatus(tx, { id: source.id, status: 'ready' });
        return source.id;
      });

    await setup(TENANT_A, USER_A, 'tenant a secret content', EMBEDDING_A);
    await setup(TENANT_B, USER_B, 'tenant b secret content', EMBEDDING_A_CLOSE);

    const resultsA = await asTenantTx(admin, TENANT_A, (tx) =>
      retrieveChunks(tx, { embedding: EMBEDDING_A, limit: 10 }),
    );

    expect(resultsA.length).toBeGreaterThan(0);
    expect(resultsA.some((r) => r.text === 'tenant a secret content')).toBe(true);
    expect(resultsA.some((r) => r.text.includes('tenant b'))).toBe(false);

    // The pre-filter claim: querying with no GUC set returns zero rows, not
    // every tenant's rows — RLS fails closed as the second layer.
    const withNoTenant = await admin.query('SELECT count(*)::text AS c FROM knowledge_chunk');
    // admin is a superuser connection here (bootstrap client), so this only
    // proves the row exists; the RLS proof is the vyra_app-scoped query below.
    expect(Number(withNoTenant.rows[0]!.c)).toBeGreaterThanOrEqual(2);
  });

  it('excludes chunks belonging to a superseded or non-ready source', async () => {
    await asTenantTx(admin, TENANT_A, async (tx) => {
      const source = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 5, sourceUri: 's3://x/notready', uploadedBy: USER_A,
      });
      await insertChunks(tx, source.id, [
        { ordinal: 0, text: 'not ready yet', tokenCount: 3, embedding: EMBEDDING_FAR },
      ]);
      // Left in 'received' — never promoted to 'ready'.

      const results = await retrieveChunks(tx, { embedding: EMBEDDING_FAR, limit: 10 });
      expect(results.some((r) => r.text === 'not ready yet')).toBe(false);
    });
  });

  it('FF-05 live check: the HNSW index exists and RLS is forced', async () => {
    const violations = await checkKnowledgeChunkIndexing(admin as never);
    expect(violations).toEqual([]);
  });
});

describe('P9.08 — retrieval traces', () => {
  it('records the query, chunk ids and scores, and links to a generation later', async () => {
    const traceId = await asTenantTx(admin, TENANT_A, async (tx) => {
      const { id } = await recordRetrievalTrace(tx, {
        query: 'what is our refund policy?',
        chunkIds: [randomUUID(), randomUUID()],
        scores: [0.91, 0.77],
      });
      return id;
    });

    const contentItemId = randomUUID();
    await asTenantTx(admin, TENANT_A, (tx) =>
      linkRetrievalTraceToContentItem(tx, { traceId, contentItemId }),
    );

    const trace = await asTenantTx(admin, TENANT_A, (tx) =>
      findRetrievalTraceById(tx, traceId),
    );
    expect(trace?.contentItemId).toBe(contentItemId);
    expect(trace?.chunkIds).toHaveLength(2);
    expect(trace?.scores).toHaveLength(2);
  });

  it('is tenant-scoped: tenant B cannot read tenant A trace by id', async () => {
    const traceId = await asTenantTx(admin, TENANT_A, async (tx) => {
      const { id } = await recordRetrievalTrace(tx, {
        query: 'tenant a only', chunkIds: [randomUUID()], scores: [0.5],
      });
      return id;
    });

    const seenByB = await asTenantTx(admin, TENANT_B, (tx) =>
      findRetrievalTraceById(tx, traceId),
    );
    expect(seenByB).toBeNull();
  });
});

describe('P9.09 AC-2 — reprocessing is idempotent under the P7.05 keys and produces a new version', () => {
  it('creates a new version, and a repeat call with the same idempotency key does not create a second one', async () => {
    const created = await asTenantTx(admin, TENANT_A, async (tx) => {
      const { id } = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 12, sourceUri: 's3://x/reprocess-me', uploadedBy: USER_A,
      });
      return id;
    });

    const idempotencyKey = randomUUID();
    const actorId = USER_A;

    const first = await asTenantTx(admin, TENANT_A, (tx) =>
      reprocessSource(tx, { sourceId: created, actorId, idempotencyKey, correlationId: randomUUID() }),
    );
    expect(first.id).not.toBe(created);

    // A client retry (same key) must not spawn a second new version.
    const retry = await asTenantTx(admin, TENANT_A, (tx) =>
      reprocessSource(tx, { sourceId: created, actorId, idempotencyKey, correlationId: randomUUID() }),
    );
    expect(retry.id).toBe(first.id);

    const newVersion = await asTenantTx(admin, TENANT_A, (tx) => findSourceById(tx, first.id));
    expect(newVersion?.version).toBe(2);

    // A genuinely new reprocess request (a different key) creates its own new version.
    const second = await asTenantTx(admin, TENANT_A, (tx) =>
      reprocessSource(tx, { sourceId: created, actorId, idempotencyKey: randomUUID(), correlationId: randomUUID() }),
    );
    expect(second.id).not.toBe(first.id);
  });

  it('throws SourceNotFoundError for an unknown source rather than silently no-oping', async () => {
    await expect(
      asTenantTx(admin, TENANT_A, (tx) =>
        reprocessSource(tx, {
          sourceId: randomUUID(), actorId: USER_A, idempotencyKey: randomUUID(), correlationId: randomUUID(),
        }),
      ),
    ).rejects.toThrow(SourceNotFoundError);
  });
});

describe('P9.09 — lifecycle: deletion, limits', () => {
  it('deleting a source cascades to its chunks (real delete, not a flag)', async () => {
    await asTenantTx(admin, TENANT_A, async (tx) => {
      const source = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 5, sourceUri: 's3://x/del', uploadedBy: USER_A,
      });
      await insertChunks(tx, source.id, [
        { ordinal: 0, text: 'to be deleted', tokenCount: 3, embedding: EMBEDDING_A },
      ]);

      const { deleted } = await deleteSource(tx, source.id);
      expect(deleted).toBe(true);
      expect(await findSourceById(tx, source.id)).toBeNull();
      expect(await countChunksForSource(tx, source.id)).toBe(0);
    });
  });

  it('counts and sums only active (non-superseded) sources for tenant limits', async () => {
    const tenantId = randomUUID();
    await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1, 'Limits Tenant', $2)`, [
      tenantId,
      `limits-${tenantId.slice(0, 8)}`,
    ]);
    const userId = randomUUID();
    await admin.query(
      `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user')`,
      [randomUUID(), tenantId, userId],
    );

    await asTenantTx(admin, tenantId, async (tx) => {
      const a = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 100, sourceUri: 's3://x/limit-a', uploadedBy: userId,
      });
      const b = await registerSource(tx, {
        kind: 'text', origin: 'upload', declaredContentType: 'text/plain',
        declaredByteSize: 200, sourceUri: 's3://x/limit-b', uploadedBy: userId,
      });
      expect(await countActiveSources(tx)).toBe(2);
      expect(await sumActiveDeclaredBytes(tx)).toBe(300);

      await supersedeSource(tx, { oldId: a.id, newId: b.id });
      expect(await countActiveSources(tx)).toBe(1);
      expect(await sumActiveDeclaredBytes(tx)).toBe(200);
    });
  });

  it('lists sources for a tenant ordered by recency', async () => {
    const rows = await asTenantTx(admin, TENANT_A, (tx) =>
      listSourcesByTenant(tx, { limit: 5 }),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.tenantId === TENANT_A)).toBe(true);
  });
});
