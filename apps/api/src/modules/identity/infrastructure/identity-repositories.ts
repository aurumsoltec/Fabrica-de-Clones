import { randomUUID } from 'node:crypto';
import type { InternalRole } from '@vyra/contracts';
import type { PoolClient } from '@vyra/database';
import type {
  AuditEntry,
  AuditWriter,
  NewSession,
  SessionRecord,
  SessionRepository,
  UserRecord,
  UserRepository,
  UserStatus,
  UserType,
} from '../domain/ports';

/**
 * PostgreSQL-backed implementations of the `identity` domain ports, via
 * parameterised SQL on the `PoolClient` a `TenantContext` transaction
 * provides (architecture.md §4.1 rule 3 — only infrastructure/ may touch a
 * driver). All SQL is parameterised (FF-22): no value is ever interpolated
 * into a query string.
 */

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  status: UserStatus;
  type: UserType;
  internal_role: InternalRole | null;
  mfa_enrolled: boolean;
  mfa_secret_encrypted: Buffer | null;
  mfa_last_used_step: string | null;
  failed_attempts: number;
  locked_until: Date | null;
}

function toUserRecord(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    status: row.status,
    type: row.type,
    internalRole: row.internal_role,
    mfaEnrolled: row.mfa_enrolled,
    mfaSecretEncrypted: row.mfa_secret_encrypted,
    mfaLastUsedStep: row.mfa_last_used_step === null ? null : Number(row.mfa_last_used_step),
    failedAttempts: row.failed_attempts,
    lockedUntil: row.locked_until,
  };
}

const USER_COLUMNS =
  'id, email, password_hash, status, type, internal_role, mfa_enrolled, mfa_secret_encrypted, mfa_last_used_step, failed_attempts, locked_until';

export class PgUserRepository implements UserRepository {
  constructor(private readonly client: PoolClient) {}

