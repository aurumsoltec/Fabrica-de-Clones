import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import type { WorkflowEngine } from '../../../src/modules/workflow/application/engine';
import type { WorkflowCatalog } from '../../../src/modules/workflow/application/catalog';
import type { ContentItemRow } from '../../../src/modules/workflow/domain/content-item';
import { correlationId, internalActor, portalActor, seedSocialConnection, SYSTEM_ACTOR, type WorkflowFixture } from './fixtures';

/**
 * Walks the happy path from T01 up to (and including) `upTo`, returning the
 * resulting item plus every id a later transition's test needs. Each
 * transition's own class-5 suite calls this to get a fresh item positioned
 * exactly where its "allowed actor" case starts, without re-deriving the
 * whole chain by hand — the chain itself is P8.04-P8.07's own logic, already
 * covered by this same walk's "allowed actor" assertions.
 */
export type TransitionId =
  | 'T01' | 'T02' | 'T03' | 'T04' | 'T05' | 'T06' | 'T07'
  | 'T08' | 'T09' | 'T10' | 'T11' | 'T11a' | 'T11b' | 'T11c' | 'T12'
  | 'T13' | 'T14' | 'T15' | 'T16'
  | 'T17' | 'T18' | 'T19' | 'T20' | 'T21' | 'T22' | 'T23';

export interface WalkState {
  item: ContentItemRow;
  requestId: string;
  briefingId: string;
  scriptId: string;
  voiceAttemptId: string;
  videoAttemptId: string;
  publicationId?: string;
  mediaAssetId?: string;
}

const ORDER: TransitionId[] = [
  'T01', 'T02', 'T03', 'T04', 'T05', 'T08', 'T09', 'T10', 'T11', 'T11a', 'T13', 'T15', 'T17', 'T18', 'T19',
];

export interface WalkOptions {
  admin: Client;
  engine: WorkflowEngine;
  catalog: WorkflowCatalog;
  fixture: WorkflowFixture;
}

/** Runs T01-T19's happy path (the "main line", excluding the alternate/terminal branches), stopping after `upTo`. */
export async function walkHappyPath(options: WalkOptions, upTo: TransitionId): Promise<WalkState> {
  const { admin, engine, catalog, fixture } = options;
  const stopIndex = ORDER.indexOf(upTo);
  if (stopIndex === -1) throw new Error(`walkHappyPath: "${upTo}" is not on the main-line order — use a dedicated helper`);

  const state: Partial<WalkState> = {};

  // T01 — create.
  let item = await engine.trigger(catalog.get('T01'), {
    tenantId: fixture.tenantId,
    actor: portalActor(fixture),
    contentItemId: null,
    correlationId: correlationId(),
    input: {
      objective: 'Walkthrough objective',
      channel: 'instagram',
      requestedBy: fixture.portalUserId,
      idempotencyKeyHeader: randomUUID(),
    },
  });
  state.item = item;
  state.requestId = item.requestId;
  if (stopIndex === 0) return state as WalkState;

  // T02 — enqueue briefing job.
  item = await engine.trigger(catalog.get('T02'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: {},
  });
  // A briefing row P10 would have written — seeded directly, matching T03's
  // own contract. Prepared *before* the stopIndex check: a caller stopping
  // here is testing T03, which needs a briefingId to call with.
  const briefingId = await seedBriefing(admin, fixture, state.requestId!);
  state.briefingId = briefingId;
  if (stopIndex === 1) return { ...state, item } as WalkState;

  // T03 — briefing persisted -> SCRIPTING.
  item = await engine.trigger(catalog.get('T03'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
    input: { briefingId },
  });
  // A script v1 P10 would have written — seeded directly, matching T04's own
  // contract; prepared before the stopIndex check for the same reason.
  const scriptId = await seedScript(admin, fixture, item.id, 1);
  state.scriptId = scriptId;
  if (stopIndex === 2) return { ...state, item } as WalkState;

  // T04 — present script -> SCRIPT_REVIEW.
  item = await engine.trigger(catalog.get('T04'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
    input: { scriptId, outputValidatorPassed: true },
  });
  if (stopIndex === 3) return { ...state, item } as WalkState;

  // T05 — portal approves -> SCRIPT_APPROVED.
  item = await engine.trigger(catalog.get('T05'), {
    tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
    input: { scriptId },
  });
  if (stopIndex === 4) return { ...state, item } as WalkState;

  // T08 — reserve + create voice attempt -> VOICE_GENERATION.
  item = await engine.trigger(catalog.get('T08'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
    input: {
      scriptVersionId: scriptId,
      voiceCloneId: fixture.voiceCloneId,
      identityOwnerId: fixture.identityOwnerId,
      requestedUse: fixture.requestedUse,
      estimatedDurationSeconds: 60,
      params: { walkthrough: true },
    },
  });
  const voiceAttempt = await admin.query<{ id: string }>(
    `SELECT id FROM generation_attempt WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'voice'`,
    [fixture.tenantId, item.id],
  );
  const voiceAttemptId = voiceAttempt.rows[0]!.id;
  state.voiceAttemptId = voiceAttemptId;
  if (stopIndex === 5) return { ...state, item } as WalkState;

  // Simulate the voice provider completing (out of scope per NG1 — asserted directly).
  await simulateAttemptCompleted(admin, fixture, voiceAttemptId, { producedDurationSeconds: 58, providerAssetRef: 'mock-audio-ref' });

  // T09 — audio ingested -> RENDER_QUEUED.
  item = await engine.trigger(catalog.get('T09'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
    input: { voiceAttemptId },
  });
  const videoAttempt = await admin.query<{ id: string }>(
    `SELECT id FROM generation_attempt WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'video'`,
    [fixture.tenantId, item.id],
  );
  const videoAttemptId = videoAttempt.rows[0]!.id;
  state.videoAttemptId = videoAttemptId;
  if (stopIndex === 6) return { ...state, item } as WalkState;

  // T10 — submit render -> RENDERING.
  item = await engine.trigger(catalog.get('T10'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
    input: {
      videoAttemptId, engine: fixture.engine,
      identityOwnerId: fixture.identityOwnerId, requestedUse: fixture.requestedUse,
    },
  });
  if (stopIndex === 7) return { ...state, item } as WalkState;

  // T11 — provider reports completed billable generation -> INGESTING.
  item = await engine.trigger(catalog.get('T11'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
    input: {
      attemptId: videoAttemptId, producedDurationSeconds: 62, providerAssetRef: 'mock-video-ref',
      provider: 'mock', cost: { amountMicros: 1_000_000n, currency: 'USD' },
    },
  });
  if (stopIndex === 8) return { ...state, item } as WalkState;

  // T11a — asset copied and checksummed -> QA.
  item = await engine.trigger(catalog.get('T11a'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
    input: { attemptId: videoAttemptId, s3Key: `tenants/${fixture.tenantId}/walkthrough.mp4`, bytes: 4096, checksum: 'deadbeef', durationSeconds: 62 },
  });
  state.mediaAssetId = item.mediaAssetId ?? undefined;
  if (stopIndex === 9) return { ...state, item } as WalkState;

  // T13 — QA_REVIEWER passes -> VIDEO_REVIEW.
  item = await engine.trigger(catalog.get('T13'), {
    tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(),
    input: { attemptId: videoAttemptId },
  });
  if (stopIndex === 10) return { ...state, item } as WalkState;

  // T15 — portal approves -> READY.
  item = await engine.trigger(catalog.get('T15'), {
    tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
    input: { attemptId: videoAttemptId },
  });
  if (stopIndex === 11) return { ...state, item } as WalkState;

  // T17 — schedule -> SCHEDULED. `scheduled_publication.channel_id` FKs to
  // `social_connection` (migration 0026, P13.02) — a real row must exist
  // before T17's effect can insert the schedule.
  const channelId = await seedSocialConnection(admin, fixture.tenantId);
  const scheduledFor = new Date(Date.now() + 60_000).toISOString();
  item = await engine.trigger(catalog.get('T17'), {
    tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
    input: { channelId, scheduledFor, mode: 'manual', channelConnected: true },
  });
  const publication = await admin.query<{ id: string }>(
    `SELECT id FROM scheduled_publication WHERE tenant_id = $1 AND content_item_id = $2`,
    [fixture.tenantId, item.id],
  );
  const publicationId = publication.rows[0]!.id;
  state.publicationId = publicationId;
  if (stopIndex === 12) return { ...state, item } as WalkState;

  // The schedule must be due for T18 — backdate it directly (test-only shortcut around real-time waiting).
  await admin.query(`UPDATE scheduled_publication SET scheduled_for = now() - interval '1 minute' WHERE id = $1`, [publicationId]);

  // T18 — dispatch -> PUBLISHING.
  item = await engine.trigger(catalog.get('T18'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
    input: { publicationId, tokenValid: true },
  });
  if (stopIndex === 13) return { ...state, item } as WalkState;

  // T19 — platform returns a post id -> PUBLISHED.
  item = await engine.trigger(catalog.get('T19'), {
    tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
    input: { publicationId, externalPostId: 'mock-post-1' },
  });
  return { ...state, item } as WalkState;
}

