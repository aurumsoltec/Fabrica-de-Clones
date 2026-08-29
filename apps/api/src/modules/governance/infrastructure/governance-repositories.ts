import { randomUUID } from 'node:crypto';
import type { ConsentPropagationState } from '@vyra/contracts';
import type { PoolClient } from '@vyra/database';
import type {
  ConsentRecord,
  ConsentRepository,
  GovernanceAuditWriter,
  IdentityOwnerRecord,
  IdentityOwnerRepository,
} from '../domain/ports';

/**
 * PostgreSQL-backed `governance` ports (module 21), via parameterised SQL on
 * the `PoolClient` a `TenantContext` transaction provides. All SQL is
 * parameterised (FF-22).
 */

interface IdentityOwnerRow {
  id: string;
  tenant_id: string;
  full_name: string;
  contact_ref: string | null;
}

function toOwner(row: IdentityOwnerRow): IdentityOwnerRecord {
  return { id: row.id, tenantId: row.tenant_id, fullName: row.full_name, contactRef: row.contact_ref };
}

export class PgIdentityOwnerRepository implements IdentityOwnerRepository {
  constructor(private readonly client: PoolClient) {}

  async insert(record: {
    id: string;
    tenantId: string;
    fullName: string;
    contactRef: string | null;
  }): Promise<IdentityOwnerRecord> {
    const result = await this.client.query<IdentityOwnerRow>(
      `INSERT INTO identity_owner (id, tenant_id, full_name, contact_ref)
       VALUES ($1, $2, $3, $4)
       RETURNING id, tenant_id, full_name, contact_ref`,
      [record.id, record.tenantId, record.fullName, record.contactRef],
    );
    return toOwner(result.rows[0]!);
  }

  async findById(tenantId: string, id: string): Promise<IdentityOwnerRecord | null> {
    const result = await this.client.query<IdentityOwnerRow>(
      `SELECT id, tenant_id, full_name, contact_ref FROM identity_owner WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    return result.rows[0] ? toOwner(result.rows[0]) : null;
  }

  /**
   * `identity_owner_grant` (migration 0004, P3.06 AC-5) — a distinct grant
   * from `portal_user`, queried directly here rather than through
   * `identity`'s repository: no module may import another module's
   * `infrastructure/` internals (architecture.md §4.1 rule 2); a direct read
   * of a shared table is the same pattern `identity`'s own repository
   * already uses for this exact table.
   */
  async hasIdentityOwnerGrant(tenantId: string, userId: string): Promise<boolean> {
    const result = await this.client.query(
      `SELECT 1 FROM identity_owner_grant WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [tenantId, userId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}

interface ConsentRow {
  id: string;
  tenant_id: string;
  identity_owner_id: string;
  scope: { allowedUses: string[] };
  prohibited_uses: string[];
  consent_version: number;
  evidence_ref: string;
  valid_from: Date;
  valid_until: Date | null;
  granted_at: Date;
  granted_by: string;
  revoked_at: Date | null;
  revocation_reason: string | null;
  propagation_state: ConsentPropagationState | null;
}

function toConsent(row: ConsentRow): ConsentRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    identityOwnerId: row.identity_owner_id,
    scope: row.scope,
    prohibitedUses: row.prohibited_uses,
    consentVersion: row.consent_version,
    evidenceRef: row.evidence_ref,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    grantedAt: row.granted_at,
    grantedBy: row.granted_by,
    revokedAt: row.revoked_at,
    revocationReason: row.revocation_reason,
    propagationState: row.propagation_state,
  };
}

const CONSENT_COLUMNS =
  'id, tenant_id, identity_owner_id, scope, prohibited_uses, consent_version, evidence_ref, ' +
  'valid_from, valid_until, granted_at, granted_by, revoked_at, revocation_reason, propagation_state';

export class PgConsentRepository implements ConsentRepository {
  constructor(private readonly client: PoolClient) {}

  async findById(tenantId: string, id: string): Promise<ConsentRecord | null> {
    const result = await this.client.query<ConsentRow>(
      `SELECT ${CONSENT_COLUMNS} FROM consent WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    return result.rows[0] ? toConsent(result.rows[0]) : null;
  }

  async findCurrentVersion(tenantId: string, identityOwnerId: string): Promise<ConsentRecord | null> {
    const result = await this.client.query<ConsentRow>(
      `SELECT ${CONSENT_COLUMNS} FROM consent
       WHERE tenant_id = $1 AND identity_owner_id = $2
       ORDER BY consent_version DESC
       LIMIT 1`,
      [tenantId, identityOwnerId],
    );
    return result.rows[0] ? toConsent(result.rows[0]) : null;
  }

  async listByTenant(tenantId: string): Promise<ConsentRecord[]> {
    const result = await this.client.query<ConsentRow>(
      `SELECT ${CONSENT_COLUMNS} FROM consent WHERE tenant_id = $1 ORDER BY granted_at DESC`,
      [tenantId],
    );
    return result.rows.map(toConsent);
  }

  async insert(record: {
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
  }): Promise<ConsentRecord> {
    const result = await this.client.query<ConsentRow>(
      `INSERT INTO consent
         (id, tenant_id, identity_owner_id, scope, prohibited_uses, consent_version,
          evidence_ref, valid_from, valid_until, granted_by)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10)
       RETURNING ${CONSENT_COLUMNS}`,
      [
        record.id,
        record.tenantId,
        record.identityOwnerId,
        JSON.stringify(record.scope),
        JSON.stringify(record.prohibitedUses),
        record.consentVersion,
        record.evidenceRef,
        record.validFrom,
        record.validUntil,
        record.grantedBy,
      ],
    );
    return toConsent(result.rows[0]!);
  }

  async revoke(
    tenantId: string,
    id: string,
    fields: { revokedAt: Date; revocationReason: string; propagationState: ConsentPropagationState },
  ): Promise<void> {
    await this.client.query(
      `UPDATE consent SET revoked_at = $3, revocation_reason = $4, propagation_state = $5
       WHERE tenant_id = $1 AND id = $2 AND revoked_at IS NULL`,
      [tenantId, id, fields.revokedAt, fields.revocationReason, fields.propagationState],
    );
  }

  async applyPropagationState(tenantId: string, id: string, state: ConsentPropagationState): Promise<void> {
    await this.client.query(
      `UPDATE consent SET propagation_state = $3 WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, state],
    );
  }
}

export class PgGovernanceAuditWriter implements GovernanceAuditWriter {
  constructor(private readonly client: PoolClient) {}

  async write(entry: {
    tenantId: string;
    actorUserId: string | null;
    actorType: 'portal' | 'internal';
    action: string;
    subjectType: 'consent' | 'identity_owner';
    subjectId: string;
    correlationId: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    await this.client.query(
      `INSERT INTO audit_record
         (id, tenant_id, actor_user_id, actor_type, action, subject_type, subject_id, correlation_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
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