  async findByEmail(email: string): Promise<UserRecord | null> {
    const result = await this.client.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM "user" WHERE email = $1`,
      [email],
    );
    return result.rows[0] ? toUserRecord(result.rows[0]) : null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const result = await this.client.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM "user" WHERE id = $1`,
      [id],
    );
    return result.rows[0] ? toUserRecord(result.rows[0]) : null;
  }

  async recordFailedAttempt(id: string, failedAttempts: number, lockedUntil: Date | null): Promise<void> {
    await this.client.query(
      `UPDATE "user" SET failed_attempts = $2, locked_until = $3, updated_at = now() WHERE id = $1`,
      [id, failedAttempts, lockedUntil],
    );
  }

  async clearLockout(id: string): Promise<void> {
    await this.client.query(
      `UPDATE "user" SET failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE id = $1`,
      [id],
    );
  }

  async rehashPassword(id: string, newHash: string): Promise<void> {
    await this.client.query(`UPDATE "user" SET password_hash = $2, updated_at = now() WHERE id = $1`, [
      id,
      newHash,
    ]);
  }

  async startMfaEnrolment(id: string, secretEncrypted: Buffer): Promise<void> {
    await this.client.query(
      `UPDATE "user" SET mfa_secret_encrypted = $2, mfa_enrolled = false, mfa_last_used_step = NULL, updated_at = now() WHERE id = $1`,
      [id, secretEncrypted],
    );
  }

  async confirmMfaEnrolment(id: string, lastUsedStep: number): Promise<void> {
    await this.client.query(
      `UPDATE "user" SET mfa_enrolled = true, mfa_last_used_step = $2, updated_at = now() WHERE id = $1`,
      [id, lastUsedStep],
    );
  }

  async recordMfaConsumedStep(id: string, step: number): Promise<void> {
    await this.client.query(`UPDATE "user" SET mfa_last_used_step = $2, updated_at = now() WHERE id = $1`, [
      id,
      step,
    ]);
  }

  async setInternalRole(id: string, role: InternalRole): Promise<void> {
    await this.client.query(`UPDATE "user" SET internal_role = $2, updated_at = now() WHERE id = $1`, [
      id,
      role,
    ]);
  }

  async portalTenantId(userId: string): Promise<string | null> {
    // MVP: exactly one portal_user membership per user (brief §7 policy).
    const result = await this.client.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM membership WHERE user_id = $1 AND role = 'portal_user' LIMIT 1`,
      [userId],
    );
    return result.rows[0]?.tenant_id ?? null;
  }

  async hasIdentityOwnerGrant(tenantId: string, userId: string): Promise<boolean> {
    const result = await this.client.query(
      `SELECT 1 FROM identity_owner_grant WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [tenantId, userId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}

interface SessionRow {
  id: string;
  user_id: string;
  tenant_id: string | null;
  issued_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  mfa_verified: boolean;
  last_seen_at: Date;
  ip: string | null;
  user_agent: string | null;
}

function toSessionRecord(row: SessionRow): SessionRecord {
  return {
    hash: row.id,
    userId: row.user_id,
    tenantId: row.tenant_id,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    mfaVerified: row.mfa_verified,
    lastSeenAt: row.last_seen_at,
    ip: row.ip,
    userAgent: row.user_agent,
  };
}

const SESSION_COLUMNS =
  'id, user_id, tenant_id, issued_at, expires_at, revoked_at, mfa_verified, last_seen_at, ip, user_agent';

export class PgSessionRepository implements SessionRepository {
  constructor(private readonly client: PoolClient) {}

  async create(session: NewSession): Promise<void> {
    await this.client.query(
      `INSERT INTO session (id, user_id, tenant_id, expires_at, mfa_verified, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        session.hash,
        session.userId,
        session.tenantId,
        session.expiresAt,
        session.mfaVerified,
        session.ip,
        session.userAgent,
      ],
    );
  }

  async findByHash(hash: string): Promise<SessionRecord | null> {
    const result = await this.client.query<SessionRow>(
      `SELECT ${SESSION_COLUMNS} FROM session WHERE id = $1`,
      [hash],
    );
    return result.rows[0] ? toSessionRecord(result.rows[0]) : null;
  }

  async markMfaVerified(hash: string): Promise<void> {
    await this.client.query(`UPDATE session SET mfa_verified = true WHERE id = $1`, [hash]);
  }

  async revoke(hash: string): Promise<void> {
    await this.client.query(`UPDATE session SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [
      hash,
    ]);
  }

  async revokeAllForUser(userId: string): Promise<number> {
    const result = await this.client.query(
      `UPDATE session SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
    return result.rowCount ?? 0;
  }

  async listActiveForUser(userId: string): Promise<SessionRecord[]> {
    const result = await this.client.query<SessionRow>(
      `SELECT ${SESSION_COLUMNS} FROM session
       WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
       ORDER BY last_seen_at DESC`,
      [userId],
    );
    return result.rows.map(toSessionRecord);
  }

  async touchLastSeen(hash: string): Promise<void> {
    await this.client.query(`UPDATE session SET last_seen_at = now() WHERE id = $1`, [hash]);
  }
}

export class PgAuditWriter implements AuditWriter {
  constructor(private readonly client: PoolClient) {}

  async write(entry: AuditEntry): Promise<void> {
    // security-architecture.md §9 — actor, action, subject, timestamp, and
    // the versions active at the time (here: none apply, so subject_version
    // and policy_version stay NULL, which is a valid "not applicable" state
    // distinct from an omitted column). retain_until defaults per §5.
    await this.client.query(
      `INSERT INTO audit_record
         (id, tenant_id, actor_user_id, actor_type, action, subject_type, subject_id, correlation_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        // database-schema.md §1 — primary keys are generated application-side.
        randomUUID(),
        entry.tenantId,
        entry.actorUserId,
        entry.actorType,
        entry.action,
        entry.subjectType,
        entry.subjectId,
        entry.correlationId,
        JSON.stringify(entry.metadata),
      ],
    );
  }
}
