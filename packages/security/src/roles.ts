/**
 * The canonical role model — `prd.md` §3.1, `security-architecture.md` §2.
 *
 * Eight actors are named by `prd.md` §3.1 and repeated verbatim by story
 * P3.06's context: tenant portal user, identity owner, and six internal roles.
 * "Platform operator" (the ninth row of the §3.1 table) consumes observability
 * dashboards and scale gates — it names no guarded API route in this epic, so
 * it is not part of the route-authorization role set. No role is invented here
 * beyond what `prd.md` §3.1 and `security-architecture.md` §2 name.
 *
 * Two different *kinds* of role exist, and P3.06 AC-5 requires they stay
 * distinguishable even when the same human holds both:
 *
 *  - `InternalRole` — held directly by a `user` row (`user.internal_role`),
 *    platform-wide, never tenant-scoped. An internal actor reaches a tenant's
 *    data only through an internal route that names the tenant explicitly
 *    (`api-contracts.md` §4), never through ambient membership.
 *  - `TenantRole` — held per-tenant via `membership.role`. `portal_user` is the
 *    client-portal actor; `identity_owner` is the consent-and-revocation actor
 *    from `prd.md` §3.1, modelled as a **distinct** grant so the same person can
 *    hold one, the other, or both without the two capability sets merging.
 */

export const INTERNAL_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'OPERATIONS_MANAGER',
  'CONTENT_STRATEGIST',
  'QA_REVIEWER',
  'PUBLISHER',
] as const;
export type InternalRole = (typeof INTERNAL_ROLES)[number];

export const TENANT_ROLES = ['portal_user', 'identity_owner'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export type Role = InternalRole | TenantRole;

export const ALL_ROLES: readonly Role[] = [...INTERNAL_ROLES, ...TENANT_ROLES];

export const isInternalRole = (value: unknown): value is InternalRole =>
  typeof value === 'string' && (INTERNAL_ROLES as readonly string[]).includes(value);

export const isTenantRole = (value: unknown): value is TenantRole =>
  typeof value === 'string' && (TENANT_ROLES as readonly string[]).includes(value);

export const isRole = (value: unknown): value is Role => isInternalRole(value) || isTenantRole(value);

/**
 * `security-architecture.md` §1.1 (I-ID2): "Mandatory for `SUPER_ADMIN` and
 * `ADMIN`." Any user holding one of these roles cannot reach an active
 * (MFA-verified) session without completing TOTP enrolment.
 */
export const MFA_MANDATORY_ROLES: readonly InternalRole[] = ['SUPER_ADMIN', 'ADMIN'];

export const isMfaMandatory = (role: InternalRole): boolean =>
  (MFA_MANDATORY_ROLES as readonly string[]).includes(role);
