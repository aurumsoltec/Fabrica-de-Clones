import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp, type TestAppOptions } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import {
  TransitionActorDeniedError,
  TransitionPreconditionFailedError,
} from '../../src/modules/workflow/domain/errors';
import { correlationId, internalActor, portalActor, seedSocialConnection, seedWorkflowFixture, SYSTEM_ACTOR } from './support/fixtures';
import { walkHappyPath } from './support/walkthrough';

/**
 * P8.12 — class 5, T17-T23: scheduling, publication and the terminal/escape
 * states. T21/T22 use `from: 'any'`, so their "precondition violation" case
 * is either a genuine domain rule (T21: a PUBLISHED item can't be cancelled)
 * or, for T22, structurally absent — its own precondition is a trivial
 * `ok()` (`t17-t23.ts`'s comment: "the caller has already established the
 * cause") — so that slot is replaced with the transition's real
 * safety-critical property instead: ADR-0034's "never reverse a commit."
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

function future(): string {
  return new Date(Date.now() + 60_000).toISOString();
}

describe('T17 — READY -> SCHEDULED', () => {
  it('allowed actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T15');
    const channelId = await seedSocialConnection(admin, fixture.tenantId);
    const advanced = await engine.trigger(catalog.get('T17'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
      input: { channelId, scheduledFor: future(), channelConnected: true },
    });
    expect(advanced.state).toBe('SCHEDULED');
  });

  it('allowed actor: internal PUBLISHER', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T15');
    const channelId = await seedSocialConnection(admin, fixture.tenantId);
    const advanced = await engine.trigger(catalog.get('T17'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'PUBLISHER'), contentItemId: item.id, correlationId: correlationId(),
      input: { channelId, scheduledFor: future(), channelConnected: true },
    });
    expect(advanced.state).toBe('SCHEDULED');
  });

  it('denied actor: QA_REVIEWER may not schedule a publication', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T15');
    await expect(
      engine.trigger(catalog.get('T17'), {
        tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(),
        input: { channelId: randomUUID(), scheduledFor: future(), channelConnected: true },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the channel is not connected', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T15');
    await expect(
      engine.trigger(catalog.get('T17'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { channelId: randomUUID(), scheduledFor: future(), channelConnected: false },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op — exactly one scheduled_publication row for the item+channel', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T15');
    const channelId = await seedSocialConnection(admin, fixture.tenantId);
    const input = { channelId, scheduledFor: future(), channelConnected: true };
    const first = await engine.trigger(catalog.get('T17'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T17'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
    const rows = await admin.query(
      `SELECT COUNT(*) AS n FROM scheduled_publication WHERE tenant_id = $1 AND content_item_id = $2 AND channel_id = $3`,
      [fixture.tenantId, item.id, input.channelId],
    );
    expect(Number(rows.rows[0].n)).toBe(1);
  });
});

describe('T18 — SCHEDULED -> PUBLISHING', () => {
  it('allowed actor: system, once the schedule is due', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T17');
    await admin.query(`UPDATE scheduled_publication SET scheduled_for = now() - interval '1 minute' WHERE id = $1`, [publicationId]);
    const advanced = await engine.trigger(catalog.get('T18'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { publicationId: publicationId!, tokenValid: true },
    });
    expect(advanced.state).toBe('PUBLISHING');
  });

  it('denied actor: portal user may not dispatch a publication', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T17');
    await admin.query(`UPDATE scheduled_publication SET scheduled_for = now() - interval '1 minute' WHERE id = $1`, [publicationId]);
    await expect(
      engine.trigger(catalog.get('T18'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { publicationId: publicationId!, tokenValid: true },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the schedule is not yet due', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T17');
    await expect(
      engine.trigger(catalog.get('T18'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { publicationId: publicationId!, tokenValid: true },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T17');
    await admin.query(`UPDATE scheduled_publication SET scheduled_for = now() - interval '1 minute' WHERE id = $1`, [publicationId]);
    const input = { publicationId: publicationId!, tokenValid: true };
    const first = await engine.trigger(catalog.get('T18'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T18'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
  });
});

describe('T19 — PUBLISHING -> PUBLISHED', () => {
  it('allowed actor: system, with the platform-returned post id', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T18');
    const advanced = await engine.trigger(catalog.get('T19'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { publicationId: publicationId!, externalPostId: 'ext-post-1' },
    });
    expect(advanced.state).toBe('PUBLISHED');
  });

  it('denied actor: portal user may not report a publish result', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T18');
    await expect(
      engine.trigger(catalog.get('T19'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { publicationId: publicationId!, externalPostId: 'ext-post-1' },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the referenced scheduled publication does not exist', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T18');
    await expect(
      engine.trigger(catalog.get('T19'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { publicationId: randomUUID(), externalPostId: 'ext-post-1' },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T18');
    const input = { publicationId: publicationId!, externalPostId: 'ext-post-1' };
    const first = await engine.trigger(catalog.get('T19'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T19'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
  });
});

describe('T20 — PUBLISHING -> FAILED', () => {
  it('allowed actor: system, with an error class', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T18');
    const advanced = await engine.trigger(catalog.get('T20'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { publicationId: publicationId!, errorClass: 'platform_rejected' },
    });
    expect(advanced.state).toBe('FAILED');
  });

  it('denied actor: portal user may not report a publish failure', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T18');
    await expect(
      engine.trigger(catalog.get('T20'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { publicationId: publicationId!, errorClass: 'platform_rejected' },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the referenced scheduled publication does not exist', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T18');
    await expect(
      engine.trigger(catalog.get('T20'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
        input: { publicationId: randomUUID(), errorClass: 'platform_rejected' },
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, publicationId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T18');
    const input = { publicationId: publicationId!, errorClass: 'platform_rejected' };
    const first = await engine.trigger(catalog.get('T20'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    const second = await engine.trigger(catalog.get('T20'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input,
    });
    expect(second.state).toBe(first.state);
  });
});

describe('T21 — any -> CANCELLED', () => {
  it('allowed actor: portal user', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T05');
    const advanced = await engine.trigger(catalog.get('T21'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    expect(advanced.state).toBe('CANCELLED');
  });

  it('allowed actor: internal OPERATIONS_MANAGER', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T05');
    const advanced = await engine.trigger(catalog.get('T21'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'OPERATIONS_MANAGER'), contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    expect(advanced.state).toBe('CANCELLED');
  });

  it('denied actor: QA_REVIEWER may not cancel', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T05');
    await expect(
      engine.trigger(catalog.get('T21'), {
        tenantId: fixture.tenantId, actor: internalActor(fixture, 'QA_REVIEWER'), contentItemId: item.id, correlationId: correlationId(), input: {},
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: a PUBLISHED item cannot be cancelled', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    await expect(
      engine.trigger(catalog.get('T21'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: {},
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('EX-P8-04 / repeat trigger: exactly one release — the held reservation is not released twice', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T08');
    const first = await engine.trigger(catalog.get('T21'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    const second = await engine.trigger(catalog.get('T21'), {
      tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    expect(second.state).toBe(first.state);
    const releases = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND entry_type = 'release'`, [fixture.tenantId],
    );
    expect(Number(releases.rows[0].n)).toBe(1);
  });
});

describe('T22 — any -> BLOCKED', () => {
  it('allowed actor: system, releases a held reservation and records the reason', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T08');
    const advanced = await engine.trigger(catalog.get('T22'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { reasonCode: 'consent_revoked' },
    });
    expect(advanced.state).toBe('BLOCKED');
    expect(advanced.blockedReasonCode).toBe('consent_revoked');
    const reservation = await admin.query(
      `SELECT status FROM usage_reservation WHERE tenant_id = $1 AND content_item_id = $2`, [fixture.tenantId, item.id],
    );
    expect(reservation.rows[0].status).toBe('released');
  });

  it('denied actor: portal user may not force a block — only the system, in response to an upstream revocation', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T08');
    await expect(
      engine.trigger(catalog.get('T22'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(),
        input: { reasonCode: 'consent_revoked' },
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('ADR-0034 / no rejectable precondition, but a completed commit is never reversed', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    // Walked past T11 (the commit) — the reservation is already 'committed',
    // not 'held', by now (commitUsage's own "reservation_settled" release
    // entry accounts for that transition). T22's own precondition is a
    // trivial ok() (the caller already decided to block), so this exercises
    // its real safety property instead: releaseHeldReservationIfAny only
    // ever touches a *held* row, so T22 must add no further ledger activity
    // for an attempt whose reservation is already settled.
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');
    const countEntries = () => admin.query<{ n: string }>(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND generation_attempt_id = $2`,
      [fixture.tenantId, videoAttemptId],
    );
    const before = await countEntries();
    expect(Number(before.rows[0]!.n)).toBe(2); // one 'commit', one 'release' (reservation_settled) from T11 itself.

    const advanced = await engine.trigger(catalog.get('T22'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { reasonCode: 'entitlement_exhausted' },
    });
    expect(advanced.state).toBe('BLOCKED');

    const after = await countEntries();
    expect(Number(after.rows[0]!.n)).toBe(Number(before.rows[0]!.n)); // T22 wrote no further ledger activity.
    const reservation = await admin.query(
      `SELECT status FROM usage_reservation WHERE tenant_id = $1 AND content_item_id = $2`, [fixture.tenantId, item.id],
    );
    expect(reservation.rows[0]!.status).toBe('committed'); // never reverted to 'released'.
  });

  it('repeat trigger: no-op — the reason code is not overwritten by a second call', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T08');
    const first = await engine.trigger(catalog.get('T22'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { reasonCode: 'consent_revoked' },
    });
    const second = await engine.trigger(catalog.get('T22'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { reasonCode: 'consent_revoked' },
    });
    expect(second.state).toBe(first.state);
    expect(second.blockedReasonCode).toBe(first.blockedReasonCode);
  });
});

describe('T23 — PUBLISHED -> ARCHIVED', () => {
  it('allowed actor: system, once the retention window has elapsed', async () => {
    const t = await app({ workflowCatalogOverrides: { retentionDays: 0 } });
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    const advanced = await engine.trigger(catalog.get('T23'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    expect(advanced.state).toBe('ARCHIVED');
  });

  it('allowed actor: internal OPERATIONS_MANAGER', async () => {
    const t = await app({ workflowCatalogOverrides: { retentionDays: 0 } });
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    const advanced = await engine.trigger(catalog.get('T23'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'OPERATIONS_MANAGER'), contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    expect(advanced.state).toBe('ARCHIVED');
  });

  it('denied actor: portal user may not archive', async () => {
    const t = await app({ workflowCatalogOverrides: { retentionDays: 0 } });
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    await expect(
      engine.trigger(catalog.get('T23'), {
        tenantId: fixture.tenantId, actor: portalActor(fixture), contentItemId: item.id, correlationId: correlationId(), input: {},
      }),
    ).rejects.toBeInstanceOf(TransitionActorDeniedError);
  });

  it('precondition violation: the retention window has not elapsed', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    await expect(
      engine.trigger(catalog.get('T23'), {
        tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: {},
      }),
    ).rejects.toBeInstanceOf(TransitionPreconditionFailedError);
  });

  it('repeat trigger: no-op', async () => {
    const t = await app({ workflowCatalogOverrides: { retentionDays: 0 } });
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T19');
    const first = await engine.trigger(catalog.get('T23'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    const second = await engine.trigger(catalog.get('T23'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(), input: {},
    });
    expect(second.state).toBe(first.state);
  });
});
