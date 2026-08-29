import type { DigitalTwinStatus, ProviderRef } from '@vyra/contracts';

/**
 * Repository ports for `digital-twin` (module 5). Framework- and
 * driver-free (architecture.md §4.1 rule 3 — domain/ imports contracts only,
 * not even `packages/providers`; the `AvatarProvider` port is wired at the
 * application layer instead, via the `AVATAR_PROVIDER` token declared here).
 */

export interface DigitalTwinRecord {
  id: string;
  tenantId: string;
  providerRef: ProviderRef | null;
  engine: string | null;
  status: DigitalTwinStatus;
  capabilitySnapshotId: string | null;
  consentId: string;
  revocationPropagationState: 'pending' | 'succeeded' | 'failed' | null;
  revocationAttempts: number;
  revocationLastError: string | null;
  /** ADR-0037 (P22.09) — the identity-asset list's own timeline column. */
  createdAt: Date;
}

export interface DigitalTwinRepository {
  findById(tenantId: string, id: string): Promise<DigitalTwinRecord | null>;
  /** The tenant's one live (non-revoked, non-failed) twin, if any (NG3). */
  findLiveForTenant(tenantId: string): Promise<DigitalTwinRecord | null>;
  /** The tenant's most recently created twin regardless of status, for status reporting. */
  findMostRecentForTenant(tenantId: string): Promise<DigitalTwinRecord | null>;
  findByConsentId(tenantId: string, consentId: string): Promise<DigitalTwinRecord | null>;
  insertDraft(record: { id: string; tenantId: string; consentId: string }): Promise<DigitalTwinRecord>;
  setStatus(tenantId: string, id: string, status: DigitalTwinStatus): Promise<void>;
  applyProvisioning(
    tenantId: string,
    id: string,
    fields: { providerRef: ProviderRef; status: DigitalTwinStatus },
  ): Promise<void>;
  applyActivation(
    tenantId: string,
    id: string,
    fields: { engine: string; capabilitySnapshotId: string },
  ): Promise<void>;
  applyRevocationPropagation(
    tenantId: string,
    id: string,
    fields: {
      revocationPropagationState: 'pending' | 'succeeded' | 'failed';
      revocationAttempts: number;
      revocationLastError: string | null;
    },
  ): Promise<void>;
  /** Direct read of the shared `consent` table's activity — avoids a cross-module dependency on `governance`. */
  isConsentActive(tenantId: string, consentId: string): Promise<boolean>;
}

export interface ProviderCapabilitySnapshotRecord {
  id: string;
  providerRef: ProviderRef;
  capabilities: unknown;
}

export interface ProviderCapabilitySnapshotRepository {
  insert(record: { id: string; providerRef: ProviderRef; capabilities: unknown }): Promise<void>;
  /** T10's precondition (P8.05/P8.08 G-3) reads the stored snapshot; it never re-resolves live. */
  findById(id: string): Promise<ProviderCapabilitySnapshotRecord | null>;
}

export interface DigitalTwinAuditWriter {
  write(entry: {
    tenantId: string;
    actorUserId: string | null;
    actorType: 'portal' | 'internal';
    action: string;
    subjectId: string;
    correlationId: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void>;
}

/**
 * FR-NT01 "Digital Twin active" (P16.06 AC-1). MVP has one portal user per
 * tenant (`prd.md` §12.2), so the recipient is that tenant's `membership`
 * row — domain-authority resolution, never an arbitrary/first user.
 */
export interface DigitalTwinNotifier {
  notifyActive(entry: { tenantId: string; twinId: string; correlationId: string | null }): Promise<void>;
}

export interface DigitalTwinRepositories {
  twins: DigitalTwinRepository;
  snapshots: ProviderCapabilitySnapshotRepository;
  audit: DigitalTwinAuditWriter;
  notifications: DigitalTwinNotifier;
}

export const DIGITAL_TWIN_UNIT_OF_WORK = Symbol('DIGITAL_TWIN_UNIT_OF_WORK');
export const AVATAR_PROVIDER = Symbol('AVATAR_PROVIDER');

export interface DigitalTwinUnitOfWork {
  run<T>(tenantId: string, fn: (repos: DigitalTwinRepositories) => Promise<T>): Promise<T>;
}
