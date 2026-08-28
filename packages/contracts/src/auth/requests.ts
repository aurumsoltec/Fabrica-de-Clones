import { z } from 'zod';
import { internalRoleSchema } from './roles';

/**
 * Auth request/response shapes — `security-architecture.md` §7: "Every
 * request body, query and header is parsed by a Zod schema from
 * `packages/contracts`. Unparsed input never reaches a handler." Strict
 * schemas reject unknown properties.
 *
 * These are shape validation only — a plausible email, a plausible password
 * length. The actual password *policy* (P3.01 AC-4) is enforced separately by
 * `packages/security`'s `checkPasswordPolicy` against configured thresholds,
 * because policy thresholds are configuration and a Zod schema is fixed at
 * build time.
 */

export const loginRequestSchema = z
  .object({
    email: z.string().email().max(320),
    password: z.string().min(1).max(256),
  })
  .strict();
export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** A TOTP code — 6 to 8 digits (P3.03, RFC 6238 `digits` is configuration). */
export const totpCodeSchema = z.string().regex(/^\d{6,8}$/, 'must be 6 to 8 digits');

export const mfaConfirmRequestSchema = z.object({ code: totpCodeSchema }).strict();
export type MfaConfirmRequest = z.infer<typeof mfaConfirmRequestSchema>;

export const mfaChallengeRequestSchema = z.object({ code: totpCodeSchema }).strict();
export type MfaChallengeRequest = z.infer<typeof mfaChallengeRequestSchema>;

/** `POST /control/users/{id}/roles` — `api-contracts.md` §5. */
export const roleChangeRequestSchema = z.object({ internalRole: internalRoleSchema }).strict();
export type RoleChangeRequest = z.infer<typeof roleChangeRequestSchema>;

/** The discriminated login outcome — never a distinct error code (no existence disclosure). */
export const loginResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('authenticated') }).strict(),
  z.object({ status: z.literal('mfa_challenge_required') }).strict(),
  z.object({ status: z.literal('mfa_enrollment_required') }).strict(),
]);
export type LoginResponse = z.infer<typeof loginResponseSchema>;

export const sessionInfoSchema = z
  .object({
    userId: z.string().uuid(),
    tenantId: z.string().uuid().nullable(),
    email: z.string().email(),
    role: z.string(),
    mfaVerified: z.boolean(),
    issuedAt: z.string(),
    expiresAt: z.string(),
  })
  .strict();
export type SessionInfo = z.infer<typeof sessionInfoSchema>;
