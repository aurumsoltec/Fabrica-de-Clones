import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import { TransitionStateMismatchError } from '../../src/modules/workflow/domain/errors';
import { correlationId, internalActor, portalActor, seedWorkflowFixture, SYSTEM_ACTOR } from './support/fixtures';
import { walkHappyPath } from './support/walkthrough';

/**
 * P12.05 (FF-33 dynamic half) / P12.06 — "GIVEN a tenant with AUTO video
 * approval, WHEN no human QA verdict exists, THEN the item cannot reach
 * READY" (EX-P12-01), proven across the full MANUAL/AUTO × QA-record
 * matrix, plus AE1 ("an item reaching READY always has a human QA
 * verdict"). T15's own "allowed actor: system, AUTO + passing QA" and
 * "precondition violation: no passing verdict" cases already exist in
 * t13-t16.class5.integration.test.ts; this file fills the matrix's
 * remaining cells rather than repeating those.
 */

let current: TestApp | null = null;
async function app(): Promise<TestApp> {
  current = await bootTestApp();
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

async function setVideoApprovalMode(admin: TestApp['admin'], tenantId: string, mode: 'MANUAL' | 'AUTO') {
  await admin.query(
    `INSERT INTO tenant_approval_policy (tenant_id, video_approval_mode) VALUES ($1, $2)
       ON CONFLICT (tenant_id) DO UPDATE SET video_approval_mode = $2`,
    [tenantId, mode],
  );
}

describe('EX-P12-01 — MANUAL/AUTO × QA-record matrix: only a passing human verdict reaches READY', () => {
  it('MANUAL policy, no QA record: T15 is structurally unreachable, not merely refused', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    await setVideoApprovalMode(admin, fixture.tenantId, 'MANUAL');
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');

    // The item is in QA, not VIDEO_REVIEW — T15's own "from" set excludes QA.
    // VIDEO_REVIEW has exactly one entry, T13, which is the only path that
    // ever writes a qa_record — so "VIDEO_REVIEW with no QA record" is not a
    // reachable state to probe T15's precondition against; the topology
    // itself is the guarantee (t13-t16.ts's own module doc).
    await expect(
      engine.trigger(catalog.get('T15'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId },
      }),
    ).rejects.toBeInstanceOf(TransitionStateMismatchError);
  });

  it('AUTO policy, a failing QA verdict: T15 still refuses, even for the system actor', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    await setVideoApprovalMode(admin, fixture.tenantId, 'AUTO');
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');

    await engine.trigger(catalog.get('T14'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id,
      correlationId: correlationId(), input: { attemptId: videoAttemptId, reason: 'audio desync' },
    });

    await expect(
      engine.trigger(catalog.get('T15'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId },
      }),
    ).rejects.toBeInstanceOf(TransitionStateMismatchError); // item left QA/VIDEO_REVIEW via T14, not eligible for T15 at all.
  });

  it('MANUAL policy, a passing QA verdict: only the portal user (never the system actor) can complete acceptance', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    await setVideoApprovalMode(admin, fixture.tenantId, 'MANUAL');
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');

    await engine.trigger(catalog.get('T13'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id,
      correlationId: correlationId(), input: { attemptId: videoAttemptId },
    });

    // AC — system may not complete client acceptance under MANUAL, even with a passing QA verdict.
    await expect(
      engine.trigger(catalog.get('T15'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { attemptId: videoAttemptId },
      }),
    ).rejects.toThrow();

    const advanced = await engine.trigger(catalog.get('T15'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId },
    });
    expect(advanced.state).toBe('READY');
  });

  it('AE1 — every item that reaches READY has a QARecord with a non-null human reviewerId', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    await setVideoApprovalMode(admin, fixture.tenantId, 'AUTO');
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');

    await engine.trigger(catalog.get('T13'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id,
      correlationId: correlationId(), input: { attemptId: videoAttemptId },
    });
    const advanced = await engine.trigger(catalog.get('T15'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId },
    });
    expect(advanced.state).toBe('READY');

    const qa = await admin.query<{ reviewer_id: string; verdict: string; policy: string }>(
      'SELECT reviewer_id, verdict, policy FROM qa_record WHERE tenant_id = $1 AND attempt_id = $2',
      [fixture.tenantId, videoAttemptId],
    );
    expect(qa.rows).toHaveLength(1);
    expect(qa.rows[0]!.reviewer_id).toBeTruthy();
    expect(qa.rows[0]!.verdict).toBe('pass');
    expect(qa.rows[0]!.policy).toBe('HUMAN_REQUIRED');
  });
});
