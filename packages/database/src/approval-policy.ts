import type { TenantTransaction } from './tenant-context';

/**
 * Per-tenant script/video approval policy (P8.09, FR-AP01/AP02, migration 0021).
 *
 * `qaApprovalMode` deliberately does not exist here — see the migration's own
 * comment: VYRA QA (T13) is `HUMAN_REQUIRED` and not tenant-configurable
 * (ADR-0033, FR-AP05). This module only reads/writes the tenant's *own*
 * acceptance-step configuration.
 */

export type ApprovalMode = 'MANUAL' | 'AUTO';

export interface ApprovalPolicy {
  tenantId: string;
  scriptApprovalMode: ApprovalMode;
  videoApprovalMode: ApprovalMode;
}

interface PolicyRowDb {
  tenant_id: string;
  script_approval_mode: ApprovalMode;
  video_approval_mode: ApprovalMode;
}

const mapPolicy = (r: PolicyRowDb): ApprovalPolicy => ({
  tenantId: r.tenant_id,
  scriptApprovalMode: r.script_approval_mode,
  videoApprovalMode: r.video_approval_mode,
});

/** No row for a tenant means the schema default: MANUAL for both steps (AC-1). */
export const DEFAULT_APPROVAL_POLICY: Omit<ApprovalPolicy, 'tenantId'> = {
  scriptApprovalMode: 'MANUAL',
  videoApprovalMode: 'MANUAL',
};

export async function getApprovalPolicy(tx: TenantTransaction): Promise<ApprovalPolicy> {
  const result = await tx.client.query<PolicyRowDb>(
    'SELECT * FROM tenant_approval_policy WHERE tenant_id = $1',
    [tx.tenantId],
  );
  const row = result.rows[0];
  return row ? mapPolicy(row) : { tenantId: tx.tenantId, ...DEFAULT_APPROVAL_POLICY };
}

export interface SetApprovalPolicyInput {
  scriptApprovalMode?: ApprovalMode;
  videoApprovalMode?: ApprovalMode;
  updatedBy: string;
}

/**
 * Upserts the tenant's policy row. Authorization (ADMIN actor) is the
 * caller's responsibility — this function's job is the write.
 */
export async function setApprovalPolicy(
  tx: TenantTransaction,
  input: SetApprovalPolicyInput,
): Promise<ApprovalPolicy> {
  const current = await getApprovalPolicy(tx);
  const scriptApprovalMode = input.scriptApprovalMode ?? current.scriptApprovalMode;
  const videoApprovalMode = input.videoApprovalMode ?? current.videoApprovalMode;

  const result = await tx.client.query<PolicyRowDb>(
    `INSERT INTO tenant_approval_policy (tenant_id, script_approval_mode, video_approval_mode, updated_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (tenant_id) DO UPDATE
       SET script_approval_mode = EXCLUDED.script_approval_mode,
           video_approval_mode = EXCLUDED.video_approval_mode,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()
     RETURNING *`,
    [tx.tenantId, scriptApprovalMode, videoApprovalMode, input.updatedBy],
  );
  return mapPolicy(result.rows[0]!);
}
