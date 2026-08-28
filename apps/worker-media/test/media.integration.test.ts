import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, runMigrations, withTenant, type TenantTransaction, type VyraDatabase } from '@vyra/database';
import { MOCK_PORTS, ProviderError, type VideoProvider } from '@vyra/providers';
import type { ProviderJobState } from '@vyra/contracts';
import { teeForChecksum } from '../src/media/checksum-stream';
import { synthesizeVoice, VoiceCloneNotReadyError } from '../src/media/voice-synthesis';
import { ingestAudioToS3, markVoiceAttemptIngested } from '../src/media/audio-ingestion';
import { assertEngineCapability, CapabilityUnsupportedError } from '../src/media/capability';
import { buildRenderRequest, submitRenderIfCapable, alreadySubmittedJobId } from '../src/media/video-render';
import { findRenderingAttempt, pollRenderStatus } from '../src/media/render-polling';
import { RenderReconciliationSource, reconcileAllTenants } from '../src/media/render-reconciler';
import { ingestVideoToS3, recordIngestionAttempt } from '../src/media/video-ingestion';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from '../../../test/support/ephemeral-postgres-p11';

/**
 * P11.01-P11.07 verification gates — the voice/video generation pipeline
 * against real PostgreSQL and the P4 mock providers (FF-08 — no billable call).
 */

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', 'packages', 'database', 'migrations');
const pg = startEphemeralPostgres();

const TENANT = randomUUID();
const USER = randomUUID();

