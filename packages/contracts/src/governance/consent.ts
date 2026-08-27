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

export const createIdentityOwnerRequestSchema = z.object({
  fullName: z.string().min(1),
  contactRef: z.string().min(1).optional(),
});
export type CreateIdentityOwnerRequest = z.infer<typeof createIdentityOwnerRequestSchema>;
