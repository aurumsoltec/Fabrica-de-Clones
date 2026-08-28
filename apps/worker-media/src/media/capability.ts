import type { TenantTransaction } from '@vyra/database';

/**
 * Capability check — `provider-architecture.md` §2, ASM-HG01 (P11.03 AC-3).
 *
 * Avatar V is never assumed. Mirrors `DigitalTwinService.assertSupportsCapability`
 * (apps/api) exactly, since `apps/worker-media` cannot import apps/api's
 * internals (architecture.md §2.2): read the tenant's live `digital_twin`,
 * its stored `provider_capability_snapshot`, and refuse before any provider
 * call if the requirement is absent or unsupported (§2: "never silently
 * downgrades the engine").
 */

export const CAPABILITY_UNSUPPORTED_REASON = 'capability_unsupported';

export class CapabilityUnsupportedError extends Error {
  constructor(public readonly reason: string) {
    super(`engine capability unsupported: ${reason}`);
    this.name = 'CapabilityUnsupportedError';
  }
}

interface TwinRow {
  status: string;
  capability_snapshot_id: string | null;
}

interface SnapshotRow {
  capabilities: Array<{ name: string; supported: boolean }>;
}

/** Throws `CapabilityUnsupportedError` unless the tenant's active twin supports `requirement`. */
export async function assertEngineCapability(tx: TenantTransaction, requirement: string): Promise<void> {
  const twinResult = await tx.client.query<TwinRow>(
    `SELECT status, capability_snapshot_id FROM digital_twin
      WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [tx.tenantId],
  );
  const twin = twinResult.rows[0];
  if (!twin) throw new CapabilityUnsupportedError('no_digital_twin');
  if (twin.status !== 'active') throw new CapabilityUnsupportedError(`twin_not_active:${twin.status}`);
  if (!twin.capability_snapshot_id) throw new CapabilityUnsupportedError(CAPABILITY_UNSUPPORTED_REASON);

  const snapshotResult = await tx.client.query<SnapshotRow>(
    'SELECT capabilities FROM provider_capability_snapshot WHERE id = $1',
    [twin.capability_snapshot_id],
  );
  const capabilities = snapshotResult.rows[0]?.capabilities ?? [];
  const match = capabilities.find((c) => c.name === requirement);
  if (!match || !match.supported) throw new CapabilityUnsupportedError(CAPABILITY_UNSUPPORTED_REASON);
}
