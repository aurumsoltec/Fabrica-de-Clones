import { describe, expect, it } from 'vitest';
import {
  ALL_ROLES,
  INTERNAL_ROLES,
  TENANT_ROLES,
  isInternalRole,
  isMfaMandatory,
  isRole,
  isTenantRole,
} from '../src/roles';

/** P3.06 AC-1 — all eight actors from `prd.md` §3.1 exist as roles. */

describe('the canonical role model', () => {
  it('names exactly the eight prd.md §3.1 actors relevant to route authorization', () => {
    expect(ALL_ROLES).toHaveLength(8);
    expect(ALL_ROLES).toEqual(
      expect.arrayContaining([
        'SUPER_ADMIN',
        'ADMIN',
        'OPERATIONS_MANAGER',
        'CONTENT_STRATEGIST',
        'QA_REVIEWER',
        'PUBLISHER',
        'portal_user',
        'identity_owner',
      ]),
    );
  });

  it('P3.06 AC-5 — portal_user and identity_owner are distinct roles', () => {
    expect(TENANT_ROLES).toContain('portal_user');
    expect(TENANT_ROLES).toContain('identity_owner');
    expect(TENANT_ROLES.length).toBe(2);
    expect(isTenantRole('portal_user')).toBe(true);
    expect(isTenantRole('identity_owner')).toBe(true);
    expect(isInternalRole('portal_user')).toBe(false);
  });

  it('classifies internal vs tenant roles correctly', () => {
    for (const role of INTERNAL_ROLES) {
      expect(isInternalRole(role)).toBe(true);
      expect(isTenantRole(role)).toBe(false);
      expect(isRole(role)).toBe(true);
    }
    for (const role of TENANT_ROLES) {
      expect(isTenantRole(role)).toBe(true);
      expect(isInternalRole(role)).toBe(false);
    }
  });

  it('rejects an invented role', () => {
    expect(isRole('SOMETHING_ELSE')).toBe(false);
    expect(isInternalRole('OWNER')).toBe(false); // the old P2 placeholder value
  });

  it('security-architecture.md §1.1 (I-ID2) — MFA is mandatory for SUPER_ADMIN and ADMIN only', () => {
    expect(isMfaMandatory('SUPER_ADMIN')).toBe(true);
    expect(isMfaMandatory('ADMIN')).toBe(true);
    expect(isMfaMandatory('OPERATIONS_MANAGER')).toBe(false);
    expect(isMfaMandatory('CONTENT_STRATEGIST')).toBe(false);
    expect(isMfaMandatory('QA_REVIEWER')).toBe(false);
    expect(isMfaMandatory('PUBLISHER')).toBe(false);
  });
});
