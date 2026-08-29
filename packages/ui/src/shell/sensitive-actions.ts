import type { ManifestRole } from './route-manifest';
import type { StringKey } from '../i18n/strings';

/**
 * The Control sensitive-action registry — P23.01 (RISK-11, ASM-P23-02).
 *
 * `ASM-P23-02`: the set of actions requiring MFA re-assertion is
 * "configuration derived from the `P3.08` audit-write list, not a
 * hand-maintained UI list." The actual source of truth is `apps/api`'s own
 * `@Guard(authenticatedRoute(roles, { requireMfa: true }))` declarations —
 * already real, already enforced server-side (`SessionGuard`), and already
 * parsed by FF-17's static analyzer (`scripts/fitness/lib/route-manifest.mjs`,
 * extended here to surface `requireMfa`). `apps/web` cannot import
 * `@vyra/contracts`/`@vyra/security` (ADR-0003), so it cannot read
 * `apps/api` source directly — this table is the `@vyra/ui`-side mirror of
 * that same set, and `test/architecture/control-sensitive-actions.test.mjs`
 * is what keeps it honest: it re-derives the set from the real
 * `apps/api` guards via `buildManifest` and fails, naming the route, the
 * moment this table and the backend disagree in either direction. That is
 * what makes this "derived from configuration" rather than merely
 * "consistent with configuration by construction" — a route gains
 * `requireMfa: true` without a matching entry here and CI turns red before a
 * gap in the mitigation ships.
 *
 * Exactly three backend routes declare `requireMfa: true` today:
 * `POST /control/users/{id}/roles`, `POST /control/users/{id}/sessions/
 * revoke` and `POST /control/consents/{id}/revoke` — all `SUPER_ADMIN`
 * (session revoke is also `ADMIN`), all audited. `PATCH /control/tenants/
 * {id}/status` and `PATCH /control/billing-cycles/{id}/revenue` are audited
 * but do not carry `requireMfa: true` server-side; `POST /control/usage/
 * adjustments` is neither. P23.01 gates exactly the declared set — widening
 * it beyond what the backend actually enforces would be UI theatre, not a
 * real control, and narrowing it is what the cross-check test forbids.
 */

export type SensitiveActionId = 'role_change' | 'session_revoke' | 'consent_revoke';

export interface SensitiveAction {
  readonly id: SensitiveActionId;
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** As `buildManifest()` resolves it — `/api/v1/control/...`. */
  readonly path: string;
  /** The `audit_record.action` value the backend writes for this route. */
  readonly auditAction: string;
  readonly roles: readonly ManifestRole[];
  /** i18n keys (`packages/ui/src/i18n/strings.ts`) — never an inline literal (C-13's reasoning applies here too). */
  readonly noticeKey: StringKey;
  readonly labelKey: StringKey;
}

export const SENSITIVE_ACTIONS: readonly SensitiveAction[] = [
  {
    id: 'role_change',
    method: 'POST',
    path: '/api/v1/control/users/:id/roles',
    auditAction: 'role_changed',
    roles: ['SUPER_ADMIN'],
    noticeKey: 'sensitiveAction.roleChange.notice',
    labelKey: 'sensitiveAction.roleChange.label',
  },
  {
    id: 'session_revoke',
    method: 'POST',
    path: '/api/v1/control/users/:id/sessions/revoke',
    auditAction: 'session_revoked',
    roles: ['SUPER_ADMIN', 'ADMIN'],
    noticeKey: 'sensitiveAction.sessionRevoke.notice',
    labelKey: 'sensitiveAction.sessionRevoke.label',
  },
  {
    id: 'consent_revoke',
    method: 'POST',
    path: '/api/v1/control/consents/:id/revoke',
    auditAction: 'consent_revoked',
    roles: ['SUPER_ADMIN'],
    noticeKey: 'sensitiveAction.consentRevoke.notice',
    labelKey: 'sensitiveAction.consentRevoke.label',
  },
];

export function sensitiveAction(id: SensitiveActionId): SensitiveAction {
  const found = SENSITIVE_ACTIONS.find((a) => a.id === id);
  if (!found) throw new Error(`sensitive-actions.ts: unknown SensitiveActionId "${id}"`);
  return found;
}

/**
 * P23.01 AC-3 — the re-assertion window is "configuration, never a
 * constant": one named export, imported everywhere the window is read or
 * tested, rather than a number repeated at each call site.
 */
export const MFA_REASSERTION_WINDOW_SECONDS = 300;

/**
 * The twelve external launch gates — `risks.md` §3 (ASM-P23-03,
 * `implementation-sequencing.md` §Rules 4). This is documentation-derived
 * configuration, not a live API resource: no `GATE-*` row is a database
 * table with an HTTP surface (`api-contracts.md` §5 contracts no such
 * route — NG1), so the register is this fixed table, cross-checked against
 * `risks.md` §3 by `test/architecture/control-gate-register.test.mjs` so the
 * two cannot silently drift. All twelve are `open` at MVP **by design** —
 * that is the expected state this table encodes, not a defect list.
 */
