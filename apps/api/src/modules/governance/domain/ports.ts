import type { ConsentPropagationState } from '@vyra/contracts';

/**
 * Repository ports for `governance` (module 21). Framework- and
 * driver-free (architecture.md §4.1 rule 3).
 */

export interface IdentityOwnerRecord {
  id: string;
  tenantId: string;
  fullName: string;
  contactRef: string | null;
}

export interface ConsentRecord {
  id: string;
  tenantId: string;
  identityOwnerId: string;
  scope: { allowedUses: string[] };
  prohibitedUses: string[];
  consentVersion: number;
  evidenceRef: string;
  validFrom: Date;
  validUntil: Date | null;
  grantedAt: Date;
  grantedBy: string;
  revokedAt: Date | null;
  revocationReason: string | null;
  propagationState: ConsentPropagationState | null;
}

export interface IdentityOwnerRepository {
  insert(record: { id: string; tenantId: string; fullName: string; contactRef: string | null }): Promise<IdentityOwnerRecord>;
  findById(tenantId: string, id: string): Promise<IdentityOwnerRecord | null>;
  /** P5.02 AC-3 — whether `userId` holds an active `identity_owner_grant` for `tenantId`. */
  hasIdentityOwnerGrant(tenantId: string, userId: string): Promise<boolean>;
}

export interface ConsentRepository {
  findById(tenantId: string, id: string): Promise<ConsentRecord | null>;
  /** The highest-numbered version recorded for this owner, active or not. */
  findCurrentVersion(tenantId: string, identityOwnerId: string): Promise<ConsentRecord | null>;
  /** ADR-0037 (P22.09 AC-2) — every consent recorded for the tenant, newest first (one row per identity-owner version history). */
  listByTenant(tenantId: string): Promise<ConsentRecord[]>;
  insert(record: {
    id: string;
    tenantId: string;
    identityOwnerId: string;
    scope: { allowedUses: string[] };
    prohibitedUses: string[];
    consentVersion: number;
    evidenceRef: string;
    validFrom: Date;
    validUntil: Date | null;
    grantedBy: string;
  }): Promise<ConsentRecord>;
  /** Revocation is the only sanctioned mutation of an existing row (I-GV3). */
  revoke(
    tenantId: string,
    id: string,
    fields: { revokedAt: Date; revocationReason: string; propagationState: ConsentPropagationState },
  ): Promise<void>;
  applyPropagationState(tenantId: string, id: string, state: ConsentPropagationState): Promise<void>;
}

export interface GovernanceAuditWriter {
  write(entry: {
    tenantId: string;
    actorUserId: string | null;
    actorType: 'portal' | 'internal';
    action: string;
    subjectType: 'consent' | 'identity_owner';
    subjectId: string;
    correlationId: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void>;
}

export interface GovernanceRepositories {
  identityOwners: IdentityOwnerRepository;
  consents: ConsentRepository;
  audit: GovernanceAuditWriter;
}

export const GOVERNANCE_UNIT_OF_WORK = Symbol('GOVERNANCE_UNIT_OF_WORK');

export interface GovernanceUnitOfWork {
  run<T>(tenantId: string, fn: (repos: GovernanceRepositories) => Promise<T>): Promise<T>;
}
