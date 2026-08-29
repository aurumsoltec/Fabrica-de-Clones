import { randomUUID } from 'node:crypto';
import type { IdentityElement } from '@vyra/contracts';
import type { PoolClient } from '@vyra/database';
import type {
  DigitalIdentityRecord,
  DigitalIdentityRepository,
  IdentityVersionRecord,
  IdentityVersionRepository,
} from '../domain/ports';

/**
 * PostgreSQL-backed `digital-identity` ports (module 4), via parameterised
 * SQL on the `PoolClient` a `TenantContext` transaction provides. All SQL is
 * parameterised (FF-22).
 */

interface DigitalIdentityRow {
  id: string;
  tenant_id: string;
  status: 'active' | 'archived';
}

interface IdentityVersionRow {
  id: string;
  tenant_id: string;
  digital_identity_id: string;
  element: IdentityElement;
  version_number: number;
  payload: Record<string, unknown>;
  active_from: Date;
  active_to: Date | null;
}

function toIdentity(row: DigitalIdentityRow): DigitalIdentityRecord {
  return { id: row.id, tenantId: row.tenant_id, status: row.status };
}

function toVersion(row: IdentityVersionRow): IdentityVersionRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    digitalIdentityId: row.digital_identity_id,
    element: row.element,
    versionNumber: row.version_number,
    payload: row.payload,
    activeFrom: row.active_from,
    activeTo: row.active_to,
  };
}

export class PgDigitalIdentityRepository implements DigitalIdentityRepository {
  constructor(private readonly client: PoolClient) {}

  async find(tenantId: string): Promise<DigitalIdentityRecord | null> {
    const result = await this.client.query<DigitalIdentityRow>(
      `SELECT id, tenant_id, status FROM digital_identity WHERE tenant_id = $1 LIMIT 1`,
      [tenantId],
    );
    return result.rows[0] ? toIdentity(result.rows[0]) : null;
  }

  async findOrCreate(tenantId: string): Promise<DigitalIdentityRecord> {
    const existing = await this.find(tenantId);
    if (existing) return existing;

    const id = randomUUID();
    const result = await this.client.query<DigitalIdentityRow>(
      `INSERT INTO digital_identity (id, tenant_id) VALUES ($1, $2)
       ON CONFLICT (tenant_id) DO NOTHING
       RETURNING id, tenant_id, status`,
      [id, tenantId],
    );
    if (result.rows[0]) return toIdentity(result.rows[0]);
    // A concurrent creator won the race; read what they created.
    const found = await this.find(tenantId);
    if (!found) throw new Error('digital_identity insert raced but no row is visible');
    return found;
  }
}

const VERSION_COLUMNS =
  'id, tenant_id, digital_identity_id, element, version_number, payload, active_from, active_to';

export class PgIdentityVersionRepository implements IdentityVersionRepository {
  constructor(private readonly client: PoolClient) {}

  async findActive(
    tenantId: string,
    digitalIdentityId: string,
    element: IdentityElement,
  ): Promise<IdentityVersionRecord | null> {
    const result = await this.client.query<IdentityVersionRow>(
      `SELECT ${VERSION_COLUMNS} FROM identity_version
       WHERE tenant_id = $1 AND digital_identity_id = $2 AND element = $3 AND active_to IS NULL`,
      [tenantId, digitalIdentityId, element],
    );
    return result.rows[0] ? toVersion(result.rows[0]) : null;
  }

  async findActiveAt(
    tenantId: string,
    digitalIdentityId: string,
    element: IdentityElement,
    at: Date,
  ): Promise<IdentityVersionRecord | null> {
    const result = await this.client.query<IdentityVersionRow>(
      `SELECT ${VERSION_COLUMNS} FROM identity_version
       WHERE tenant_id = $1 AND digital_identity_id = $2 AND element = $3
         AND active_from <= $4 AND (active_to IS NULL OR active_to > $4)`,
      [tenantId, digitalIdentityId, element, at],
    );
    return result.rows[0] ? toVersion(result.rows[0]) : null;
  }

  async findAllActive(tenantId: string, digitalIdentityId: string): Promise<IdentityVersionRecord[]> {
    const result = await this.client.query<IdentityVersionRow>(
      `SELECT ${VERSION_COLUMNS} FROM identity_version
       WHERE tenant_id = $1 AND digital_identity_id = $2 AND active_to IS NULL
       ORDER BY element`,
      [tenantId, digitalIdentityId],
    );
    return result.rows.map(toVersion);
  }

  async findAllForTenant(tenantId: string, digitalIdentityId: string): Promise<IdentityVersionRecord[]> {
    const result = await this.client.query<IdentityVersionRow>(
      `SELECT ${VERSION_COLUMNS} FROM identity_version
       WHERE tenant_id = $1 AND digital_identity_id = $2
       ORDER BY element, version_number DESC`,
      [tenantId, digitalIdentityId],
    );
    return result.rows.map(toVersion);
  }

  async closeActive(
    tenantId: string,
    digitalIdentityId: string,
    element: IdentityElement,
    closedAt: Date,
  ): Promise<void> {
    await this.client.query(
      `UPDATE identity_version SET active_to = $4
       WHERE tenant_id = $1 AND digital_identity_id = $2 AND element = $3 AND active_to IS NULL`,
      [tenantId, digitalIdentityId, element, closedAt],
    );
  }

  async nextVersionNumber(
    tenantId: string,
    digitalIdentityId: string,
    element: IdentityElement,
  ): Promise<number> {
    const result = await this.client.query<{ max: number | null }>(
      `SELECT MAX(version_number) AS max FROM identity_version
       WHERE tenant_id = $1 AND digital_identity_id = $2 AND element = $3`,
      [tenantId, digitalIdentityId, element],
    );
    return (result.rows[0]?.max ?? 0) + 1;
  }

  async insert(record: {
    id: string;
    tenantId: string;
    digitalIdentityId: string;
    element: IdentityElement;
    versionNumber: number;
    payload: Record<string, unknown>;
    activeFrom: Date;
  }): Promise<IdentityVersionRecord> {
    const result = await this.client.query<IdentityVersionRow>(
      `INSERT INTO identity_version
         (id, tenant_id, digital_identity_id, element, version_number, payload, active_from)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       RETURNING ${VERSION_COLUMNS}`,
      [
        record.id,
        record.tenantId,
        record.digitalIdentityId,
        record.element,
        record.versionNumber,
        JSON.stringify(record.payload),
        record.activeFrom,
      ],
    );
    return toVersion(result.rows[0]!);
  }
}