/** The briefing row P10 would persist between T02 and T03. */
export async function seedBriefing(admin: Client, fixture: WorkflowFixture, requestId: string): Promise<string> {
  const id = randomUUID();
  await admin.query(`INSERT INTO briefing (id, tenant_id, request_id, body) VALUES ($1, $2, $3, $4)`, [
    id, fixture.tenantId, requestId, 'Walkthrough briefing body',
  ]);
  return id;
}

/** The script row P10 would persist between T03 and T04 (or T07's own revision). */
export async function seedScript(
  admin: Client,
  fixture: WorkflowFixture,
  contentItemId: string,
  versionNumber: number,
): Promise<string> {
  const id = randomUUID();
  await admin.query(
    `INSERT INTO script (id, tenant_id, content_item_id, version_number, body, word_count, estimated_duration_seconds)
     VALUES ($1, $2, $3, $4, 'Walkthrough script body', 4, 30)`,
    [id, fixture.tenantId, contentItemId, versionNumber],
  );
  return id;
}

/** Simulates a provider (P11, out of scope) reporting a completed billable generation. */
export async function simulateAttemptCompleted(
  admin: Client,
  fixture: WorkflowFixture,
  attemptId: string,
  fields: { producedDurationSeconds: number; providerAssetRef: string },
): Promise<void> {
  await admin.query(
    `UPDATE generation_attempt SET status = 'completed', completed_at = now(), produced_duration_seconds = $3, provider_asset_ref = $4
      WHERE tenant_id = $1 AND id = $2`,
    [fixture.tenantId, attemptId, fields.producedDurationSeconds, fields.providerAssetRef],
  );
}

/** Simulates a provider (P11, out of scope) reporting a submission (status='submitted'). */
export async function simulateAttemptSubmitted(admin: Client, fixture: WorkflowFixture, attemptId: string): Promise<void> {
  await admin.query(
    `UPDATE generation_attempt SET status = 'submitted' WHERE tenant_id = $1 AND id = $2`,
    [fixture.tenantId, attemptId],
  );
}
