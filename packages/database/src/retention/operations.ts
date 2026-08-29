import { PLATFORM_TENANT_ID, withTenant } from '../tenant-context';
import type { VyraDatabase } from '../pool';

/**
 * Retention jobs (P16.04) — one function per `manifest.json` entry whose
 * mechanism is `scheduled-purge`; `database-schema.md` §5 is the retention
 * table, FF-31 is the check that every row in it resolves to a mechanism
 * here (or to the S3 lifecycle rule `infra/modules/s3` already carries).
 *
 * Every function goes through `withTenant` rather than a bare `withClient`,
 * even the platform-scoped ones: `withTenant` is what actually issues `SET
 * LOCAL ROLE` for `database.role` (`pool.ts`'s own doc comment) — skipping it
 * would run the statement as the pool's raw connection, not as the
 * privileged-but-still-constrained role ASM-P16-02 requires. Callers pass a
 * `VyraDatabase` connected with `role: 'vyra_migrator'` for the four
 * datasets `vyra_app` holds no DELETE (or no UPDATE, for
 * `performance_snapshot`) on; the other two run against the caller's normal
 * `vyra_app` connection, since that role already holds what they need.
 */

export interface RetentionResult {
  dataset: string;
  deleted: number;
}

/**
 * `audit_record` (5 years, AC-1, AC-3, EX-P16-08).
 *
 * `retain_until` (migration 0003, P2.07 AC-4) is the per-row horizon,
 * defaulted to `occurred_at + 5 years` at insert time — this job compares
 * against that column rather than recomputing the horizon from `occurred_at`
 * a second time, so the two can never drift.
 *
 * The append-only trigger (migration 0031) rejects every DELETE unless
 * `vyra.audit_retention = 'true'` is set on the same transaction — the one
 * sanctioned bypass, set here and nowhere else in the codebase. `vyra_app`
 * is never granted DELETE (unchanged by this migration), so FF-11 stays
 * green whether or not this job has ever run.
 */
export async function purgeExpiredAuditRecords(
  database: VyraDatabase,
  options: { now?: Date } = {},
): Promise<RetentionResult> {
  const now = options.now ?? new Date();

  return withTenant(database, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, async (tx) => {
    await tx.client.query("SELECT set_config('vyra.audit_retention', 'true', true)");
    const result = await tx.client.query('DELETE FROM audit_record WHERE retain_until < $1', [now]);
    return { dataset: 'audit_record', deleted: result.rowCount ?? 0 };
  });
}

/**
 * `performance_snapshot.raw_payload` (13 months, AC-1).
 *
 * Clears the payload column, never the row: the normalized columns
 * (`views`, `likes`, …) remain the enduring truth past the re-normalization
 * window (I-PF1). Runs per tenant via `withTenant`, unlike the
 * platform-scoped jobs above: `performance_snapshot`'s RLS policy is the
 * plain per-tenant shape with no platform-scope escape (`database-schema.md`
 * §2's uniform policy, not the §2.1 exception), so a `vyra.scope=platform`
 * sweep would see zero rows rather than every tenant's.
 */
export async function purgeStalePerformanceRawPayloads(
  database: VyraDatabase,
  options: { retentionDays: number; now?: Date },
): Promise<RetentionResult> {
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - options.retentionDays * 24 * 60 * 60 * 1000);

  const tenants = await withTenant(database, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, (tx) =>
    tx.client.query<{ id: string }>('SELECT id FROM tenant'),
  );

  let deleted = 0;
  for (const { id: tenantId } of tenants.rows) {
    const result = await withTenant(database, { tenantId }, (tx) =>
      tx.client.query(
        'UPDATE performance_snapshot SET raw_payload = NULL WHERE raw_payload IS NOT NULL AND captured_at < $1',
        [cutoff],
      ),
    );
    deleted += result.rowCount ?? 0;
  }
  return { dataset: 'performance_snapshot.raw_payload', deleted };
}

/**
 * `webhook_event.payload` (90 days, AC-1). `vyra_app` already holds UPDATE
 * on this table (migration 0019), so the caller may use its normal
 * connection — no privileged role required for this one dataset.
 */
