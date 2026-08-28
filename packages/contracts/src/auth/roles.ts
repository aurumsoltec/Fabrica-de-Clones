import { z } from 'zod';

/**
 * The canonical role model — `prd.md` §3.1, `security-architecture.md` §2,
 * P3.06 AC-1.
 *
 * Lives in `packages/contracts` (the zero-I/O root, architecture.md §2.2) so
 * every workspace — `apps/api`'s guards, `packages/security`'s policy helpers,
 * and any future `apps/web` screen — shares one declaration instead of
 * drifting copies. `packages/security` re-exports these verbatim.
 *
 * Two kinds of role, kept structurally distinct per P3.06 AC-5:
 *  - `InternalRole` — platform-wide, held directly by a `user` row.
 *  - `TenantRole` — held per-tenant via `membership` (`portal_user`) or the
 *    dedicated `identity_owner_grant` table (`identity_owner`), never merged
 *    into one slot even when the same human holds both.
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
export const internalRoleSchema = z.enum(INTERNAL_ROLES);

export const TENANT_ROLES = ['portal_user', 'identity_owner'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];
export const tenantRoleSchema = z.enum(TENANT_ROLES);

export type Role = InternalRole | TenantRole;
export const ALL_ROLES: readonly Role[] = [...INTERNAL_ROLES, ...TENANT_ROLES];
export const roleSchema = z.enum([...INTERNAL_ROLES, ...TENANT_ROLES] as [Role, ...Role[]]);

export const isInternalRole = (value: unknown): value is InternalRole =>
  typeof value === 'string' && (INTERNAL_ROLES as readonly string[]).includes(value);

export const isTenantRole = (value: unknown): value is TenantRole =>
  typeof value === 'string' && (TENANT_ROLES as readonly string[]).includes(value);

export const isRole = (value: unknown): value is Role => isInternalRole(value) || isTenantRole(value);
