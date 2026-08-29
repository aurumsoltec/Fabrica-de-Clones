import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RoleMatrix, checkRoleChange, type RoleRosterEntry } from '../src/index';

/** P23.04 AC-3 — self-demotion prevention and last-admin protection. */

const ROSTER: RoleRosterEntry[] = [
  { id: 'admin-1', internalRole: 'SUPER_ADMIN', status: 'active' },
  { id: 'admin-2', internalRole: 'SUPER_ADMIN', status: 'active' },
  { id: 'ops-1', internalRole: 'OPERATIONS_MANAGER', status: 'active' },
];

describe('EX-P23-14 — the last remaining administrator cannot be demoted', () => {
  it('refuses demoting the only active SUPER_ADMIN, naming the reason', () => {
    const soloRoster: RoleRosterEntry[] = [{ id: 'admin-1', internalRole: 'SUPER_ADMIN', status: 'active' }];
    const result = checkRoleChange(soloRoster, 'admin-1', 'someone-else', 'ADMIN');
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('last-admin');
    expect(result.explanation).toBeTruthy();
  });

  it('allows demoting a SUPER_ADMIN when another active one remains', () => {
    const result = checkRoleChange(ROSTER, 'admin-1', 'admin-2', 'ADMIN');
    expect(result.allowed).toBe(true);
  });

  it('a suspended SUPER_ADMIN does not count toward the "remaining" total', () => {
    const roster: RoleRosterEntry[] = [
      { id: 'admin-1', internalRole: 'SUPER_ADMIN', status: 'active' },
      { id: 'admin-2', internalRole: 'SUPER_ADMIN', status: 'suspended' },
    ];
    const result = checkRoleChange(roster, 'admin-1', 'someone-else', 'ADMIN');
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('last-admin');
  });
});

describe('self-demotion is prevented with an explanation', () => {
  it('refuses when the target is the acting operator, even with other admins remaining', () => {
    const result = checkRoleChange(ROSTER, 'admin-1', 'admin-1', 'ADMIN');
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('self-demotion');
    expect(result.explanation).toBeTruthy();
  });
});

describe('an ordinary role change (not self, not the last admin) is allowed', () => {
  it('allows changing a non-admin\'s role', () => {
    const result = checkRoleChange(ROSTER, 'ops-1', 'admin-1', 'CONTENT_STRATEGIST');
    expect(result.allowed).toBe(true);
  });
});

describe('AC-2 — the role matrix renders from ROLE_CAPABILITY_MATRIX', () => {
  it('renders a row per capability and a column per internal role', () => {
    render(<RoleMatrix />);
    expect(screen.getByText('Change internal roles')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'SUPER_ADMIN' })).toBeInTheDocument();
  });
});
