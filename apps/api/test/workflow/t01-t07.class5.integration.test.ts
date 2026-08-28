import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp, type TestAppOptions } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import {
  TransitionActorDeniedError,
  TransitionPreconditionFailedError,
  TransitionStateMismatchError,
} from '../../src/modules/workflow/domain/errors';
import {
  correlationId, internalActor, portalActor, seedBareContentItem, seedWorkflowFixture, SYSTEM_ACTOR, type WorkflowFixture,
} from './support/fixtures';
import { walkHappyPath } from './support/walkthrough';

/**
 * P8.12 — class 5, T01-T07 (`testing-strategy.md`: allowed actor, denied
 * actor, precondition violation, repeat trigger for every transition).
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

describe('T01 — REQUESTED (creation)', () => {
  it('allowed actor: portal user creates a ContentRequest + ContentItem', async () => {
    const t = await app();
    const { engine, catalog, fixture } = await harness(t);
    const item = await engine.trigger(catalog.get('T01'), {
      tenantId: fixture.tenantId,
      actor: portalActor(fixture),
      contentItemId: null,
      correlationId: correlationId(),
      input: { objective: 'Q1 launch', channel: 'instagram', requestedBy: fixture.portalUserId, idempotencyKeyHeader: randomUUID() },
    });
    expect(item.state).toBe('REQUESTED');
    expect(item.requestId).toBeDefined();
  });

  it('allowed actor: CONTENT_STRATEGIST also creates', async () => {
    const t = await app();
    const { engine, catalog, fixture } = await harness(t);
    const item = await engine.trigger(catalog.get('T01'), {
      tenantId: fixture.tenantId,
      actor: internalActor(fixture, 'CONTENT_STRATEGIST'),
      contentItemId: null,
      correlationId: correlationId(),
      input: { objective: 'Q1 launch', channel: 'instagram', requestedBy: fixture.internalUsers.CONTENT_STRATEGIST, idempotencyKeyHeader: randomUUID() },
    });
    expect(item.state).toBe('REQUESTED');
  });

  it('denied actor: QA_REVIEWER may not create a request', async () => {
    const t = await app();
    const { engine, catalog, fixture } = await harness(t);
    await expect(
      engine.trigger(catalog.get('T01'), {
        tenantId: fixture.tenantId,
        actor: internalActor(fixture, 'QA_REVIEWER'),
        contentItemId: null,
        correlationId: correlationId(),
        input: { objective: 'x', channel: 'instagram', requestedBy: fixture.internalUsers.QA_REVIEWER, idempotencyKeyHeader: randomUUID() },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: no active subscription blocks creation', async () => {
    const t = await app();
    const engine = t.app.get(WorkflowEngine);
    const catalog = t.app.get(WorkflowCatalog);
    // A bare portal user with no seeded subscription/consent (unlike seedWorkflowFixture).
    const portal = await t.seedPortalUser();
    await expect(
      engine.trigger(catalog.get('T01'), {
        tenantId: portal.tenantId!,
        actor: { kind: 'user', userId: portal.id, type: 'portal', roles: ['portal_user'], tenantId: portal.tenantId },
        contentItemId: null,
        correlationId: correlationId(),
        input: { objective: 'x', channel: 'instagram', requestedBy: portal.id, idempotencyKeyHeader: randomUUID() },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: the same Idempotency-Key is a no-op returning the original item', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const idempotencyKeyHeader = randomUUID();
    const input = { objective: 'Q1 launch', channel: 'instagram', requestedBy: fixture.portalUserId, idempotencyKeyHeader };

    const first = await engine.trigger(catalog.get('T01'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: null, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T01'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: null, correlationId: correlationId(), input,
    });
    expect(second.id).toBe(first.id);

    const count = await admin.query('SELECT COUNT(*) AS n FROM content_request WHERE tenant_id = $1', [fixture.tenantId]);
    expect(Number(count.rows[0].n)).toBe(1);
  });
});

describe('T02 — REQUESTED -> BRIEFING', () => {
  async function toRequested(t: TestApp, fixture: WorkflowFixture, engine: WorkflowEngine, catalog: WorkflowCatalog, admin: TestApp['admin']) {
    return walkHappyPath({ admin, engine, catalog, fixture }, 'T01');
  }

  it('allowed actor: system', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await toRequested(t, fixture, engine, catalog, admin);
    const advanced = await engine.trigger(catalog.get('T02'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    expect(advanced.state).toBe('BRIEFING');
  });

  it('denied actor: a portal user may not trigger a system transition', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await toRequested(t, fixture, engine, catalog, admin);
    await expect(
      engine.trigger(catalog.get('T02'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: {},
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: firing T02 on an item not in REQUESTED fails closed', async () => {
    const t = await app();
    const { engine, catalog, fixture } = await harness(t);
    // A fresh item that reached BRIEFING through a path other than T02 itself
    // (seeded directly) — re-firing T02 on the *same* item T02 already
    // succeeded for is a replay (same idempotency key), not a fresh
    // wrong-state attempt; this is the only way to observe the state guard.
    const itemId = await seedBareContentItem(t, fixture, 'BRIEFING');
    await expect(
      engine.trigger(catalog.get('T02'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: itemId, correlationId: correlationId(), input: {},
      }),
    ).rejects.toBeInstanceOf(TransitionStateMismatchError);
  });

  it('repeat trigger: same item id is a no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await toRequested(t, fixture, engine, catalog, admin);
    const first = await engine.trigger(catalog.get('T02'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    const second = await engine.trigger(catalog.get('T02'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    expect(second.state).toBe(first.state);
    expect(second.updatedAt.getTime()).toBe(first.updatedAt.getTime());
  });
});

describe('T03 — BRIEFING -> SCRIPTING', () => {
  it('allowed actor: system, briefing persisted', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, briefingId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T02');
    const advanced = await engine.trigger(catalog.get('T03'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { briefingId },
    });
    expect(advanced.state).toBe('SCRIPTING');
  });

  it('denied actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, briefingId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T02');
    await expect(
      engine.trigger(catalog.get('T03'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: { briefingId },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the briefing does not exist', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T02');
    await expect(
      engine.trigger(catalog.get('T03'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { briefingId: randomUUID() },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: same briefingId is a no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, briefingId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T02');
    const first = await engine.trigger(catalog.get('T03'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { briefingId },
    });
    const second = await engine.trigger(catalog.get('T03'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: { briefingId },
    });
    expect(second.state).toBe(first.state);
  });
});

describe('T04 — SCRIPTING -> SCRIPT_REVIEW', () => {
  it('allowed actor: system, script persisted and OutputValidator passed', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T03');
    const advanced = await engine.trigger(catalog.get('T04'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { scriptId, outputValidatorPassed: true },
    });
    expect(advanced.state).toBe('SCRIPT_REVIEW');
    expect(advanced.currentScriptId).toBe(scriptId);
  });

  it('denied actor: QA_REVIEWER', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T03');
    await expect(
      engine.trigger(catalog.get('T04'), {
        tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(),
        input: { scriptId, outputValidatorPassed: true },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: OutputValidator did not pass', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T03');
    await expect(
      engine.trigger(catalog.get('T04'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { scriptId, outputValidatorPassed: false },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T03');
    const input = { scriptId, outputValidatorPassed: true };
    const first = await engine.trigger(catalog.get('T04'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T04'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
  });
});

describe('T05 — SCRIPT_REVIEW -> SCRIPT_APPROVED', () => {
  it('allowed actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    const advanced = await engine.trigger(catalog.get('T05'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: { scriptId },
    });
    expect(advanced.state).toBe('SCRIPT_APPROVED');
  });

  it('allowed actor: system, when the tenant policy is AUTO and brand compliance passed', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    await admin.query(
      `INSERT INTO tenant_approval_policy (tenant_id, script_approval_mode) VALUES ($1, 'AUTO')
       ON CONFLICT (tenant_id) DO UPDATE SET script_approval_mode = 'AUTO'`,
      [fixture.tenantId],
    );
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    const advanced = await engine.trigger(catalog.get('T05'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { scriptId, brandCompliancePassed: true },
    });
    expect(advanced.state).toBe('SCRIPT_APPROVED');
  });

  it('denied actor: system when the tenant policy is MANUAL (default)', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    await expect(
      engine.trigger(catalog.get('T05'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { scriptId, brandCompliancePassed: true },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: AUTO policy without a passed brand-compliance check (G-4)', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    await admin.query(
      `INSERT INTO tenant_approval_policy (tenant_id, script_approval_mode) VALUES ($1, 'AUTO')
       ON CONFLICT (tenant_id) DO UPDATE SET script_approval_mode = 'AUTO'`,
      [fixture.tenantId],
    );
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    await expect(
      engine.trigger(catalog.get('T05'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { scriptId, brandCompliancePassed: false },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    const input = { scriptId };
    const first = await engine.trigger(catalog.get('T05'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T05'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
  });
});

describe('T06 — SCRIPT_REVIEW -> REVISION_REQUESTED', () => {
  it('allowed actor: portal user with a reason', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    const advanced = await engine.trigger(catalog.get('T06'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
      input: { scriptId, reason: 'tone is off-brand' },
    });
    expect(advanced.state).toBe('REVISION_REQUESTED');
  });

  it('denied actor: QA_REVIEWER may not reject a script', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    await expect(
      engine.trigger(catalog.get('T06'), {
        tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(),
        input: { scriptId, reason: 'x' },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: an empty reason is refused', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    await expect(
      engine.trigger(catalog.get('T06'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { scriptId, reason: '   ' },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    const input = { scriptId, reason: 'tone is off-brand' };
    const first = await engine.trigger(catalog.get('T06'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T06'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
  });
});

describe('T07 — REVISION_REQUESTED -> SCRIPTING (or BLOCKED past the limit)', () => {
  async function toRevisionRequested(engine: WorkflowEngine, catalog: WorkflowCatalog, fixture: WorkflowFixture, admin: TestApp['admin']) {
    const { item, scriptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T04');
    return engine.trigger(catalog.get('T06'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
      input: { scriptId, reason: 'needs work' },
    });
  }

  it('allowed actor: system, under the revision limit', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const item = await toRevisionRequested(engine, catalog, fixture, admin);
    const advanced = await engine.trigger(catalog.get('T07'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { newScriptBody: 'revised body', wordCount: 5, estimatedDurationSeconds: 20 },
    });
    expect(advanced.state).toBe('SCRIPTING');
    expect(advanced.currentScriptId).not.toBe(item.currentScriptId);
  });

  it('denied actor: portal user may not trigger the system revision step', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const item = await toRevisionRequested(engine, catalog, fixture, admin);
    await expect(
      engine.trigger(catalog.get('T07'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { newScriptBody: 'x', wordCount: 1, estimatedDurationSeconds: 5 },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('allowed actor / AC-4: blocks rather than looping once maxScriptRevisions is exceeded', async () => {
    const t = await app({ workflowCatalogOverrides: { maxScriptRevisions: 1 } });
    const { engine, catalog, fixture, admin } = await harness(t);
    const item = await toRevisionRequested(engine, catalog, fixture, admin);
    // Revision 1 (script v2) succeeds — countScriptVersions was 1 (v1) < limit 1 is false already,
    // so the very first T07 call already exceeds a limit of 1: it blocks instead of revising.
    // EX-P8-04a — a *successful* transition to BLOCKED, not a rejection.
    const blocked = await engine.trigger(catalog.get('T07'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { newScriptBody: 'revised body', wordCount: 5, estimatedDurationSeconds: 20 },
    });
    expect(blocked.state).toBe('BLOCKED');
    expect(blocked.blockedReasonCode).toBe('script_revision_limit_exceeded');
  });

  it('precondition violation: firing T07 on an item not in REVISION_REQUESTED fails closed', async () => {
    const t = await app();
    const { fixture, engine, catalog } = await harness(t);
    const itemId = await seedBareContentItem(t, fixture, 'SCRIPTING');
    await expect(
      engine.trigger(catalog.get('T07'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: itemId, correlationId: correlationId(),
        input: { newScriptBody: 'x', wordCount: 1, estimatedDurationSeconds: 5 },
      }),
    ).rejects.toBeInstanceOf(TransitionStateMismatchError);
  });

  it('repeat trigger: no-op (same revision, no second script row)', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const item = await toRevisionRequested(engine, catalog, fixture, admin);
    const input = { newScriptBody: 'revised body', wordCount: 5, estimatedDurationSeconds: 20 };
    const first = await engine.trigger(catalog.get('T07'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T07'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.currentScriptId).toBe(first.currentScriptId);
    const versions = await admin.query('SELECT COUNT(*) AS n FROM script WHERE content_item_id = $1', [item.id]);
    expect(Number(versions.rows[0].n)).toBe(2); // v1 (T04) + v2 (T07) — the replay created no v3.
  });
});