export interface GateRegisterEntry {
  readonly gate: string;
  readonly blocks: string;
  readonly owner: string;
  readonly state: 'open' | 'closed';
}

export const GATE_REGISTER: readonly GateRegisterEntry[] = [
  { gate: 'GATE-HG01', blocks: 'HeyGen Enterprise contract + credentials', owner: 'Commercial', state: 'open' },
  { gate: 'GATE-HG02', blocks: 'API Digital Twin provisioning confirmation', owner: 'Commercial + integration', state: 'open' },
  { gate: 'GATE-HG03', blocks: 'API vs Studio credit semantics', owner: 'Integration', state: 'open' },
  { gate: 'GATE-HG04', blocks: 'HeyGen webhook availability/signature scheme', owner: 'Integration', state: 'open' },
  { gate: 'GATE-EL01', blocks: 'ElevenLabs workspace/PVC requirements', owner: 'Commercial + integration', state: 'open' },
  { gate: 'GATE-TT01', blocks: 'TikTok app audit (public visibility)', owner: 'Commercial', state: 'open' },
  { gate: 'GATE-TT02', blocks: 'TikTok AIGC disclosure mechanism', owner: 'Integration', state: 'open' },
  { gate: 'GATE-MT01', blocks: 'Meta App Review', owner: 'Commercial', state: 'open' },
  { gate: 'GATE-MT02', blocks: 'Meta scope names confirmation', owner: 'Integration', state: 'open' },
  { gate: 'GATE-COST01', blocks: 'Per-provider cost field availability', owner: 'Integration', state: 'open' },
  { gate: 'GATE-UX01', blocks: 'Storybook adapter absence accepted', owner: 'Engineering', state: 'open' },
  { gate: 'GATE-NOTIF01', blocks: 'Email delivery vendor selection (blocks email only)', owner: 'Product', state: 'open' },
];

/**
 * P23.04 AC-2 — "which roles hold which capabilities, sourced from the
 * `P3.06` role model rather than a duplicated UI table." The role list
 * itself is `INTERNAL_ROLES` (`packages/contracts/src/auth/roles.ts`),
 * mirrored as `CONTROL_ROLES`-style literals for the same ADR-0003 reason;
 * the capability grants below are transcribed from the real `@Guard(
 * authenticatedRoute([...]))` role lists across every `/control/*`,
 * `/studio/*` route (`api-contracts.md` §4-§5) — `test/architecture/
 * control-role-matrix.test.mjs` re-derives each capability's role list from
 * `buildManifest()` and fails, naming the capability, on drift.
 */
export const INTERNAL_ROLES_FOR_MATRIX = [
  'SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER',
] as const;

export interface RoleCapabilityEntry {
  readonly capability: string;
  /** One representative guarded route this capability's role list is cross-checked against. */
  readonly route: string;
  readonly roles: readonly (typeof INTERNAL_ROLES_FOR_MATRIX)[number][];
}

/**
 * Every role list below is the route's real, literal `@Guard` allow-list —
 * `session.service.ts` resolves a session to **exactly one** role
 * (`roles: [user.internalRole]`, no hierarchy expansion), so `SUPER_ADMIN`
 * satisfies only the routes that name it explicitly. A `SUPER_ADMIN` cannot,
 * for instance, list tenants (`GET /control/tenants` is `['ADMIN']` only) —
 * surprising, but the real, tested backend behaviour (P15), not a gap this
 * table papers over. `control-role-matrix.test.mjs` is what keeps this table
 * from silently drifting from it.
 */
export const ROLE_CAPABILITY_MATRIX: readonly RoleCapabilityEntry[] = [
  { capability: 'Manage tenants', route: 'GET /api/v1/control/tenants', roles: ['ADMIN'] },
  { capability: 'Create tenants', route: 'POST /api/v1/control/tenants', roles: ['SUPER_ADMIN'] },
  { capability: 'Manage plans & subscriptions', route: 'POST /api/v1/control/subscriptions', roles: ['ADMIN'] },
  { capability: 'Record usage adjustments', route: 'POST /api/v1/control/usage/adjustments', roles: ['ADMIN'] },
  { capability: 'Set contracted revenue', route: 'PATCH /api/v1/control/billing-cycles/:id/revenue', roles: ['ADMIN'] },
  { capability: 'View provider health & costs', route: 'GET /api/v1/control/provider-health', roles: ['ADMIN'] },
  { capability: 'View internal users', route: 'GET /api/v1/control/users', roles: ['SUPER_ADMIN'] },
  { capability: 'Change internal roles', route: 'POST /api/v1/control/users/:id/roles', roles: ['SUPER_ADMIN'] },
  { capability: 'Revoke sessions', route: 'POST /api/v1/control/users/:id/sessions/revoke', roles: ['ADMIN', 'SUPER_ADMIN'] },
  { capability: 'View audit trail', route: 'GET /api/v1/control/audit', roles: ['SUPER_ADMIN'] },
  { capability: 'Revoke consent', route: 'POST /api/v1/control/consents/:id/revoke', roles: ['SUPER_ADMIN'] },
];
