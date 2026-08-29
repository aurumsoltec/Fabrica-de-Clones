import type { IdentityElement } from '@vyra/contracts';

/**
 * Repository ports for `digital-identity` (module 4). Framework- and
 * driver-free (architecture.md §4.1 rule 3).
 */

export interface DigitalIdentityRecord {
  id: string;
  tenantId: string;
  status: 'active' | 'archived';
}

export interface IdentityVersionRecord {
  id: string;
  tenantId: string;
  digitalIdentityId: string;
  element: IdentityElement;
  versionNumber: number;
  payload: Record<string, unknown>;
  activeFrom: Date;
  activeTo: Date | null;
}

export interface DigitalIdentityRepository {
  find(tenantId: string): Promise<DigitalIdentityRecord | null>;
  /** The tenant's single `digital_identity` row, creating it if absent. */
  findOrCreate(tenantId: string): Promise<DigitalIdentityRecord>;
}

export interface IdentityVersionRepository {
  /** The currently active version for `element`, if any (P5.03 AC-4). */
  findActive(tenantId: string, digitalIdentityId: string, element: IdentityElement): Promise<IdentityVersionRecord | null>;
  /** The version active at `at` — provenance lookups (P5.03 AC-2, EX-P5-03a). */
  findActiveAt(
    tenantId: string,
    digitalIdentityId: string,
    element: IdentityElement,
    at: Date,
  ): Promise<IdentityVersionRecord | null>;
  findAllActive(tenantId: string, digitalIdentityId: string): Promise<IdentityVersionRecord[]>;
  /** ADR-0037 (P22.09 AC-4) — the full version history (active and superseded), for the identity version timeline. */
  findAllForTenant(tenantId: string, digitalIdentityId: string): Promise<IdentityVersionRecord[]>;
  /** Closes the currently active version's window at `closedAt`. No-op if none is active. */
  closeActive(tenantId: string, digitalIdentityId: string, element: IdentityElement, closedAt: Date): Promise<void>;
  /** Inserts a new version. Never mutates a prior one (P5.03 AC-3). */
  insert(record: {
    id: string;
    tenantId: string;
    digitalIdentityId: string;
    element: IdentityElement;
    versionNumber: number;
    payload: Record<string, unknown>;
    activeFrom: Date;
  }): Promise<IdentityVersionRecord>;
  nextVersionNumber(tenantId: string, digitalIdentityId: string, element: IdentityElement): Promise<number>;
}

export interface DigitalIdentityRepositories {
  identities: DigitalIdentityRepository;
  versions: IdentityVersionRepository;
}

export const DIGITAL_IDENTITY_UNIT_OF_WORK = Symbol('DIGITAL_IDENTITY_UNIT_OF_WORK');

export interface DigitalIdentityUnitOfWork {
  run<T>(tenantId: string, fn: (repos: DigitalIdentityRepositories) => Promise<T>): Promise<T>;
}
