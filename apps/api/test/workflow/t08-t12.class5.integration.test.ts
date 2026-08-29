import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp, type TestAppOptions } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import {
  TransitionActorDeniedError,
  TransitionPreconditionFailedError,
} from '../../src/modules/workflow/domain/errors';
import { correlationId, internalActor, portalActor, seedWorkflowFixture, SYSTEM_ACTOR } from './support/fixtures';
import { simulateAttemptCompleted, walkHappyPath } from './support/walkthrough';

/**
 * P8.12 — class 5, T08-T12 and T11a/T11b/T11c. The highest-risk group: the
 * consumption rule (`workflows-state-machines.md` §2.4) and the ingestion
 * separation (ADR-0034) are load-bearing here, so the replay case doubles as
 * a consumption-correctness check (exactly one reservation/commit/attempt),
 * not only "the same row comes back."
 */

let current: TestApp | null = null;
async function app(options?: TestAppOptions): Promise<TestApp> {
  current = await bootTestApp(options);
  return current;
}
afterEach(async () => {
  await current?.close();
  current = null;
});
afterAll(() => stopHarness());

async function harness(t: TestApp) {
  const engine = t.app.get(WorkflowEngine);
  const catalog = t.app.get(WorkflowCatalog);
  const fixture = await seedWorkflowFixture(t);
  return { engine, catalog, fixture, admin: t.admin };
}

