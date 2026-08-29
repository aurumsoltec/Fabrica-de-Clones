import { z } from 'zod';

/**
 * Consent contracts — `domain-model.md` §3, ADR-0024 (P5.01).
 *
 * `Consent` is versioned by insertion (P5.01 AC-2): granting or amending
 * consent always produces a new row: `grantConsentRequestSchema` is the shape
 * for both the first grant and any later version. Revocation is a distinct,
 * narrower action (`revokeConsentRequestSchema`) that never touches scope.
 */

export const CONSENT_PROPAGATION_STATES = ['pending', 'succeeded', 'failed'] as const;
export const consentPropagationStateSchema = z.enum(CONSENT_PROPAGATION_STATES);
export type ConsentPropagationState = z.infer<typeof consentPropagationStateSchema>;

/** FR-ID02 authorized scope: which uses this consent covers. */
export const consentScopeSchema = z.object({
  allowedUses: z.array(z.string().min(1)).min(1),
});
export type ConsentScope = z.infer<typeof consentScopeSchema>;

/** FR-ID02 prohibited uses: explicitly excluded even within an allowed category. */
export const consentProhibitedUsesSchema = z.object({
  prohibitedUses: z.array(z.string().min(1)).default([]),
});
export type ConsentProhibitedUses = z.infer<typeof consentProhibitedUsesSchema>;

export const grantConsentRequestSchema = z.object({
  /** Studio (internal) route — `api-contracts.md` §4: explicit tenantId, internal role required. */
  tenantId: z.string().uuid(),
  identityOwnerId: z.string().uuid(),
  scope: consentScopeSchema,
  prohibitedUses: consentProhibitedUsesSchema.optional(),
  evidenceRef: z.string().min(1),
  /** Defaults to "now" when omitted. */
  validFrom: z.string().datetime({ offset: true }).optional(),
  validUntil: z.string().datetime({ offset: true }).optional(),
});
export type GrantConsentRequest = z.infer<typeof grantConsentRequestSchema>;

export const revokeConsentRequestSchema = z.object({
  reason: z.string().min(1),
  /**
   * Required only on the `SUPER_ADMIN` control path (`api-contracts.md` §5):
   * that route acts across tenants, so — like every other `/control/*`
   * route — the tenant is not implied by the caller's own session and must
   * be explicit (`api-contracts.md` §4). The portal-facing revoke route
   * ignores this field and always uses the caller's own session tenant
   * (`api-contracts.md` §1: "no endpoint accepts tenantId... for
   * client-facing routes").
   */
  tenantId: z.string().uuid().optional(),
});
export type RevokeConsentRequest = z.infer<typeof revokeConsentRequestSchema>;

/** `GET` response shape — P5.01 AC-3: the active version is derivable. */
export const consentStatusSchema = z.object({
  id: z.string().uuid(),
  identityOwnerId: z.string().uuid(),
  consentVersion: z.number().int().positive(),
  scope: consentScopeSchema,
  prohibitedUses: z.array(z.string()),
  validFrom: z.string().datetime({ offset: true }),
  validUntil: z.string().datetime({ offset: true }).nullable(),
  /** Derived: not revoked, and within the validity window (P5.01 AC-5). */
  active: z.boolean(),
  revokedAt: z.string().datetime({ offset: true }).nullable(),
  propagationState: consentPropagationStateSchema.nullable(),
});
export type ConsentStatus = z.infer<typeof consentStatusSchema>;

/** `GET /studio/consents?tenantId=` — ADR-0037 (P22.09 AC-2). */
export const studioListConsentsQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioListConsentsQuery = z.infer<typeof studioListConsentsQuerySchema>;

export const studioConsentsResponseSchema = z.object({
  data: z.array(consentStatusSchema),
});
export type StudioConsentsResponse = z.infer<typeof studioConsentsResponseSchema>;

export const createIdentityOwnerRequestSchema = z.object({
  tenantId: z.string().uuid(),
  fullName: z.string().min(1),
  contactRef: z.string().min(1).optional(),
});
export type CreateIdentityOwnerRequest = z.infer<typeof createIdentityOwnerRequestSchema>;
