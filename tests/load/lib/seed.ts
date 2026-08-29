import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { hashPassword, OWASP_MINIMUM_ARGON2_PARAMS } from '../../../packages/security/src/index';
import { seedCommercialFixture } from '../../../packages/database/test/support/commercial-fixtures';

/**
 * Class 14 fixture seeding (P16.09) — direct SQL against an admin
 * connection, the same convention every other test harness in this repo
 * uses (`apps/api/test/identity/support/test-app.ts`'s own `seedUser`,
 * `packages/database/test/support/commercial-fixtures.ts`'s
 * `seedCommercialFixture`, reused here rather than re-derived). Not the
 * transition engine: a load profile needs realistic *volume* of read-path
 * data, not a class-5-correct state history for every row.
 */

const LOAD_TEST_PASSWORD = 'Correct-Horse-Battery-Load-9!'; // ff19:allow fixed test-fixture password, not a real credential

export interface SeededTenant {
  tenantId: string;
  portalUserId: string;
  portalEmail: string;
}

export interface SeededInternalUser {
  userId: string;
  email: string;
  internalRole: string;
}

export interface SeedResult {
  tenants: SeededTenant[];
  internalUsers: SeededInternalUser[];
  password: string;
}

/**
 * Seeds `tenantCount` tenants (one portal user, a `growth`-plan subscription
 * with an open billing cycle and derived entitlement, a usage commit, and a
 * handful of content items across representative states) plus
 * `internalUserCount` shared internal users spread across the Studio/
 * Control roles the load scenarios exercise.
 */
export async function seedLoadFixtures(
  databaseUrl: string,
  tenantCount: number,
  internalUserCount: number,
): Promise<SeedResult> {
  const admin = new Client({ connectionString: databaseUrl });
  await admin.connect();
  try {
    const passwordHash = await hashPassword(LOAD_TEST_PASSWORD, OWASP_MINIMUM_ARGON2_PARAMS);
    const tenants: SeededTenant[] = [];

    for (let i = 0; i < tenantCount; i += 1) {
      const tenantId = randomUUID();
      const portalUserId = randomUUID();
      const portalEmail = `load-portal-${i}-${tenantId.slice(0, 8)}@vyra.load`;

      await admin.query('INSERT INTO tenant (id, name, slug) VALUES ($1, $2, $3)', [
        tenantId,
        `Load Tenant ${i}`,
        `load-tenant-${i}-${tenantId.slice(0, 8)}`,
      ]);
      await admin.query(
        `INSERT INTO "user" (id, email, password_hash, type, mfa_enrolled) VALUES ($1, $2, $3, 'portal', false)`,
        [portalUserId, portalEmail, passwordHash],
      );
      await admin.query(`INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1, $2, $3, 'portal_user')`, [
        randomUUID(),
        tenantId,
        portalUserId,
      ]);

      // GET /subscription and GET /usage/current-cycle need a real chain to
      // answer non-empty — the same fixture every P6 integration suite uses.
      const commercial = await seedCommercialFixture(admin as never, tenantId, 'growth');
      await admin.query(
        `INSERT INTO usage_ledger_entry (id, tenant_id, cycle_id, entry_type, seconds, direction, reason_code, created_by)
         VALUES ($1, $2, $3, 'commit', 120, 'debit', 'load_seed', 'system')`,
        [randomUUID(), tenantId, commercial.cycleId],
      );

      // A handful of content_request/content_item rows across representative
      // states — enough for list/read scenarios to return real pages.
      for (let j = 0; j < 5; j += 1) {
        const requestId = randomUUID();
        await admin.query(
          `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by)
           VALUES ($1, $2, 'load-test objective', 'instagram', $3)`,
          [requestId, tenantId, portalUserId],
        );
        const itemId = randomUUID();
        const state = j % 2 === 0 ? 'READY' : 'SCRIPT_REVIEW';
        await admin.query(
          `INSERT INTO content_item (id, tenant_id, request_id, state, state_entered_at)
           VALUES ($1, $2, $3, $4, now())`,
          [itemId, tenantId, requestId, state],
        );
      }

      tenants.push({ tenantId, portalUserId, portalEmail });
    }

    const internalRoles = ['OPERATIONS_MANAGER', 'QA_REVIEWER', 'ADMIN'];
    const internalUsers: SeededInternalUser[] = [];
    for (let i = 0; i < internalUserCount; i += 1) {
      const userId = randomUUID();
      const role = internalRoles[i % internalRoles.length]!;
      const email = `load-internal-${i}-${userId.slice(0, 8)}@vyra.load`;
      await admin.query(
        `INSERT INTO "user" (id, email, password_hash, type, internal_role, mfa_enrolled)
         VALUES ($1, $2, $3, 'internal', $4, false)`,
        [userId, email, passwordHash, role],
      );
      internalUsers.push({ userId, email, internalRole: role });
    }

    return { tenants, internalUsers, password: LOAD_TEST_PASSWORD };
  } finally {
    await admin.end();
  }
}

/**
 * Best-effort teardown — closes the load-test tenants rather than deleting
 * them. `usage_ledger_entry` is append-only (FF-11/FF-07: a database-level
 * trigger rejects DELETE regardless of role — proven directly against a real
 * instance while building this suite), and this system has no tenant
 * hard-delete feature at all (`tenant_status` is active/suspended/closed,
 * never "deleted" — matching how a real tenant's history is never erased).
 * A repeated load run's fixtures are therefore left as `closed`, harmless,
 * and identifiable by the `load-` email/objective prefixes, exactly as a
 * real churned tenant's history would be.
 */
export async function clearLoadFixtures(databaseUrl: string): Promise<void> {
  const admin = new Client({ connectionString: databaseUrl });
  await admin.connect();
  try {
    const users = await admin.query<{ id: string }>(`SELECT id FROM "user" WHERE email LIKE 'load-%@vyra.load'`);
    const userIds = users.rows.map((r) => r.id);
    if (userIds.length === 0) return;
    const tenants = await admin.query<{ id: string }>(
      `SELECT DISTINCT tenant_id AS id FROM membership WHERE user_id = ANY($1::uuid[])`,
      [userIds],
    );
    const tenantIds = tenants.rows.map((r) => r.id);
    if (tenantIds.length > 0) {
      await admin.query(`UPDATE tenant SET status = 'closed' WHERE id = ANY($1::uuid[])`, [tenantIds]);
    }
  } finally {
    await admin.end();
  }
}
