import type { InternalRole } from '@vyra/contracts';

/**
 * The canonical role model — re-exported from `@vyra/contracts`
 * (architecture.md §2.2: `packages/security` may depend on `contracts` only,
 * and `contracts` is the zero-I/O root, so the role list is declared there and
 * shared, never duplicated).
 *
 * This module adds the one piece of security *policy* that is not a wire
 * contract: which roles mandate MFA (`security-architecture.md` §1.1, I-ID2).
 */
export {
  ALL_ROLES,
  INTERNAL_ROLES,
  TENANT_ROLES,
  isInternalRole,
  isRole,
  isTenantRole,
  type InternalRole,
  type Role,
  type TenantRole,
} from '@vyra/contracts';

/**
 * `security-architecture.md` §1.1 (I-ID2): "Mandatory for `SUPER_ADMIN` and
 * `ADMIN`." Any user holding one of these roles cannot reach an active
 * (MFA-verified) session without completing TOTP enrolment.
 */
export const MFA_MANDATORY_ROLES: readonly InternalRole[] = ['SUPER_ADMIN', 'ADMIN'];

export const isMfaMandatory = (role: InternalRole): boolean =>
  (MFA_MANDATORY_ROLES as readonly string[]).includes(role);
