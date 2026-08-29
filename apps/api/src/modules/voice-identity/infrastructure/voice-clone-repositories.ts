import { randomUUID } from 'node:crypto';
import type { ProviderRef, VoiceCloneKind, VoiceCloneStatus, VoiceVerificationState } from '@vyra/contracts';
import { createNotification, type PoolClient } from '@vyra/database';
import { newCorrelationId } from '@vyra/observability';
import type { VoiceCloneAuditWriter, VoiceCloneNotifier, VoiceCloneRecord, VoiceCloneRepository } from '../domain/ports';

interface VoiceCloneRow {
  id: string;
  tenant_id: string;
  provider_ref: ProviderRef | null;
  kind: VoiceCloneKind;
  status: VoiceCloneStatus;
  consent_id: string;
  verification_state: VoiceVerificationState;
  revocation_propagation_state: 'pending' | 'succeeded' | 'failed' | null;
  revocation_attempts: number;
  revocation_last_error: string | null;
  created_at: Date;
}

function toRecord(row: VoiceCloneRow): VoiceCloneRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    providerRef: row.provider_ref,
    kind: row.kind,
    status: row.status,
    consentId: row.consent_id,
    verificationState: row.verification_state,
    revocationPropagationState: row.revocation_propagation_state,
    revocationAttempts: row.revocation_attempts,
    revocationLastError: row.revocation_last_error,
    createdAt: row.created_at,
  };
}

const CLONE_COLUMNS =
  'id, tenant_id, provider_ref, kind, status, consent_id, verification_state, ' +
  'revocation_propagation_state, revocation_attempts, revocation_last_error, created_at';

export class PgVoiceCloneRepository implements VoiceCloneRepository {
  constructor(private readonly client: PoolClient) {}

  async findById(tenantId: string, id: string): Promise<VoiceCloneRecord | null> {
    const result = await this.client.query<VoiceCloneRow>(
      `SELECT ${CLONE_COLUMNS} FROM voice_clone WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async findMostRecentForTenant(tenantId: string): Promise<VoiceCloneRecord | null> {
    const result = await this.client.query<VoiceCloneRow>(
      `SELECT ${CLONE_COLUMNS} FROM voice_clone WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [tenantId],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async findByConsentId(tenantId: string, consentId: string): Promise<VoiceCloneRecord | null> {
    const result = await this.client.query<VoiceCloneRow>(
      `SELECT ${CLONE_COLUMNS} FROM voice_clone WHERE tenant_id = $1 AND consent_id = $2`,
      [tenantId, consentId],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async insertDraft(record: {
    id: string;
    tenantId: string;
    kind: VoiceCloneKind;
    consentId: string;
  }): Promise<VoiceCloneRecord> {
    const result = await this.client.query<VoiceCloneRow>(
      `INSERT INTO voice_clone (id, tenant_id, kind, status, consent_id)
       VALUES ($1, $2, $3, 'draft', $4)
       RETURNING ${CLONE_COLUMNS}`,
      [record.id, record.tenantId, record.kind, record.consentId],
    );
    return toRecord(result.rows[0]!);
  }

  async setStatus(tenantId: string, id: string, status: VoiceCloneStatus): Promise<void> {
    await this.client.query(
      `UPDATE voice_clone SET status = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, status],
    );
  }

  async applyProviderRef(tenantId: string, id: string, providerRef: ProviderRef): Promise<void> {
    await this.client.query(
      `UPDATE voice_clone SET provider_ref = $3::jsonb, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, JSON.stringify(providerRef)],
    );
  }

  /** FF-12 — the sole write path for `status` + `verification_state` together. */
  async applyProviderState(
    tenantId: string,
    id: string,
    fields: { status: VoiceCloneStatus; verificationState: VoiceVerificationState },
  ): Promise<void> {
    await this.client.query(
      `UPDATE voice_clone SET status = $3, verification_state = $4, updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, fields.status, fields.verificationState],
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
      `UPDATE voice_clone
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

export class PgVoiceCloneAuditWriter implements VoiceCloneAuditWriter {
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
       VALUES ($1, $2, $3, $4, $5, 'voice_clone', $6, $7, $8::jsonb)`,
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

/** FR-NT01 "Voice Clone ready" (P16.06 AC-1). */
export class PgVoiceCloneNotifier implements VoiceCloneNotifier {
  constructor(private readonly client: PoolClient) {}

  async notifyReady(entry: { tenantId: string; cloneId: string; correlationId: string | null }): Promise<void> {
    const recipient = await this.client.query<{ user_id: string }>(
      `SELECT user_id FROM membership WHERE tenant_id = $1 AND role = 'portal_user' LIMIT 1`,
      [entry.tenantId],
    );
    const recipientRef = recipient.rows[0]?.user_id;
    if (!recipientRef) return; // no portal user on this tenant yet — nothing to notify.
    await createNotification(
      { client: this.client, tenantId: entry.tenantId, scope: 'tenant' },
      {
        kind: 'voice_clone_ready',
        recipientRef,
        payload: { cloneId: entry.cloneId },
        correlationId: entry.correlationId ?? newCorrelationId(),
      },
    );
  }
}