describe('T08 — SCRIPT_APPROVED -> VOICE_GENERATION', () => {
  it('allowed actor: system, reserves usage and creates a voice attempt', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T05');
    const advanced = await engine.trigger(catalog.get('T08'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: {
        scriptVersionId: scriptId, voiceCloneId: fixture.voiceCloneId, identityOwnerId: fixture.identityOwnerId,
        requestedUse: fixture.requestedUse, estimatedDurationSeconds: 60, params: {},
      },
    });
    expect(advanced.state).toBe('VOICE_GENERATION');
    const reservation = await admin.query(
      `SELECT status FROM usage_reservation WHERE tenant_id = $1 AND content_item_id = $2`, [fixture.tenantId, item.id],
    );
    expect(reservation.rows[0].status).toBe('held');
    const attempts = await admin.query(
      `SELECT COUNT(*) AS n, script_version_id FROM generation_attempt
        WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'voice' GROUP BY script_version_id`,
      [fixture.tenantId, item.id],
    );
    expect(Number(attempts.rows[0].n)).toBe(1);
    // P22.03 AC-5 — the attempt persists which script version it was generated from.
    expect(attempts.rows[0].script_version_id).toBe(scriptId);
  });

  it('denied actor: portal user may not trigger T08', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T05');
    await expect(
      engine.trigger(catalog.get('T08'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: {
          scriptVersionId: scriptId, voiceCloneId: fixture.voiceCloneId, identityOwnerId: fixture.identityOwnerId,
          requestedUse: fixture.requestedUse, estimatedDurationSeconds: 60, params: {},
        },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation / G-2: insufficient remaining capacity diverts (entitlement_exhausted)', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T05');
    let caught: unknown;
    try {
      await engine.trigger(catalog.get('T08'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: {
          scriptVersionId: scriptId, voiceCloneId: fixture.voiceCloneId, identityOwnerId: fixture.identityOwnerId,
          requestedUse: fixture.requestedUse, estimatedDurationSeconds: 999_999, params: {},
        },
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TransitionPreconditionFailedError);
    expect((caught as TransitionPreconditionFailedError).code).toBe('entitlement_exhausted');
    const reservation = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_reservation WHERE tenant_id = $1 AND content_item_id = $2`, [fixture.tenantId, item.id],
    );
    expect(Number(reservation.rows[0].n)).toBe(0); // no partial reservation left behind
  });

  it('repeat trigger: same key -> exactly one reservation and one attempt', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T05');
    const input = {
      scriptVersionId: scriptId, voiceCloneId: fixture.voiceCloneId, identityOwnerId: fixture.identityOwnerId,
      requestedUse: fixture.requestedUse, estimatedDurationSeconds: 60, params: {},
    };
    await engine.trigger(catalog.get('T08'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    await engine.trigger(catalog.get('T08'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    const attempts = await admin.query(
      `SELECT COUNT(*) AS n FROM generation_attempt WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'voice'`,
      [fixture.tenantId, item.id],
    );
    expect(Number(attempts.rows[0].n)).toBe(1);
    const reservations = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_reservation WHERE tenant_id = $1 AND content_item_id = $2`, [fixture.tenantId, item.id],
    );
    expect(Number(reservations.rows[0].n)).toBe(1);
  });
});

describe('T09 — VOICE_GENERATION -> RENDER_QUEUED', () => {
  it('allowed actor: system, audio asset ingested', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId, voiceAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T08');
    await simulateAttemptCompleted(admin, fixture, voiceAttemptId, { producedDurationSeconds: 58, providerAssetRef: 'mock-audio-ref' });
    const advanced = await engine.trigger(catalog.get('T09'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { voiceAttemptId },
    });
    expect(advanced.state).toBe('RENDER_QUEUED');
    // P22.03 AC-5 — the video attempt carries the same script version
    // forward from its triggering voice attempt: script version ->
    // generation attempt is traceable across both attempt kinds.
    const videoAttempt = await admin.query(
      `SELECT script_version_id FROM generation_attempt WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'video'`,
      [fixture.tenantId, item.id],
    );
    expect(videoAttempt.rows[0].script_version_id).toBe(scriptId);
  });

  it('denied actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, voiceAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T08');
    await simulateAttemptCompleted(admin, fixture, voiceAttemptId, { producedDurationSeconds: 58, providerAssetRef: 'mock-audio-ref' });
    await expect(
      engine.trigger(catalog.get('T09'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: { voiceAttemptId },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the voice attempt has not completed/ingested yet', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, voiceAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T08'); // not simulated
    await expect(
      engine.trigger(catalog.get('T09'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { voiceAttemptId },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: exactly one video attempt', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, voiceAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T08');
    await simulateAttemptCompleted(admin, fixture, voiceAttemptId, { producedDurationSeconds: 58, providerAssetRef: 'mock-audio-ref' });
    const input = { voiceAttemptId };
    await engine.trigger(catalog.get('T09'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    await engine.trigger(catalog.get('T09'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    const videoAttempts = await admin.query(
      `SELECT COUNT(*) AS n FROM generation_attempt WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'video'`,
      [fixture.tenantId, item.id],
    );
    expect(Number(videoAttempts.rows[0].n)).toBe(1);
  });
});

describe('T10 — RENDER_QUEUED -> RENDERING', () => {
  it('allowed actor: system, capability supported and consent active', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T09');
    const advanced = await engine.trigger(catalog.get('T10'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { videoAttemptId, engine: fixture.engine, identityOwnerId: fixture.identityOwnerId, requestedUse: fixture.requestedUse },
    });
    expect(advanced.state).toBe('RENDERING');
    const job = await admin.query(`SELECT COUNT(*) AS n FROM render_job WHERE tenant_id = $1 AND attempt_id = $2`, [fixture.tenantId, videoAttemptId]);
    expect(Number(job.rows[0].n)).toBe(1);
  });

  it('denied actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T09');
    await expect(
      engine.trigger(catalog.get('T10'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { videoAttemptId, engine: fixture.engine, identityOwnerId: fixture.identityOwnerId, requestedUse: fixture.requestedUse },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation / G-3: an unsupported engine capability is refused', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T09');
    let caught: unknown;
    try {
      await engine.trigger(catalog.get('T10'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { videoAttemptId, engine: 'nonexistent-engine', identityOwnerId: fixture.identityOwnerId, requestedUse: fixture.requestedUse },
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TransitionPreconditionFailedError);
    expect((caught as TransitionPreconditionFailedError).code).toBe('capability_unsupported');
  });

  it('repeat trigger: exactly one render_job', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T09');
    const input = { videoAttemptId, engine: fixture.engine, identityOwnerId: fixture.identityOwnerId, requestedUse: fixture.requestedUse };
    await engine.trigger(catalog.get('T10'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    await engine.trigger(catalog.get('T10'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    const jobs = await admin.query(`SELECT COUNT(*) AS n FROM render_job WHERE tenant_id = $1 AND attempt_id = $2`, [fixture.tenantId, videoAttemptId]);
    expect(Number(jobs.rows[0].n)).toBe(1);
  });
});

describe('T11 — RENDERING -> INGESTING (usage commit, final)', () => {
  it('allowed actor: system, commits usage and records provider cost', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');
    const advanced = await engine.trigger(catalog.get('T11'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId, producedDurationSeconds: 62, providerAssetRef: 'mock-video-ref', provider: 'mock', cost: { amountMicros: 1_000_000n, currency: 'USD' } },
    });
    expect(advanced.state).toBe('INGESTING');
    const commit = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND generation_attempt_id = $2 AND entry_type = 'commit'`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(Number(commit.rows[0].n)).toBe(1);
    const cost = await admin.query(`SELECT COUNT(*) AS n FROM provider_cost_entry WHERE generation_attempt_id = $1`, [videoAttemptId]);
    expect(Number(cost.rows[0].n)).toBe(1);
  });

  it('denied actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');
    await expect(
      engine.trigger(catalog.get('T11'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId, producedDurationSeconds: 62, providerAssetRef: 'ref', provider: 'mock', cost: { amountMicros: 1n, currency: 'USD' } },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the attempt was never submitted', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    // Item forced into RENDERING (T11's own eligible "from" state) directly,
    // with the attempt left 'pending' — reaching RENDERING through the
    // engine (T10) always marks the attempt submitted as part of the same
    // effect, so this specific combination can only be constructed directly.
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T09');
    // FF-06: test fixture — bypass the engine to isolate T11's precondition from its state guard.
    await admin.query(`UPDATE content_item SET state = 'RENDERING' WHERE id = $1`, [item.id]);
    await expect(
      engine.trigger(catalog.get('T11'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId, producedDurationSeconds: 62, providerAssetRef: 'ref', provider: 'mock', cost: { amountMicros: 1n, currency: 'USD' } },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('EX-P8-04 / repeat trigger: exactly one commit — usage is never double-charged', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');
    const input = { attemptId: videoAttemptId, producedDurationSeconds: 62, providerAssetRef: 'mock-video-ref', provider: 'mock', cost: { amountMicros: 1_000_000n, currency: 'USD' } };
    await engine.trigger(catalog.get('T11'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    await engine.trigger(catalog.get('T11'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    const commits = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND generation_attempt_id = $2 AND entry_type = 'commit'`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(Number(commits.rows[0].n)).toBe(1);
  });
});

describe('T11a — INGESTING -> QA', () => {
  it('allowed actor: system, asset copied and checksummed', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');
    const advanced = await engine.trigger(catalog.get('T11a'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId, s3Key: 'k', bytes: 10, checksum: 'c', durationSeconds: 62 },
    });
    expect(advanced.state).toBe('QA');
    expect(advanced.mediaAssetId).not.toBeNull();
  });

  it('denied actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');
    await expect(
      engine.trigger(catalog.get('T11a'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId, s3Key: 'k', bytes: 10, checksum: 'c', durationSeconds: 62 },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the attempt is not a completed billable generation', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    // Item forced into INGESTING (T11a's own eligible "from" state) directly,
    // with the attempt left 'submitted' — reaching INGESTING through the
    // engine (T11) always marks the attempt completed as part of the same
    // effect, so this specific combination can only be constructed directly.
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');
    // FF-06: test fixture — bypass the engine to isolate T11a's precondition from its state guard.
    await admin.query(`UPDATE content_item SET state = 'INGESTING' WHERE id = $1`, [item.id]);
    await expect(
      engine.trigger(catalog.get('T11a'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId, s3Key: 'k', bytes: 10, checksum: 'c', durationSeconds: 62 },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: exactly one media_asset', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');
    const input = { attemptId: videoAttemptId, s3Key: 'k', bytes: 10, checksum: 'c', durationSeconds: 62 };
    await engine.trigger(catalog.get('T11a'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    await engine.trigger(catalog.get('T11a'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    const assets = await admin.query(`SELECT COUNT(*) AS n FROM media_asset WHERE tenant_id = $1`, [fixture.tenantId]);
    expect(Number(assets.rows[0].n)).toBe(1);
  });
});

describe('T11b — INGESTING -> BLOCKED(ingestion_failed)', () => {
  it('allowed actor: system, retry budget exhausted — usage stays committed, no release', async () => {
    const t = await app({ workflowCatalogOverrides: { ingestionRetryBudget: 0 } });
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');
    const advanced = await engine.trigger(catalog.get('T11b'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { attemptId: videoAttemptId, error: 'copy failed' },
    });
    expect(advanced.state).toBe('BLOCKED');
    expect(advanced.blockedReasonCode).toBe('ingestion_failed');
    // EX-P8-05 — usage stays committed; no second render is submitted.
    const commit = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND generation_attempt_id = $2 AND entry_type = 'commit'`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(Number(commit.rows[0].n)).toBe(1);
    const attempts = await admin.query(`SELECT COUNT(*) AS n FROM generation_attempt WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'video'`, [fixture.tenantId, item.id]);
    expect(Number(attempts.rows[0].n)).toBe(1); // no second render attempt
  });

  it('denied actor: portal user', async () => {
    const t = await app({ workflowCatalogOverrides: { ingestionRetryBudget: 0 } });
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');
    await expect(
      engine.trigger(catalog.get('T11b'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: { attemptId: videoAttemptId, error: 'x' },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the retry budget is not yet exhausted', async () => {
    const t = await app(); // default budget (3)
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');
    await expect(
      engine.trigger(catalog.get('T11b'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { attemptId: videoAttemptId, error: 'x' },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: item stays BLOCKED, no duplicate ingestion row', async () => {
    const t = await app({ workflowCatalogOverrides: { ingestionRetryBudget: 0 } });
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');
    const input = { attemptId: videoAttemptId, error: 'copy failed' };
    await engine.trigger(catalog.get('T11b'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    await engine.trigger(catalog.get('T11b'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    const ingestions = await admin.query(`SELECT COUNT(*) AS n FROM asset_ingestion WHERE tenant_id = $1 AND attempt_id = $2`, [fixture.tenantId, videoAttemptId]);
    expect(Number(ingestions.rows[0].n)).toBe(1);
  });
});

describe('T11c — BLOCKED(ingestion_failed) -> INGESTING (operator retry)', () => {
  async function toBlocked(t: TestApp) {
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');
    const blocked = await engine.trigger(catalog.get('T11b'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { attemptId: videoAttemptId, error: 'copy failed' },
    });
    return { engine, catalog, fixture, admin, item: blocked, videoAttemptId };
  }

  it('allowed actor: OPERATIONS_MANAGER retries ingestion using the preserved reference', async () => {
    const t = await app({ workflowCatalogOverrides: { ingestionRetryBudget: 0 } });
    const { engine, catalog, fixture, admin, item, videoAttemptId } = await toBlocked(t);
    const advanced = await engine.trigger(catalog.get('T11c'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'OPERATIONS_MANAGER'), contentItemId: item.id, correlationId: correlationId(), input: { attemptId: videoAttemptId },
    });
    expect(advanced.state).toBe('INGESTING');
    expect(advanced.blockedReasonCode).toBeNull();
    const ingestion = await admin.query(`SELECT attempts FROM asset_ingestion WHERE tenant_id = $1 AND attempt_id = $2`, [fixture.tenantId, videoAttemptId]);
    expect(ingestion.rows[0].attempts).toBe(1);
  });

  it('denied actor: portal user may not retry ingestion — only OPERATIONS_MANAGER', async () => {
    const t = await app({ workflowCatalogOverrides: { ingestionRetryBudget: 0 } });
    const { engine, catalog, fixture, item, videoAttemptId } = await toBlocked(t);
    await expect(
      engine.trigger(catalog.get('T11c'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: { attemptId: videoAttemptId },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: T11c only retries an ingestion_failed block, not another reason', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const bareItemId = randomUUID();
    const requestId = randomUUID();
    await admin.query(`INSERT INTO content_request (id, tenant_id, objective, channel, requested_by) VALUES ($1,$2,'x','instagram',$3)`, [requestId, fixture.tenantId, fixture.portalUserId]);
    await admin.query(
      `INSERT INTO content_item (id, tenant_id, request_id, state, blocked_reason_code) VALUES ($1,$2,$3,'BLOCKED','consent_revoked')`,
      [bareItemId, fixture.tenantId, requestId],
    );
    await expect(
      engine.trigger(catalog.get('T11c'), {
        tenantId: fixture.tenantId, actor: internalActor(fixture, 'OPERATIONS_MANAGER'), contentItemId: bareItemId, correlationId: correlationId(), input: { attemptId: randomUUID() },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: attempts increments once, not twice', async () => {
    const t = await app({ workflowCatalogOverrides: { ingestionRetryBudget: 0 } });
    const { engine, catalog, fixture, admin, item, videoAttemptId } = await toBlocked(t);
    const input = { attemptId: videoAttemptId };
    await engine.trigger(catalog.get('T11c'), { tenantId: fixture.tenantId, actor: internalActor(fixture, 'OPERATIONS_MANAGER'), contentItemId: item.id, correlationId: correlationId(), input });
    await engine.trigger(catalog.get('T11c'), { tenantId: fixture.tenantId, actor: internalActor(fixture, 'OPERATIONS_MANAGER'), contentItemId: item.id, correlationId: correlationId(), input });
    const ingestion = await admin.query(`SELECT attempts FROM asset_ingestion WHERE tenant_id = $1 AND attempt_id = $2`, [fixture.tenantId, videoAttemptId]);
    expect(ingestion.rows[0].attempts).toBe(1);
  });
});

describe('T12 — RENDERING -> FAILED (no completed billable generation)', () => {
  it('allowed actor: system, releases the reservation', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');
    const advanced = await engine.trigger(catalog.get('T12'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { attemptId: videoAttemptId, failureClass: 'ProviderTimeout' },
    });
    expect(advanced.state).toBe('FAILED');
    const reservation = await admin.query(`SELECT status FROM usage_reservation WHERE tenant_id = $1 AND content_item_id = $2`, [fixture.tenantId, item.id]);
    expect(reservation.rows[0].status).toBe('released');

    // P16.06 AC-1 — "generation failed" is one of FR-NT01's eight triggers.
    const notified = await admin.query(
      `SELECT recipient_ref, status FROM notification WHERE tenant_id = $1 AND kind = 'generation_failed'`,
      [fixture.tenantId],
    );
    expect(notified.rowCount).toBe(1);
    expect(notified.rows[0].recipient_ref).toBe(fixture.portalUserId);
  });

  it('denied actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');
    await expect(
      engine.trigger(catalog.get('T12'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: { attemptId: videoAttemptId, failureClass: 'x' },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the attempt already reported a completed billable generation', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    // Item stays in RENDERING (T12's own eligible "from" state) while the
    // attempt itself is marked completed directly — walking to T11 would
    // also advance the item past RENDERING, which would trip the *state*
    // guard before ever reaching T12's own precondition.
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');
    await simulateAttemptCompleted(admin, fixture, videoAttemptId, { producedDurationSeconds: 62, providerAssetRef: 'mock-video-ref' });
    await expect(
      engine.trigger(catalog.get('T12'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { attemptId: videoAttemptId, failureClass: 'x' },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: released exactly once', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');
    const input = { attemptId: videoAttemptId, failureClass: 'ProviderTimeout' };
    await engine.trigger(catalog.get('T12'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    await engine.trigger(catalog.get('T12'), { tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input });
    const releases = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND generation_attempt_id = $2 AND entry_type = 'release'`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(Number(releases.rows[0].n)).toBe(1);
  });
});
