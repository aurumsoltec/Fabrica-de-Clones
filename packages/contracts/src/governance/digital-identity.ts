import { z } from 'zod';

/**
 * Digital identity composition — `domain-model.md` §2, FR-ID01 (P5.03).
 *
 * Five independently versioned elements. `setIdentityVersionRequestSchema`
 * both creates the `digital_identity` (implicitly, on first use per tenant)
 * and supersedes the previous active version of the named element — it never
 * edits a version's payload in place (P5.03 AC-3).
 */
export const IDENTITY_ELEMENTS = ['visual', 'voice', 'knowledge', 'brand', 'behavioral'] as const;
export const identityElementSchema = z.enum(IDENTITY_ELEMENTS);
export type IdentityElement = z.infer<typeof identityElementSchema>;

export const setIdentityVersionRequestSchema = z.object({
  element: identityElementSchema,
  /** Element-specific shape; opaque to the module that stores it. */
  payload: z.record(z.unknown()),
});
export type SetIdentityVersionRequest = z.infer<typeof setIdentityVersionRequestSchema>;

export const identityVersionSchema = z.object({
  id: z.string().uuid(),
  element: identityElementSchema,
  versionNumber: z.number().int().positive(),
  payload: z.record(z.unknown()),
  activeFrom: z.string().datetime({ offset: true }),
  /** `null` = still active (P5.03 AC-4). */
  activeTo: z.string().datetime({ offset: true }).nullable(),
});
export type IdentityVersionView = z.infer<typeof identityVersionSchema>;
