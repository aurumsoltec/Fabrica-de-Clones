import { randomUUID } from 'node:crypto';
import type { DigitalTwinStatus, ProviderRef } from '@vyra/contracts';
import { createNotification, type PoolClient } from '@vyra/database';
import { newCorrelationId } from '@vyra/observability';
import type {
  DigitalTwinAuditWriter,
  DigitalTwinNotifier,
  DigitalTwinRecord,
  DigitalTwinRepository,
  ProviderCapabilitySnapshotRecord,
  ProviderCapabilitySnapshotRepository,
} from '../domain/ports';

interface TwinRow {
  id: string;
  tenant_id: string;
  provider_ref: ProviderRef | null;
  engine: string | null;
  status: DigitalTwinStatus;
  capability_snapshot_id: string | null;
  consent_id: string;
  revocation_propagation_state: 'pending' | 'succeeded' | 'failed' | null;
  revocation_attempts: number;
  revocation_last_error: string | null;
  created_at: Date;
}

function toRecord(row: TwinRow): DigitalTwinRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    providerRef: row.provider_ref,
    engine: row.engine,
    status: row.status,
    capabilitySnapshotId: row.capability_snapshot_id,
    consentId: row.consent_id,
    revocationPropagationState: row.revocation_propagation_state,
    revocationAttempts: row.revocation_attempts,
    revocationLastError: row.revocation_last_error,
    createdAt: row.created_at,
  };
}

const TWIN_COLUMNS =
  'id, tenant_id, provider_ref, engine, status, capability_snapshot_id, consent_id, ' +
  'revocation_propagation_state, revocation_attempts, revocation_last_error, created_at';

export class PgDigitalTwinRepository implements DigitalTwinRepository {
  constructor(private readonly client: PoolClient) {}

