import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { IdentityElement } from '@vyra/contracts';
import {
  DIGITAL_IDENTITY_UNIT_OF_WORK,
  type DigitalIdentityUnitOfWork,
  type IdentityVersionRecord,
} from '../domain/ports';

/**
 * `digital-identity` (module 4) — FR-ID01, `domain-model.md` §2 (P5.03).
 *
 * I-DI1 ("exactly one version per element is active at any instant") is
 * enforced twice, deliberately: the `identity_version` EXCLUDE constraint
 * (migration 0007) is the real guarantee, and `setElementVersion` closing the
 * prior version before inserting is what makes the happy path never need to
 * retry against it.
 */
@Injectable()
export class DigitalIdentityService {
  constructor(@Inject(DIGITAL_IDENTITY_UNIT_OF_WORK) private readonly uow: DigitalIdentityUnitOfWork) {}

  /**
   * Supersede the active version of `element` with a new one (P5.03 AC-1,
   * AC-3): the prior row's `payload` is never touched, only its `active_to`
   * closes, and the new row starts where it left off.
   */
  async setElementVersion(
    tenantId: string,
    element: IdentityElement,
    payload: Record<string, unknown>,
    now: Date = new Date(),
  ): Promise<IdentityVersionRecord> {
    return this.uow.run(tenantId, async (repos) => {
      const identity = await repos.identities.findOrCreate(tenantId);
      await repos.versions.closeActive(tenantId, identity.id, element, now);
      const versionNumber = await repos.versions.nextVersionNumber(tenantId, identity.id, element);
      return repos.versions.insert({
        id: randomUUID(),
        tenantId,
        digitalIdentityId: identity.id,
        element,
        versionNumber,
        payload,
        activeFrom: now,
      });
    });
  }

  /** P5.03 AC-4 — the composite identity's currently active elements. */
  async getActiveVersions(tenantId: string): Promise<IdentityVersionRecord[]> {
    return this.uow.run(tenantId, async (repos) => {
      const identity = await repos.identities.find(tenantId);
      if (!identity) return [];
      return repos.versions.findAllActive(tenantId, identity.id);
    });
  }

  /**
   * `GET /studio/identity-versions?tenantId=` — ADR-0037 (P22.09 AC-4). The
   * full history (active and superseded) across all five elements, for the
   * twin/voice screens' identity version timeline. No tenant `digital_identity`
   * row yet (nothing ever versioned) is an empty timeline, not an error.
   */
  async getVersionHistory(tenantId: string): Promise<IdentityVersionRecord[]> {
    return this.uow.run(tenantId, async (repos) => {
      const identity = await repos.identities.find(tenantId);
      if (!identity) return [];
      return repos.versions.findAllForTenant(tenantId, identity.id);
    });
  }

  /** P5.03 AC-2, EX-P5-03a — provenance: which version was active at `at`. */
  async getVersionActiveAt(
    tenantId: string,
    element: IdentityElement,
    at: Date,
  ): Promise<IdentityVersionRecord | null> {
    return this.uow.run(tenantId, async (repos) => {
      const identity = await repos.identities.find(tenantId);
      if (!identity) return null;
      return repos.versions.findActiveAt(tenantId, identity.id, element, at);
    });
  }
}
