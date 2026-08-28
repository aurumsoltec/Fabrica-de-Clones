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
import { walkHappyPath } from './support/walkthrough';

/**
 * P8.12 — class 5, T13-T16. §2.5's two distinct gates: VYRA's own human QA
 * (T13/T14, ADR-0033's HUMAN_REQUIRED, `QA_REVIEWER` only, never subject to a
 * tenant's AUTO policy) and client acceptance (T15/T16, P8.09's
 * "portal user; or system when policy = AUTO"). T15's precondition
 * re-verifies a passing T13 verdict explicitly (AC-4) — exercised here with a
 * mismatched `attemptId` rather than a bypassed state, since VIDEO_REVIEW is
 * only ever reached via a passing T13 in this catalog.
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

describe('T13 — QA -> VIDEO_REVIEW', () => {
  it('allowed actor: QA_REVIEWER, records a passing verdict', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    const advanced = await engine.trigger(catalog.get('T13'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId },
    });
    expect(advanced.state).toBe('VIDEO_REVIEW');
    const record = await admin.query(
      `SELECT verdict FROM qa_record WHERE tenant_id = $1 AND attempt_id = $2`, [fixture.tenantId, videoAttemptId],
    );
    expect(record.rows[0].verdict).toBe('pass');
  });

  it('denied actor: portal user may not record VYRA QA — ADR-0033 is not a client role', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    await expect(
      engine.trigger(catalog.get('T13'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the attempt already has a recorded fail verdict', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    await admin.query(
      `INSERT INTO qa_record (id, tenant_id, content_item_id, attempt_id, reviewer_id, verdict, findings)
       VALUES ($1, $2, $3, $4, $5, 'fail', '{}'::jsonb)`,
      [randomUUID(), fixture.tenantId, item.id, videoAttemptId, fixture.internalUsers.QA_REVIEWER],
    );
    await expect(
      engine.trigger(catalog.get('T13'), {
        tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op — exactly one qa_record row', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    const input = { attemptId: videoAttemptId };
    const first = await engine.trigger(catalog.get('T13'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T13'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
    const records = await admin.query(
      `SELECT COUNT(*) AS n FROM qa_record WHERE tenant_id = $1 AND attempt_id = $2`, [fixture.tenantId, videoAttemptId],
    );
    expect(Number(records.rows[0].n)).toBe(1);
  });
});

describe('T14 — QA -> REVISION_REQUESTED', () => {
  it('allowed actor: QA_REVIEWER, records a failing verdict with a reason', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    const advanced = await engine.trigger(catalog.get('T14'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId, reason: 'lip-sync drift past 200ms' },
    });
    expect(advanced.state).toBe('REVISION_REQUESTED');
    const record = await admin.query(
      `SELECT verdict FROM qa_record WHERE tenant_id = $1 AND attempt_id = $2`, [fixture.tenantId, videoAttemptId],
    );
    expect(record.rows[0].verdict).toBe('fail');
  });

  it('denied actor: portal user may not record VYRA QA', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    await expect(
      engine.trigger(catalog.get('T14'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId, reason: 'lip-sync drift' },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: an empty reason is refused', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    await expect(
      engine.trigger(catalog.get('T14'), {
        tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId, reason: '   ' },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op — exactly one qa_record row', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');
    const input = { attemptId: videoAttemptId, reason: 'lip-sync drift' };
    const first = await engine.trigger(catalog.get('T14'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T14'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
    const records = await admin.query(
      `SELECT COUNT(*) AS n FROM qa_record WHERE tenant_id = $1 AND attempt_id = $2`, [fixture.tenantId, videoAttemptId],
    );
    expect(Number(records.rows[0].n)).toBe(1);
  });
});

describe('T15 — VIDEO_REVIEW -> READY', () => {
  it('allowed actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    const advanced = await engine.trigger(catalog.get('T15'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId },
    });
    expect(advanced.state).toBe('READY');
  });

  it('allowed actor: system, when the tenant video-approval policy is AUTO', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    await admin.query(
      `INSERT INTO tenant_approval_policy (tenant_id, video_approval_mode) VALUES ($1, 'AUTO')
       ON CONFLICT (tenant_id) DO UPDATE SET video_approval_mode = 'AUTO'`,
      [fixture.tenantId],
    );
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    const advanced = await engine.trigger(catalog.get('T15'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId },
    });
    expect(advanced.state).toBe('READY');
  });

  it('denied actor: system when the tenant policy is MANUAL (default)', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    await expect(
      engine.trigger(catalog.get('T15'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation / AC-4: no passing human QA verdict exists for the given attempt', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    await expect(
      engine.trigger(catalog.get('T15'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: randomUUID() },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    const input = { attemptId: videoAttemptId };
    const first = await engine.trigger(catalog.get('T15'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T15'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
  });
});

describe('T16 — VIDEO_REVIEW -> REVISION_REQUESTED', () => {
  it('allowed actor: portal user with a reason', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    const advanced = await engine.trigger(catalog.get('T16'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId, reason: 'brand colors are off' },
    });
    expect(advanced.state).toBe('REVISION_REQUESTED');
  });

  it('denied actor: QA_REVIEWER may not reject a video on the client\'s behalf', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    await expect(
      engine.trigger(catalog.get('T16'), {
        tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId, reason: 'brand colors are off' },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('denied actor: system may not reject on the client\'s behalf, even under an AUTO approval policy', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    await admin.query(
      `INSERT INTO tenant_approval_policy (tenant_id, video_approval_mode) VALUES ($1, 'AUTO')
       ON CONFLICT (tenant_id) DO UPDATE SET video_approval_mode = 'AUTO'`,
      [fixture.tenantId],
    );
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    await expect(
      engine.trigger(catalog.get('T16'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId, reason: 'brand colors are off' },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: an empty reason is refused', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    await expect(
      engine.trigger(catalog.get('T16'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId, reason: '' },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T13');
    const input = { attemptId: videoAttemptId, reason: 'brand colors are off' };
    const first = await engine.trigger(catalog.get('T16'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T16'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
  });
});