  async findById(tenantId: string, id: string): Promise<DigitalTwinRecord | null> {
    const result = await this.client.query<TwinRow>(
      `SELECT ${TWIN_COLUMNS} FROM digital_twin WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async findLiveForTenant(tenantId: string): Promise<DigitalTwinRecord | null> {
    const result = await this.client.query<TwinRow>(
      `SELECT ${TWIN_COLUMNS} FROM digital_twin
       WHERE tenant_id = $1 AND status NOT IN ('revoked', 'failed')
       LIMIT 1`,
      [tenantId],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async findMostRecentForTenant(tenantId: string): Promise<DigitalTwinRecord | null> {
    const result = await this.client.query<TwinRow>(
      `SELECT ${TWIN_COLUMNS} FROM digital_twin
       WHERE tenant_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [tenantId],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async findByConsentId(tenantId: string, consentId: string): Promise<DigitalTwinRecord | null> {
    const result = await this.client.query<TwinRow>(
      `SELECT ${TWIN_COLUMNS} FROM digital_twin WHERE tenant_id = $1 AND consent_id = $2`,
      [tenantId, consentId],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async insertDraft(record: { id: string; tenantId: string; consentId: string }): Promise<DigitalTwinRecord> {
    const result = await this.client.query<TwinRow>(
      `INSERT INTO digital_twin (id, tenant_id, status, consent_id)
       VALUES ($1, $2, 'draft', $3)
       RETURNING ${TWIN_COLUMNS}`,
      [record.id, record.tenantId, record.consentId],
    );
    return toRecord(result.rows[0]!);
  }

  async setStatus(tenantId: string, id: string, status: DigitalTwinStatus): Promise<void> {
    await this.client.query(
      `UPDATE digital_twin SET status = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, status],
    );
  }

  async applyProvisioning(
    tenantId: string,
    id: string,
    fields: { providerRef: ProviderRef; status: DigitalTwinStatus },
  ): Promise<void> {
    await this.client.query(
      `UPDATE digital_twin SET provider_ref = $3::jsonb, status = $4, updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, JSON.stringify(fields.providerRef), fields.status],
    );
  }

  async applyActivation(
    tenantId: string,
    id: string,
    fields: { engine: string; capabilitySnapshotId: string },
  ): Promise<void> {
    await this.client.query(
      `UPDATE digital_twin SET engine = $3, capability_snapshot_id = $4, status = 'active', updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, fields.engine, fields.capabilitySnapshotId],
    );
  }

  async applyRevocationPropagation(
    tenantId: string,
    id: string,
    fields: {
      revocationPropagationState: 'pending' | 'succeeded' | 'failed';
      revocationAttempts: number;
      revocationLastError: string | null;
    },
  ): Promise<void> {
    await this.client.query(
      `UPDATE digital_twin
       SET revocation_propagation_state = $3, revocation_attempts = $4, revocation_last_error = $5, updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, fields.revocationPropagationState, fields.revocationAttempts, fields.revocationLastError],
    );
  }

  async isConsentActive(tenantId: string, consentId: string): Promise<boolean> {
    const result = await this.client.query<{ active: boolean }>(
      `SELECT (revoked_at IS NULL AND valid_from <= now() AND (valid_until IS NULL OR valid_until > now())) AS active
       FROM consent WHERE tenant_id = $1 AND id = $2`,
      [tenantId, consentId],
    );
    return result.rows[0]?.active === true;
  }
}

export class PgProviderCapabilitySnapshotRepository implements ProviderCapabilitySnapshotRepository {
  constructor(private readonly client: PoolClient) {}

  async insert(record: { id: string; providerRef: ProviderRef; capabilities: unknown }): Promise<void> {
    await this.client.query(
      `INSERT INTO provider_capability_snapshot (id, provider_ref, capabilities) VALUES ($1, $2::jsonb, $3::jsonb)`,
      [record.id, JSON.stringify(record.providerRef), JSON.stringify(record.capabilities)],
    );
  }

  async findById(id: string): Promise<ProviderCapabilitySnapshotRecord | null> {
    const result = await this.client.query<{ id: string; provider_ref: ProviderRef; capabilities: unknown }>(
      `SELECT id, provider_ref, capabilities FROM provider_capability_snapshot WHERE id = $1`,
      [id],
    );
    const row = result.rows[0];
    return row ? { id: row.id, providerRef: row.provider_ref, capabilities: row.capabilities } : null;
  }
}

export class PgDigitalTwinAuditWriter implements DigitalTwinAuditWriter {
  constructor(private readonly client: PoolClient) {}

  async write(entry: {
    tenantId: string;
    actorUserId: string | null;
    actorType: 'portal' | 'internal';
    action: string;
    subjectId: string;
    correlationId: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    await this.client.query(
      `INSERT INTO audit_record
         (id, tenant_id, actor_user_id, actor_type, action, subject_type, subject_id, correlation_id, metadata)
       VALUES ($1, $2, $3, $4, $5, 'digital_twin', $6, $7, $8::jsonb)`,
      [
        randomUUID(),
        entry.tenantId,
        entry.actorUserId,
        entry.actorType,
        entry.action,
        entry.subjectId,
        entry.correlationId,
        JSON.stringify(entry.metadata),
      ],
    );
  }
}

/** FR-NT01 "Digital Twin active" (P16.06 AC-1). */
export class PgDigitalTwinNotifier implements DigitalTwinNotifier {
  constructor(private readonly client: PoolClient) {}

  async notifyActive(entry: { tenantId: string; twinId: string; correlationId: string | null }): Promise<void> {
    const recipient = await this.client.query<{ user_id: string }>(
      `SELECT user_id FROM membership WHERE tenant_id = $1 AND role = 'portal_user' LIMIT 1`,
      [entry.tenantId],
    );
    const recipientRef = recipient.rows[0]?.user_id;
    if (!recipientRef) return; // no portal user on this tenant yet — nothing to notify.
    await createNotification(
      { client: this.client, tenantId: entry.tenantId, scope: 'tenant' },
      {
        kind: 'digital_twin_active',
        recipientRef,
        payload: { twinId: entry.twinId },
        correlationId: entry.correlationId ?? newCorrelationId(),
      },
    );
  }
}
