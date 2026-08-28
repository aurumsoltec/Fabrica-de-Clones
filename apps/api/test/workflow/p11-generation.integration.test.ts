import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bootTestApp, stopHarness, type TestApp, type TestAppOptions } from '../identity/support/test-app';
import { WorkflowEngine } from '../../src/modules/workflow/application/engine';
import { WorkflowCatalog } from '../../src/modules/workflow/application/catalog';
import { correlationId, internalActor, seedWorkflowFixture, SYSTEM_ACTOR } from './support/fixtures';
import { walkHappyPath } from './support/walkthrough';

/**
 * P11.07 (signed URL issuance), P11.08 (minimum billable seconds from the
 * plan) and P11.11 (end-to-end generation against mocks, including the
 * forced-ingestion-failure path) — all driven through the real
 * `WorkflowEngine` (P8) plus `walkHappyPath`, the same harness the class 5
 * suites use. The adapter/ingestion layer itself (P11.01-P11.06) has its own
 * focused suite in `apps/worker-media/test/media.integration.test.ts`; this
 * file proves the epic's guarantees in composition (class 12).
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

function cookiesFrom(res: request.Response): { cookieHeader: string } {
  const cookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
  return { cookieHeader: cookies.map((c) => c.split(';')[0]).join('; ') };
}

describe('P11.07 — media assets and signed URL issuance', () => {
  it('AC-1..AC-4 — an authorised portal user in the same tenant gets an expiring signed URL', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');

    const portal = await t.seedPortalUser({ tenantId: fixture.tenantId });
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: portal.email, password: portal.password });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server)
      .get(`/api/v1/content-items/${item.id}/media/signed-url`)
      .set('Cookie', cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/^https:\/\//);
    expect(res.body.expiresAt).toBeTruthy();
    // ADR-0016 — never a public object; a mock URL from `.invalid` can never resolve.
    expect(res.body.url).toContain('.invalid');
  });

  it('AC-4 — an unauthenticated request is refused, never reaching StorageProvider', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');

    const res = await request(t.server).get(`/api/v1/content-items/${item.id}/media/signed-url`);
    expect(res.status).toBe(401);
  });

  it('returns 404 before any item without a media asset yet', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T05');

    const portal = await t.seedPortalUser({ tenantId: fixture.tenantId });
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: portal.email, password: portal.password });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server)
      .get(`/api/v1/content-items/${item.id}/media/signed-url`)
      .set('Cookie', cookieHeader);
    expect(res.status).toBe(404);
  });
});

describe('P11.08 AC-3 — minimum billable seconds comes from the tenant plan, not a literal', () => {
  it('a short render is billed at the plan minimum, not at 1 second', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T10');

    const plan = await admin.query<{ minimum_billable_seconds: number }>(
      `SELECT p.minimum_billable_seconds FROM subscription s JOIN plan p ON p.id = s.plan_id WHERE s.tenant_id = $1`,
      [fixture.tenantId],
    );
    const minimumBillableSeconds = plan.rows[0]!.minimum_billable_seconds;
    expect(minimumBillableSeconds).toBeGreaterThan(1); // the fixture's plan is not a degenerate 1-second plan.

    await engine.trigger(catalog.get('T11'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: {
        attemptId: videoAttemptId, producedDurationSeconds: 1, providerAssetRef: 'short-render',
        provider: 'mock', cost: { amountMicros: 1n, currency: 'USD' },
      },
    });

    const commit = await admin.query<{ seconds: number }>(
      `SELECT seconds FROM usage_ledger_entry WHERE tenant_id = $1 AND entry_type = 'commit' AND generation_attempt_id = $2`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(commit.rows[0]!.seconds).toBe(minimumBillableSeconds);
  });
});

describe('P11.11 — end-to-end generation against mocks (class 12, generation segment)', () => {
  it('AC-1, AC-3 — request through render and ingestion: exactly one commit, one submission, one media asset', async () => {
    const t = await app();
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11a');

    expect(item.state).toBe('QA');
    expect(item.mediaAssetId).not.toBeNull();

    const commits = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND entry_type = 'commit' AND generation_attempt_id = $2`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(Number(commits.rows[0].n)).toBe(1);

    const submissions = await admin.query(
      `SELECT COUNT(*) AS n FROM generation_attempt WHERE tenant_id = $1 AND id = $2 AND provider_job_id IS NOT NULL`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(Number(submissions.rows[0].n)).toBe(1);

    const assets = await admin.query('SELECT COUNT(*) AS n FROM media_asset WHERE tenant_id = $1', [fixture.tenantId]);
    expect(Number(assets.rows[0].n)).toBe(1);

    const cost = await admin.query(
      `SELECT COUNT(*) AS n FROM provider_cost_entry WHERE generation_attempt_id = $1`,
      [videoAttemptId],
    );
    expect(Number(cost.rows[0].n)).toBe(1);
  });

  it('EX-P11-02, AC-2 — a forced ingestion failure ends BLOCKED with the commit intact and zero extra submissions', async () => {
    const t = await app({ workflowCatalogOverrides: { ingestionRetryBudget: 0 } });
    const { engine, catalog, fixture, admin } = await harness(t);
    const { item, videoAttemptId } = await walkHappyPath({ admin, engine, catalog, fixture }, 'T11');

    // AC-1 (P11.06) / ADR-0034 — the commit already exists at T11, before ingestion is even attempted.
    // T11's own commit also settles the reservation with a same-transaction
    // `release` entry (usage-ledger.md §4.1 — "reserve(held) ->
    // release(reservation_settled) + commit(render_completed)"); that release
    // is captured *before* T11b so the assertion below can prove T11b adds
    // no *additional* one, rather than asserting a count of zero.
    const commitBefore = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND entry_type = 'commit' AND generation_attempt_id = $2`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(Number(commitBefore.rows[0].n)).toBe(1);
    const releaseBefore = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND entry_type = 'release' AND generation_attempt_id = $2`,
      [fixture.tenantId, videoAttemptId],
    );

    const blocked = await engine.trigger(catalog.get('T11b'), {
      tenantId: fixture.tenantId, actor: SYSTEM_ACTOR, contentItemId: item.id, correlationId: correlationId(),
      input: { attemptId: videoAttemptId, error: 'checksum mismatch after copy' },
    });

    expect(blocked.state).toBe('BLOCKED');
    expect(blocked.blockedReasonCode).toBe('ingestion_failed');

    // AC-2 — the commit stands, never reversed.
    const commitAfter = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND entry_type = 'commit' AND generation_attempt_id = $2`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(Number(commitAfter.rows[0].n)).toBe(1);

    // AC-2 — T11b adds no *additional* release beyond T11's own settlement (ADR-0034: ingestion failure never releases).
    const releaseAfter = await admin.query(
      `SELECT COUNT(*) AS n FROM usage_ledger_entry WHERE tenant_id = $1 AND entry_type = 'release' AND generation_attempt_id = $2`,
      [fixture.tenantId, videoAttemptId],
    );
    expect(Number(releaseAfter.rows[0].n)).toBe(Number(releaseBefore.rows[0].n));

    // AC-1 — no second billable render: still exactly one video generation_attempt for the item.
    const attempts = await admin.query(
      `SELECT COUNT(*) AS n FROM generation_attempt WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'video'`,
      [fixture.tenantId, item.id],
    );
    expect(Number(attempts.rows[0].n)).toBe(1);

    // Provider reference preserved for T11c's operator retry.
    const attempt = await admin.query('SELECT provider_asset_ref FROM generation_attempt WHERE id = $1', [videoAttemptId]);
    expect(attempt.rows[0].provider_asset_ref).toBeTruthy();

    // AC-4 — T11c (operator retry) still exercises only ingestion, not a new render.
    const retried = await engine.trigger(catalog.get('T11c'), {
      tenantId: fixture.tenantId, actor: internalActor(fixture, 'OPERATIONS_MANAGER'), contentItemId: item.id,
      correlationId: correlationId(), input: { attemptId: videoAttemptId },
    });
    expect(retried.state).toBe('INGESTING');
    const attemptsAfterRetry = await admin.query(
      `SELECT COUNT(*) AS n FROM generation_attempt WHERE tenant_id = $1 AND content_item_id = $2 AND kind = 'video'`,
      [fixture.tenantId, item.id],
    );
    expect(Number(attemptsAfterRetry.rows[0].n)).toBe(1); // still exactly one — T11c never creates a second attempt.
  });
});