export async function purgeStaleWebhookPayloads(
  database: VyraDatabase,
  options: { retentionDays: number; now?: Date },
): Promise<RetentionResult> {
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - options.retentionDays * 24 * 60 * 60 * 1000);

  return withTenant(database, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, async (tx) => {
    const result = await tx.client.query(
      'UPDATE webhook_event SET payload = NULL WHERE payload IS NOT NULL AND received_at < $1',
      [cutoff],
    );
    return { dataset: 'webhook_event.payload', deleted: result.rowCount ?? 0 };
  });
}

/**
 * `domain_event` published rows (30 days, outbox hygiene, AC-1).
 */
export async function purgePublishedDomainEvents(
  database: VyraDatabase,
  options: { retentionDays: number; now?: Date },
): Promise<RetentionResult> {
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - options.retentionDays * 24 * 60 * 60 * 1000);

  return withTenant(database, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, async (tx) => {
    const result = await tx.client.query(
      'DELETE FROM domain_event WHERE published_at IS NOT NULL AND published_at < $1',
      [cutoff],
    );
    return { dataset: 'domain_event published rows', deleted: result.rowCount ?? 0 };
  });
}

/**
 * `idempotency_key` (per `expires_at`, AC-2, closing `P7.05` AC-4).
 */
export async function purgeExpiredIdempotencyKeys(
  database: VyraDatabase,
  options: { now?: Date } = {},
): Promise<RetentionResult> {
  const now = options.now ?? new Date();

  return withTenant(database, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, async (tx) => {
    const result = await tx.client.query('DELETE FROM idempotency_key WHERE expires_at < $1', [now]);
    return { dataset: 'idempotency_key', deleted: result.rowCount ?? 0 };
  });
}

/**
 * `knowledge_chunk` of a revoked (`tenant.status = 'closed'`) tenant (AC-1,
 * closing `P9.09`'s deferral). Runs per tenant via `withTenant` because
 * `knowledge_chunk`'s RLS policy is the plain per-tenant shape with no
 * platform-scope escape (`database-schema.md` §2's uniform policy, not the
 * §2.1 exception) — a cross-tenant sweep is inexpressible in one statement.
 * `vyra_app` already holds DELETE on this table (migration 0023).
 */
export async function purgeKnowledgeForClosedTenants(database: VyraDatabase): Promise<RetentionResult> {
  // Platform-owned, no RLS — the closed-tenant id list itself is readable
  // under the platform scope like any other tenant-table read (§2.1).
  const closed = await withTenant(database, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, async (tx) =>
    tx.client.query<{ id: string }>("SELECT id FROM tenant WHERE status = 'closed'"),
  );

  let deleted = 0;
  for (const { id: tenantId } of closed.rows) {
    const result = await withTenant(database, { tenantId }, (tx) =>
      tx.client.query('DELETE FROM knowledge_chunk WHERE tenant_id = $1', [tenantId]),
    );
    deleted += result.rowCount ?? 0;
  }
  return { dataset: 'knowledge_chunk of revoked tenant', deleted };
}

/** Runs every scheduled-purge job in `manifest.json`'s order. Each failure is independent — one dataset's error never blocks another's. */
export async function runAllRetentionJobs(
  privilegedDatabase: VyraDatabase,
  appDatabase: VyraDatabase,
  options: { performanceRetentionDays: number; webhookRetentionDays: number; domainEventRetentionDays: number; now?: Date },
): Promise<Array<RetentionResult | { dataset: string; error: string }>> {
  const jobs: Array<() => Promise<RetentionResult>> = [
    () => purgeExpiredAuditRecords(privilegedDatabase, { now: options.now }),
    () => purgeStalePerformanceRawPayloads(privilegedDatabase, { retentionDays: options.performanceRetentionDays, now: options.now }),
    () => purgeStaleWebhookPayloads(appDatabase, { retentionDays: options.webhookRetentionDays, now: options.now }),
    () => purgePublishedDomainEvents(privilegedDatabase, { retentionDays: options.domainEventRetentionDays, now: options.now }),
    () => purgeExpiredIdempotencyKeys(privilegedDatabase, { now: options.now }),
    () => purgeKnowledgeForClosedTenants(appDatabase),
  ];

  const results: Array<RetentionResult | { dataset: string; error: string }> = [];
  for (const job of jobs) {
    try {
      results.push(await job());
    } catch (error) {
      results.push({ dataset: 'unknown', error: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}