let adminUrl: string;
let dbName: string;
let admin: Client;
let db: VyraDatabase;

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
  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'Media Tenant','media-t')`, [TENANT]);
  await admin.query(`INSERT INTO "user" (id, type, email, password_hash) VALUES ($1,'portal',$2,'unused')`, [
    USER, `${USER}@example.com`,
  ]);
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

async function tx<T>(fn: (tx: TenantTransaction) => Promise<T>, tenantId: string = TENANT): Promise<T> {
  return withTenant(db, { tenantId }, fn);
}

/** A fresh tenant — needed by any test seeding its own `digital_twin` (at most one live twin per tenant). */
async function seedTenant(): Promise<{ tenantId: string; userId: string }> {
  const tenantId = randomUUID();
  const userId = randomUUID();
  await admin.query('INSERT INTO tenant (id, name, slug) VALUES ($1, $2, $3)', [tenantId, 'Media Fixture', `media-${tenantId}`]);
  await admin.query(`INSERT INTO "user" (id, type, email, password_hash) VALUES ($1,'portal',$2,'unused')`, [
    userId, `${userId}@example.com`,
  ]);
  await admin.query('INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,\'portal_user\')', [
    randomUUID(), tenantId, userId,
  ]);
  return { tenantId, userId };
}

async function seedConsent(tenantId: string = TENANT, userId: string = USER): Promise<{ identityOwnerId: string; consentId: string }> {
  const identityOwnerId = randomUUID();
  const consentId = randomUUID();
  await admin.query('INSERT INTO identity_owner (id, tenant_id, full_name) VALUES ($1, $2, $3)', [
    identityOwnerId, tenantId, 'Media Fixture Owner',
  ]);
  await admin.query(
    `INSERT INTO consent (id, tenant_id, identity_owner_id, scope, consent_version, evidence_ref, valid_from, granted_by)
     VALUES ($1, $2, $3, $4::jsonb, 1, 'fixture', now() - interval '1 day', $5)`,
    [consentId, tenantId, identityOwnerId, JSON.stringify({ allowedUses: ['marketing_video'] }), userId],
  );
  return { identityOwnerId, consentId };
}

async function seedVoiceClone(
  tenantId: string, consentId: string, status: 'ready' | 'draft' = 'ready',
): Promise<string> {
  const id = randomUUID();
  await admin.query(
    `INSERT INTO voice_clone (id, tenant_id, provider_ref, kind, status, consent_id, verification_state)
     VALUES ($1, $2, $3::jsonb, 'INSTANT', $4, $5, 'not_required')`,
    [id, tenantId, JSON.stringify({ vendor: 'mock', externalId: `clone-${id}` }), status, consentId],
  );
  return id;
}

async function seedDigitalTwin(tenantId: string, consentId: string, engine: string, supported: boolean): Promise<string> {
  const snapshotId = randomUUID();
  await admin.query(
    `INSERT INTO provider_capability_snapshot (id, provider_ref, capabilities)
     VALUES ($1, $2::jsonb, $3::jsonb)`,
    [snapshotId, JSON.stringify({ vendor: 'mock', externalId: 'twin-fixture' }), JSON.stringify([{ name: engine, supported }])],
  );
  const twinId = randomUUID();
  await admin.query(
    `INSERT INTO digital_twin (id, tenant_id, provider_ref, engine, status, capability_snapshot_id, consent_id)
     VALUES ($1, $2, $3::jsonb, $4, 'active', $5, $6)`,
    [twinId, tenantId, JSON.stringify({ vendor: 'mock', externalId: 'twin-fixture' }), engine, snapshotId, consentId],
  );
  return twinId;
}

async function seedContentItem(tenantId: string = TENANT, userId: string = USER): Promise<{ requestId: string; contentItemId: string }> {
  const requestId = randomUUID();
  const contentItemId = randomUUID();
  await admin.query(
    `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by)
     VALUES ($1, $2, 'grow signups', 'instagram_reels', $3)`,
    [requestId, tenantId, userId],
  );
  await admin.query('INSERT INTO content_item (id, tenant_id, request_id) VALUES ($1, $2, $3)', [
    contentItemId, tenantId, requestId,
  ]);
  return { requestId, contentItemId };
}

async function seedVoiceAttempt(tenantId: string, contentItemId: string, attemptNumber = 1): Promise<string> {
  const id = randomUUID();
  await admin.query(
    `INSERT INTO generation_attempt (id, tenant_id, content_item_id, attempt_number, kind, idempotency_key)
     VALUES ($1, $2, $3, $4, 'voice', $5)`,
    [id, tenantId, contentItemId, attemptNumber, `voice-${id}`],
  );
  return id;
}

async function seedVideoAttempt(
  tenantId: string, contentItemId: string, voiceAttemptId: string, attemptNumber = 1,
): Promise<string> {
  const id = randomUUID();
  await admin.query(
    `INSERT INTO generation_attempt (id, tenant_id, content_item_id, attempt_number, kind, idempotency_key)
     VALUES ($1, $2, $3, $4, 'video', $5)`,
    [id, tenantId, contentItemId, attemptNumber, voiceAttemptId],
  );
  return id;
}

describe('P11.01 — ElevenLabs synthesis adapter usage', () => {
  it('AC-3, FF-12 — refuses synthesis before any provider call when the clone is not ready', async () => {
    const { consentId } = await seedConsent();
    await seedVoiceClone(TENANT, consentId, 'draft');
    const provider = MOCK_PORTS.voice();
    await expect(
      tx((t) => synthesizeVoice(t, { provider, script: 'hello', idempotencyKey: 'key-1' })),
    ).rejects.toThrow(VoiceCloneNotReadyError);
  });

  it('AC-1, AC-2 — synthesizes through the port for a ready clone (IVC)', async () => {
    const { consentId } = await seedConsent();
    await seedVoiceClone(TENANT, consentId, 'ready');
    const provider = MOCK_PORTS.voice();
    const { audio, voiceRef } = await tx((t) =>
      synthesizeVoice(t, { provider, script: 'hello world', idempotencyKey: 'key-2' }),
    );
    expect(audio.contentType).toBe('audio/mpeg');
    expect(voiceRef.vendor).toBe('mock');
  });

  it('AC-4 — a provider failure surfaces as the P4.02 taxonomy, unmapped', async () => {
    const { consentId } = await seedConsent();
    await seedVoiceClone(TENANT, consentId, 'ready');
    const provider = MOCK_PORTS.voice({ scenario: 'unavailable' });
    await expect(
      tx((t) => synthesizeVoice(t, { provider, script: 'x', idempotencyKey: 'key-3' })),
    ).rejects.toBeInstanceOf(ProviderError);
  });
});

describe('P11.02 — audio ingestion to S3', () => {
  it('AC-1, AC-3, FF-21 — streams to storage with a computed checksum, no local temp file', async () => {
    const before = readdirSync(tmpdir()).length;
    const provider = MOCK_PORTS.voice();
    const audio = await provider.synthesize({ voice: { vendor: 'mock', externalId: 'v1' }, text: 'hi', idempotencyKey: 'k' });
    const result = await ingestAudioToS3({ storage: MOCK_PORTS.storage(), audio, kind: 'audio' });
    expect(result.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.bytes).toBeGreaterThan(0);
    expect(readdirSync(tmpdir()).length).toBe(before); // AC-1/FF-21 — nothing new on local disk.
  });

  it('AC-4 — marks the voice attempt completed with the S3 reference, for T09 to consult', async () => {
    const { contentItemId } = await seedContentItem();
    const attemptId = await seedVoiceAttempt(TENANT, contentItemId);
    await tx((t) => markVoiceAttemptIngested(t, { attemptId, providerRef: { vendor: 'mock', externalId: 'audio-ref-1' } }));

    const row = await tx((t) => t.client.query('SELECT status, provider_asset_ref FROM generation_attempt WHERE id = $1', [attemptId]));
    expect(row.rows[0].status).toBe('completed');
    expect(row.rows[0].provider_asset_ref).toBe('audio-ref-1');
  });

  it('the checksum tee reads the source once and yields a fresh replay stream', async () => {
    const source = { contentType: 'audio/mpeg', body: (async function* () { yield new TextEncoder().encode('abc'); yield new TextEncoder().encode('def'); })() };
    const { stream, result } = await teeForChecksum(source);
    const collected: string[] = [];
    for await (const chunk of stream.body) collected.push(new TextDecoder().decode(chunk));
    expect(collected).toEqual(['abc', 'def']);
    const { bytes } = await result;
    expect(bytes).toBe(6);
  });
});

describe('P11.03 — capability check (ASM-HG01)', () => {
  it('AC-3 — refuses submission when the twin does not support the requested engine', async () => {
    const { tenantId, userId } = await seedTenant();
    const { consentId } = await seedConsent(tenantId, userId);
    await seedDigitalTwin(tenantId, consentId, 'avatar-v', false);
    await expect(tx((t) => assertEngineCapability(t, 'avatar-v'), tenantId)).rejects.toBeInstanceOf(CapabilityUnsupportedError);
  });

  it('allows submission when the twin supports the requested engine', async () => {
    const { tenantId, userId } = await seedTenant();
    const { consentId } = await seedConsent(tenantId, userId);
    await seedDigitalTwin(tenantId, consentId, 'avatar-iii', true);
    await expect(tx((t) => assertEngineCapability(t, 'avatar-iii'), tenantId)).resolves.toBeUndefined();
  });
});

describe('P11.03/P11.04 — render request building and idempotent submission', () => {
  it('AC-2 (P11.03) — exactly one audio field on the request, never a url/asset-id union', () => {
    const request = buildRenderRequest({
      avatar: { vendor: 'mock', externalId: 'twin-1' },
      audio: { vendor: 'mock', externalId: 'audio-1' },
      script: 'a script',
      idempotencyKey: 'sha-key',
    });
    expect(Object.keys(request).filter((k) => k.toLowerCase().includes('audio'))).toEqual(['audio']);
  });

  it('AC-3 (P11.03) — capability-gated before .submit is ever called', async () => {
    const { tenantId, userId } = await seedTenant();
    const { consentId } = await seedConsent(tenantId, userId);
    await seedDigitalTwin(tenantId, consentId, 'avatar-v', false);
    let submitCalled = false;
    const provider: VideoProvider = {
      submit: async () => { submitCalled = true; return { vendor: 'mock', externalId: 'job-1' }; },
      poll: async () => ({ status: 'succeeded' }) as unknown as ProviderJobState,
      fetchAsset: async () => ({ contentType: 'video/mp4', body: (async function* () {})() }),
    };
    await expect(
      tx(
        (t) =>
          submitRenderIfCapable(t, {
            provider,
            engine: 'avatar-v',
            request: buildRenderRequest({
              avatar: { vendor: 'mock', externalId: 'a' }, audio: { vendor: 'mock', externalId: 'b' },
              script: 's', idempotencyKey: 'k',
            }),
          }),
        tenantId,
      ),
    ).rejects.toBeInstanceOf(CapabilityUnsupportedError);
    expect(submitCalled).toBe(false);
  });

  it('AC-2 (P11.04) — a stored providerJobId means "poll, never resubmit"', async () => {
    const { contentItemId } = await seedContentItem();
    const voiceAttemptId = await seedVoiceAttempt(TENANT, contentItemId);
    const videoAttemptId = await seedVideoAttempt(TENANT, contentItemId, voiceAttemptId);

    expect(await tx((t) => alreadySubmittedJobId(t, videoAttemptId))).toBeNull();

    await admin.query(
      `UPDATE generation_attempt SET status = 'submitted', provider_job_id = $2 WHERE id = $1`,
      [videoAttemptId, 'job-already-submitted'],
    );

    expect(await tx((t) => alreadySubmittedJobId(t, videoAttemptId))).toBe('job-already-submitted');
  });
});

describe('P11.05 — polling and webhook reconciliation (ADR-0031)', () => {
  it('AC-1 — resolves status by polling', async () => {
    const provider = MOCK_PORTS.video();
    const state = await pollRenderStatus(provider, { vendor: 'mock', externalId: 'job-x' });
    expect(state.status).toBeDefined();
  });

  it('findRenderingAttempt only returns an attempt that is genuinely submitted with a job id', async () => {
    const { contentItemId } = await seedContentItem();
    const voiceAttemptId = await seedVoiceAttempt(TENANT, contentItemId);
    const videoAttemptId = await seedVideoAttempt(TENANT, contentItemId, voiceAttemptId);
    expect(await tx((t) => findRenderingAttempt(t, videoAttemptId))).toBeNull();

    await admin.query(`UPDATE generation_attempt SET status = 'submitted', provider_job_id = $2 WHERE id = $1`, [
      videoAttemptId, 'job-y',
    ]);
    const found = await tx((t) => findRenderingAttempt(t, videoAttemptId));
    expect(found).toEqual({ id: videoAttemptId, providerJobId: 'job-y' });
  });
});

describe('P11.05/P11.06 — the render reconciler never resubmits', () => {
  it('resolves a completed job via poll only, and reports "still-pending" otherwise', async () => {
    // A fresh, isolated tenant — other tests in this file leave their own
    // 'submitted' video attempts behind on TENANT, which would otherwise be
    // picked up by this reconciliation pass too.
    const { tenantId, userId } = await seedTenant();

    const done = await seedContentItem(tenantId, userId);
    const doneVoiceId = await seedVoiceAttempt(tenantId, done.contentItemId);
    const doneId = await seedVideoAttempt(tenantId, done.contentItemId, doneVoiceId);
    await admin.query(`UPDATE generation_attempt SET status = 'submitted', provider_job_id = $2 WHERE id = $1`, [doneId, 'succeeded-job']);

    const pending = await seedContentItem(tenantId, userId);
    const pendingVoiceId = await seedVoiceAttempt(tenantId, pending.contentItemId);
    const pendingId = await seedVideoAttempt(tenantId, pending.contentItemId, pendingVoiceId);
    await admin.query(`UPDATE generation_attempt SET status = 'submitted', provider_job_id = $2 WHERE id = $1`, [pendingId, 'pending-job']);

    let submitCalled = false;
    const resolvedOutcomes: string[] = [];
    const provider: VideoProvider = {
      submit: async () => { submitCalled = true; return { vendor: 'mock', externalId: 'never' }; },
      poll: async (ref) => ({ status: ref.externalId === 'succeeded-job' ? 'succeeded' : 'processing' }) as unknown as ProviderJobState,
      fetchAsset: async () => ({ contentType: 'video/mp4', body: (async function* () {})() }),
    };
    const source = new RenderReconciliationSource({
      provider,
      onResolved: async (item, outcome) => { resolvedOutcomes.push(`${item.id}:${outcome}`); },
    });

    const results = await reconcileAllTenants(db, source, { limit: 10 });
    const mine = results.find((r) => r.tenantId === tenantId)!;

    expect(mine.resolved).toBe(1);
    expect(mine.stillPending).toBe(1);
    expect(resolvedOutcomes).toEqual([`${doneId}:succeeded`]);
    expect(submitCalled).toBe(false); // G-5 / FF-32 — never resubmits.
  });
});

describe('P11.06 — video ingestion into VYRA-owned S3', () => {
  it('AC-1 — checksum-verified copy, streamed with no local temp file', async () => {
    const before = readdirSync(tmpdir()).length;
    const result = await ingestVideoToS3({
      storage: MOCK_PORTS.storage(),
      videoProvider: MOCK_PORTS.video(),
      jobRef: { vendor: 'mock', externalId: 'job-z' },
      kind: 'video',
      durationSeconds: 42,
    });
    expect(result.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.bytes).toBeGreaterThan(0);
    expect(readdirSync(tmpdir()).length).toBe(before);
  });

  it('AC-2 (P11.06) — recordIngestionAttempt is idempotent per attempt', async () => {
    const { contentItemId } = await seedContentItem();
    const voiceAttemptId = await seedVoiceAttempt(TENANT, contentItemId);
    const attemptId = await seedVideoAttempt(TENANT, contentItemId, voiceAttemptId);

    const first = await tx((t) => recordIngestionAttempt(t, { attemptId, providerAssetRef: 'ref-1' }));
    const second = await tx((t) => recordIngestionAttempt(t, { attemptId, providerAssetRef: 'ref-1' }));
    expect(second.id).toBe(first.id);
  });
});
