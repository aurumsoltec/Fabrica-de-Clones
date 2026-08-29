import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ConsentScope } from '@vyra/contracts';
import { DigitalIdentityService } from '../../digital-identity/application/digital-identity.service';
import { IdentityOwnerNotFoundError, NotIdentityOwnerError, type ConsentGuardReason } from '../domain/errors';
import { consentCoversScope, consentInactiveReason, isConsentActive } from '../domain/consent-logic';
import { GOVERNANCE_UNIT_OF_WORK, type ConsentRecord, type GovernanceUnitOfWork } from '../domain/ports';

export interface GovernanceActor {
  userId: string | null;
  type: 'portal' | 'internal';
}

/**
 * `governance` (module 21) — ADR-0024, `domain-model.md` §3 (P5.01, P5.02).
 *
 * Consent is versioned by **insertion**: `grant` always creates a new row,
 * never mutates an existing one (P5.01 AC-2). The active version at any
 * instant is derived, never a separately-maintained flag (AC-3, AC-5).
 */
@Injectable()
export class ConsentService {
  constructor(
    @Inject(GOVERNANCE_UNIT_OF_WORK) private readonly uow: GovernanceUnitOfWork,
    @Inject(DigitalIdentityService) private readonly digitalIdentity: DigitalIdentityService,
  ) {}

  /** `POST /studio/identity-owners` — OPERATIONS_MANAGER (P5.02 AC-1). */
  async createIdentityOwner(
    tenantId: string,
    actor: GovernanceActor,
    params: { fullName: string; contactRef: string | null },
    correlationId: string | null,
  ) {
    return this.uow.run(tenantId, async (repos) => {
      const owner = await repos.identityOwners.insert({
        id: randomUUID(),
        tenantId,
        fullName: params.fullName,
        contactRef: params.contactRef,
      });
      await repos.audit.write({
        tenantId,
        actorUserId: actor.userId,
        actorType: actor.type,
        action: 'identity_owner_created',
        subjectType: 'identity_owner',
        subjectId: owner.id,
        correlationId,
        metadata: {},
      });
      return owner;
    });
  }

  /** `POST /studio/consents` — OPERATIONS_MANAGER (P5.01 AC-1/AC-2, FR-ID02). */
  async grant(
    tenantId: string,
    actor: GovernanceActor,
    params: {
      identityOwnerId: string;
      scope: ConsentScope;
      prohibitedUses: string[];
      evidenceRef: string;
      validFrom: Date;
      validUntil: Date | null;
      grantedBy: string;
    },
    correlationId: string | null,
  ): Promise<ConsentRecord> {
    return this.uow.run(tenantId, async (repos) => {
      const owner = await repos.identityOwners.findById(tenantId, params.identityOwnerId);
      if (!owner) throw new IdentityOwnerNotFoundError();

      const current = await repos.consents.findCurrentVersion(tenantId, params.identityOwnerId);
      const nextVersion = (current?.consentVersion ?? 0) + 1;

      const consent = await repos.consents.insert({
        id: randomUUID(),
        tenantId,
        identityOwnerId: params.identityOwnerId,
        scope: params.scope,
        prohibitedUses: params.prohibitedUses,
        consentVersion: nextVersion,
        evidenceRef: params.evidenceRef,
        validFrom: params.validFrom,
        validUntil: params.validUntil,
        grantedBy: params.grantedBy,
      });

      const activeElements = await this.digitalIdentity.getActiveVersions(tenantId);
      await repos.audit.write({
        tenantId,
        actorUserId: actor.userId,
        actorType: actor.type,
        action: current ? 'consent_amended' : 'consent_granted',
        subjectType: 'consent',
        subjectId: consent.id,
        correlationId,
        metadata: {
          consentVersion: consent.consentVersion,
          identityOwnerId: params.identityOwnerId,
          activeIdentityElementVersions: activeElements.map((v) => ({
            element: v.element,
            versionNumber: v.versionNumber,
          })),
        },
      });

      return consent;
    });
  }

  async findById(tenantId: string, consentId: string): Promise<ConsentRecord | null> {
    return this.uow.run(tenantId, (repos) => repos.consents.findById(tenantId, consentId));
  }

  /** P5.01 AC-3 — the active version at `now`, derived. */
  async getStatus(tenantId: string, consentId: string, now: Date = new Date()) {
    const consent = await this.findById(tenantId, consentId);
    if (!consent) return null;
    return { consent, active: isConsentActive(consent, now), inactiveReason: consentInactiveReason(consent, now) };
  }

  /**
   * FF-30's consent half (I-GV1) — "an active, unexpired Consent covers the
   * requested scope." Active alone is not enough (P5.07 AC-4): `requestedUse`
   * must be within `scope.allowedUses` and never in `prohibitedUses`.
   * `null` means allowed; otherwise names the reason the guard blocks on.
   */
  async checkGuardReason(
    tenantId: string,
    identityOwnerId: string,
    requestedUse: string,
    now: Date = new Date(),
  ): Promise<ConsentGuardReason | null> {
    const current = await this.uow.run(tenantId, (repos) =>
      repos.consents.findCurrentVersion(tenantId, identityOwnerId),
    );
    if (!current) return 'not_found';
    const inactive = consentInactiveReason(current, now);
    if (inactive) return inactive;
    if (current.prohibitedUses.includes(requestedUse)) return 'prohibited_use';
    if (!consentCoversScope(current, requestedUse)) return 'scope_not_authorized';
    return null;
  }

  /** ADR-0037 (P22.09 AC-2) — every consent for the tenant, each with its computed `active` status (same `isConsentActive` P5.01 AC-3 already uses). */
  async listForTenant(tenantId: string, now: Date = new Date()) {
    const consents = await this.uow.run(tenantId, (repos) => repos.consents.listByTenant(tenantId));
    return consents.map((consent) => ({
      consent,
      active: isConsentActive(consent, now),
      inactiveReason: consentInactiveReason(consent, now),
    }));
  }

  /** P5.02 AC-3 — guards rights exercisable only by the identity owner. */
  async assertIsIdentityOwner(tenantId: string, userId: string): Promise<void> {
    const has = await this.uow.run(tenantId, (repos) => repos.identityOwners.hasIdentityOwnerGrant(tenantId, userId));
    if (!has) throw new NotIdentityOwnerError();
  }
}
