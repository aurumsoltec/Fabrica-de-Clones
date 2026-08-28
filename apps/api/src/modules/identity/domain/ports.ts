import type { InternalRole } from '@vyra/contracts';

/**
 * Repository ports for the `identity` module (architecture.md §4.2:
 * "application/ imports domain and ports, never infrastructure").
 *
 * Framework- and driver-free by construction (no `pg`, no `drizzle-orm`
 * import here — architecture.md §4.1 rule 3): infrastructure/persistence
 * implements these against real PostgreSQL through `@vyra/database`'s
 * `TenantContext`.
 */

export type UserType = 'portal' | 'internal';
export type UserStatus = 'active' | 'suspended' | 'locked' | 'closed';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  status: UserStatus;
  type: UserType;
  internalRole: InternalRole | null;
  mfaEnrolled: boolean;
  /** Encrypted at rest (AES-256-GCM). Never decrypted outside the MFA use case. */
  mfaSecretEncrypted: Buffer | null;
  mfaLastUsedStep: number | null;
  failedAttempts: number;
  lockedUntil: Date | null;
}

export interface SessionRecord {
  /** SHA-256 of the raw token — the only form that ever leaves the database. */
  hash: string;
  userId: string;
  tenantId: string | null;
  issuedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  mfaVerified: boolean;
  lastSeenAt: Date;
  ip: string | null;
  userAgent: string | null;
}

export interface NewSession {
  hash: string;
  userId: string;
  tenantId: string | null;
  expiresAt: Date;
  mfaVerified: boolean;
  ip: string | null;
  userAgent: string | null;
}

export interface UserRepository {
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  recordFailedAttempt(id: string, failedAttempts: number, lockedUntil: Date | null): Promise<void>;
  clearLockout(id: string): Promise<void>;
  rehashPassword(id: string, newHash: string): Promise<void>;
  startMfaEnrolment(id: string, secretEncrypted: Buffer): Promise<void>;
  confirmMfaEnrolment(id: string, lastUsedStep: number): Promise<void>;
  recordMfaConsumedStep(id: string, step: number): Promise<void>;
  setInternalRole(id: string, role: InternalRole): Promise<void>;
  /** The tenant a portal user belongs to, via `membership` (MVP: exactly one). */
  portalTenantId(userId: string): Promise<string | null>;
  /**
   * Whether `userId` holds an active `identity_owner_grant` for `tenantId`
   * (P3.06 AC-5 — a distinct grant from `portal_user`, checked independently).
   */
  hasIdentityOwnerGrant(tenantId: string, userId: string): Promise<boolean>;
}

export interface SessionRepository {
  create(session: NewSession): Promise<void>;
  findByHash(hash: string): Promise<SessionRecord | null>;
  markMfaVerified(hash: string): Promise<void>;
  revoke(hash: string): Promise<void>;
  /** P3.02 — the administrator revocation path (EX-P3-01). Returns the count revoked. */
  revokeAllForUser(userId: string): Promise<number>;
  listActiveForUser(userId: string): Promise<SessionRecord[]>;
  touchLastSeen(hash: string): Promise<void>;
}

export interface AuditEntry {
  actorUserId: string | null;
  actorType: UserType;
  action: string;
  subjectType: string;
  subjectId: string;
  tenantId: string | null;
  correlationId: string | null;
  metadata: Record<string, unknown>;
}

export interface AuditWriter {
  write(entry: AuditEntry): Promise<void>;
}

/** The bundle a unit of work exposes inside one transaction (P3.08 AC-3). */
export interface IdentityRepositories {
  users: UserRepository;
  sessions: SessionRepository;
  audit: AuditWriter;
}

export const IDENTITY_UNIT_OF_WORK = Symbol('IDENTITY_UNIT_OF_WORK');

/**
 * Runs `fn` inside one database transaction that can read/write `user`
 * (platform-owned, no RLS) and write `session`/`audit_record` (nullable
 * tenant, RLS-protected) — so an action and its audit record either both
 * commit or both roll back (P3.08 AC-3).
 *
 * `tenantId: null` — platform scope: login, MFA, and internal/control
 * actions, none of which act on behalf of a chosen tenant.
 * `tenantId: <uuid>` — a portal user's own tenant, for self-service routes
 * (e.g. listing/revoking one's own sessions).
 */
export interface IdentityUnitOfWork {
  run<T>(tenantId: string | null, fn: (repos: IdentityRepositories) => Promise<T>): Promise<T>;
}
