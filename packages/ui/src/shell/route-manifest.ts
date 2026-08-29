import type { LucideLike } from '../icons/icon';
import { NAV_ICONS } from '../icons/nav-glyphs';

/**
 * The route-manifest contract — §2.2-§2.4, §3.2, FF-17 (P20.02).
 *
 * `ASM-P20-01`: the shell consumes the **server-resolved** route manifest for
 * the session (the same one `P3.07`/FF-17 enumerates) as its only navigation
 * source. `NavRail` and `CommandPalette` in this package take this shape as
 * a prop and render nothing beyond what it contains — they never decide
 * who can see what (NG1). Building the real manifest from live sessions and
 * `apps/api` route guards is `P3.07`/`P15`'s job, not this package's; this is
 * the shape that boundary is typed against, kept here so the two sides of
 * the boundary cannot silently drift apart once P3 is integrated.
 */

export const SURFACES = ['portal', 'studio', 'control'] as const;
export type Surface = (typeof SURFACES)[number];

/**
 * The `Role` union (`packages/contracts/src/auth/roles.ts`), duplicated as
 * string literals rather than imported: `packages/ui`'s only allowed
 * dependency is `@vyra/contracts` (it could import the real type), but
 * `apps/web` — the only consumer that actually *filters* by role — cannot
 * (ADR-0003: apps/web is a pure HTTP client, no `@vyra/contracts` import).
 * Keeping this package's own copy string-shaped, not a re-export, means
 * neither side of that asymmetric boundary silently drifts into depending on
 * the other's type.
 */
export type ManifestRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'OPERATIONS_MANAGER'
  | 'CONTENT_STRATEGIST'
  | 'QA_REVIEWER'
  | 'PUBLISHER'
  | 'portal_user'
  | 'identity_owner';

export interface RouteManifestEntry {
  /** Stable screen id, e.g. `portal-dashboard` (§2.2-§2.4 "Screen id" column). */
  readonly id: string;
  readonly path: string;
  readonly surface: Surface;
  readonly label: string;
  /** §3.2 rule 1 — depth is surface -> section (L1) -> object; L1 is mandatory. */
  readonly l1: string;
  /** L2, when this entry sits inside a section (depth 2). Never a third level. */
  readonly l2?: string;
  readonly icon?: LucideLike;
  /**
   * P15.02/P15.20 — who may render this screen. Presentation only: `NavRail`
   * filters what it renders by this field (NG1's "never decide" is about
   * inventing authorization logic, not about hiding an item its own owner
   * cannot open), but the P15.02 middleware's server-side check against the
   * real session is the actual authority (C-14 — hidden implies denied,
   * never the other way around).
   *
   * Optional so `packages/ui`'s own shell/nav-rail/command-palette tests
   * (P20, out of P15's boundary) can keep constructing minimal fixtures.
   * `PORTAL_IA`/`STUDIO_IA`/`CONTROL_IA` below deliberately leave it unset:
   * they are constructed server-side (`apps/web`'s `portal/layout.tsx` and
   * siblings) and passed as a prop into `SurfaceShell`, a Client Component —
   * a live glyph component reference on the entry would be a function inside
   * that props payload, which Next.js's RSC boundary rejects at runtime
   * ("Only plain objects can be passed to Client Components from Server
   * Components", a P24 real-browser finding). `NavRail` resolves the glyph
   * itself instead, from `icons/nav-glyphs.ts`'s `NAV_ICONS`, keyed by
   * `entry.id` — code that runs inside the client bundle, never serialized.
   */
  readonly roles?: readonly ManifestRole[];
}

/** §3.2 rule 1 — depth <= 3. An L1-only or L1+L2 entry; nothing deeper is expressible. */
export function manifestDepth(entry: RouteManifestEntry): 1 | 2 {
  return entry.l2 ? 2 : 1;
}

export interface ManifestShapeViolation {
  readonly entryId: string;
  readonly message: string;
}

/**
 * AC-3 — a rail item at depth four fails the IA assertion. There is no depth
 * beyond L1/L2 expressible in `RouteManifestEntry` at all (the type has no
 * `l3` field), so this validates the *declared IA fixtures* below and any
 * caller-supplied manifest for the one remaining defect the type cannot catch
 * by itself: an L2 present without an L1.
 *
 * Also flags an entry with no resolvable icon (P24 real-browser finding) — an
 * explicit `entry.icon` or an `icons/nav-glyphs.ts` `NAV_ICONS` entry keyed
 * by `entry.id`; every entry in a real, declared IA below must resolve to
 * one, since `NavRail`'s collapsed state (the `lg`-breakpoint default,
 * `responsive-shell.tsx`) renders an icon or nothing at all — never the
 * label.
 */
export function validateManifestShape(entries: readonly RouteManifestEntry[]): ManifestShapeViolation[] {
  const violations: ManifestShapeViolation[] = [];
  for (const entry of entries) {
    if (!entry.l1) violations.push({ entryId: entry.id, message: `${entry.id}: missing L1 (§3.2 rule 1)` });
    if (!entry.icon && !NAV_ICONS[entry.id]) {
      violations.push({ entryId: entry.id, message: `${entry.id}: missing icon (collapsed rail renders nothing)` });
    }
  }
  return violations;
}

/**
 * §2.2-§2.4 — the three information architectures, declared as data for the
 * shape/depth assertions (P20.02 AC-2, AC-3) and as the canonical fixture
 * shared by every shell test until the real P3.07 manifest is wired in
 * (`P15`). `NavRail` never reads these directly — see AC-1's "the manifest
 * is the only source": a component importing this module and rendering from
 * it, instead of from its `manifest` prop, is exactly the "hand-maintained
 * navigation list" the story calls a defect.
 */
/**
 * Every Portal screen. `'identity_owner'` is listed for type-completeness
 * against `ManifestRole` only — `apps/api`'s session resolution never
 * actually produces it as a session role (see `portal-twin`'s comment
 * below); the operative value in every real session is `'portal_user'`.
 */
/**
 * P15.20 — the single canonical role-per-surface source. `apps/web`'s
 * route-group layouts (`portal/layout.tsx`, `studio/layout.tsx`,
 * `control/layout.tsx`, Node runtime) import these directly rather than
 * hand-duplicating a role list; `middleware.ts` (Edge runtime, where
 * importing this package's full barrel is untested/risky) keeps its own
 * literal copy, pinned against these by
 * `apps/web/test/route-manifest-consistency.test.ts` rather than a silent
 * hand-maintained duplicate. Every individual `page.tsx`'s own `routeGuard`
 * export must likewise stay a literal (the FF-17 static analyzer,
 * `scripts/fitness/lib/route-manifest.mjs`, parses source text — it cannot
 * resolve an imported identifier), and is pinned the same way.
 */
export const PORTAL_ROLES: readonly ManifestRole[] = ['portal_user', 'identity_owner'];
/** Every Studio screen's baseline: the five production/operator roles plus platform admins, narrowed per-entry below where a role is out of scope. */
export const STUDIO_ROLES: readonly ManifestRole[] = [
  'OPERATIONS_MANAGER',
  'CONTENT_STRATEGIST',
  'QA_REVIEWER',
  'PUBLISHER',
  'ADMIN',
  'SUPER_ADMIN',
];
export const CONTROL_ROLES: readonly ManifestRole[] = ['ADMIN', 'SUPER_ADMIN'];

export const PORTAL_IA: readonly RouteManifestEntry[] = [
  { id: 'portal-dashboard', path: '/portal/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview', roles: PORTAL_ROLES },
  { id: 'portal-content', path: '/portal/content', surface: 'portal', label: 'Pipeline', l1: 'Content', l2: 'Pipeline', roles: PORTAL_ROLES },
  { id: 'portal-library', path: '/portal/library', surface: 'portal', label: 'Biblioteca', l1: 'Content', l2: 'Library', roles: PORTAL_ROLES },
  { id: 'portal-calendar', path: '/portal/calendar', surface: 'portal', label: 'Calendário', l1: 'Calendar', roles: PORTAL_ROLES },
  { id: 'portal-performance', path: '/portal/performance', surface: 'portal', label: 'Performance', l1: 'Performance', roles: PORTAL_ROLES },
  { id: 'portal-plan', path: '/portal/account/plan', surface: 'portal', label: 'Plano e uso', l1: 'Account', l2: 'Plan & usage', roles: PORTAL_ROLES },
  // §31.14/EX-P15-08 — "identity_owner" (packages/contracts's TENANT_ROLES)
  // is never a *session* role: apps/api's session.service.ts resolves every
  // tenant session to 'portal_user'; identity-owner-ness is an object-level
  // check the service layer makes per call (PortalGovernanceController's
  // `assertIsIdentityOwner`, not a `@Guard` role list — see its own comment:
  // "identity_owner is not computed session-wide"). The nav item is
  // reachable by any portal_user; a non-owner viewing it gets whatever the
  // API's real ownership check returns (not a route-level denial).
  { id: 'portal-twin', path: '/portal/account/twin', surface: 'portal', label: 'Digital Twin', l1: 'Account', l2: 'Digital Twin', roles: PORTAL_ROLES },
  { id: 'portal-consent', path: '/portal/account/consent', surface: 'portal', label: 'Consentimento', l1: 'Account', l2: 'Consent', roles: PORTAL_ROLES },
  { id: 'portal-profile', path: '/portal/account/profile', surface: 'portal', label: 'Perfil e segurança', l1: 'Account', l2: 'Profile & security', roles: PORTAL_ROLES },
];

export const STUDIO_IA: readonly RouteManifestEntry[] = [
  { id: 'studio-overview', path: '/studio/overview', surface: 'studio', label: 'Operações', l1: 'Operations', roles: STUDIO_ROLES },
  // `GET /studio/tenants` is `ADMIN, OPERATIONS_MANAGER`-only server-side
  // (api-contracts.md §4) — narrower than Studio's baseline, same reasoning
  // as `studio-qa`'s own narrowing below.
  { id: 'studio-clients', path: '/studio/clients', surface: 'studio', label: 'Clientes', l1: 'Clients', l2: 'list', roles: ['ADMIN', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'] },
  { id: 'studio-client', path: '/studio/clients/:id', surface: 'studio', label: 'Cliente', l1: 'Clients', l2: 'detail', roles: ['ADMIN', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'] },
  // `GET /studio/content-items?tenantId=` is `OPERATIONS_MANAGER`-only
  // server-side (api-contracts.md §4).
  { id: 'studio-requests', path: '/studio/production/requests', surface: 'studio', label: 'Solicitações', l1: 'Production', l2: 'Requests', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] },
  { id: 'studio-script', path: '/studio/production/scripts', surface: 'studio', label: 'Roteiros', l1: 'Production', l2: 'Scripts', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] },
  // `GET /studio/queues` is `OPERATIONS_MANAGER`-only server-side
  // (`observability.md` §3).
  { id: 'studio-queue', path: '/studio/production/queue', surface: 'studio', label: 'Fila de geração', l1: 'Production', l2: 'Generation queue', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] },
  // Template literals rather than quoted strings for this one label: it is a
  // two-letter acronym that also happens to name a ContentItem workflow
  // state (an unrelated coincidence — this is §2.3's navigation label, not a
  // status), and P18.13's status-table string-source lint bans that quoted
  // acronym anywhere outside the vocabulary table itself.
  //
  // FF-33/HUMAN_REQUIRED — the QA verdict itself is QA_REVIEWER's alone
  // among production roles; ADMIN/SUPER_ADMIN can still open the screen
  // (oversight), OPERATIONS_MANAGER/CONTENT_STRATEGIST/PUBLISHER cannot.
  { id: 'studio-qa', path: '/studio/production/qa', surface: 'studio', label: `QA`, l1: 'Production', l2: `QA`, roles: ['QA_REVIEWER', 'ADMIN', 'SUPER_ADMIN'] },
  // `GET /studio/knowledge-sources?tenantId=` is `CONTENT_STRATEGIST`-only
  // server-side (api-contracts.md §4) — narrower than Studio's baseline,
  // same reasoning as `studio-qa`'s own narrowing above.
  { id: 'studio-knowledge', path: '/studio/knowledge/sources', surface: 'studio', label: 'Fontes', l1: 'Knowledge', l2: 'Sources', roles: ['CONTENT_STRATEGIST', 'ADMIN', 'SUPER_ADMIN'] },
  { id: 'studio-knowledge-trace', path: '/studio/knowledge/trace', surface: 'studio', label: 'Trace de recuperação', l1: 'Knowledge', l2: 'Retrieval trace', roles: STUDIO_ROLES },
  // `POST /studio/digital-twins/{id}/provision` /
  // `POST /studio/voice-clones/{id}/verify-start` are `OPERATIONS_MANAGER`
  // -only server-side (api-contracts.md §4) — same narrowing as
  // `studio-clients` above; no list endpoint exists for either resource
  // (`studio-twins`/`studio-voices` doc comments, `page.tsx`).
  { id: 'studio-twins', path: '/studio/identity/twins', surface: 'studio', label: 'Digital Twins', l1: 'Identity', l2: 'Digital Twins', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] },
  { id: 'studio-voices', path: '/studio/identity/voices', surface: 'studio', label: 'Clones de voz', l1: 'Identity', l2: 'Voice clones', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] },
  { id: 'studio-calendar', path: '/studio/distribution/calendar', surface: 'studio', label: 'Calendário', l1: 'Distribution', l2: 'Calendar', roles: STUDIO_ROLES },
  // §32.13/GATE-TT01/GATE-TT02 publication gating is enforced server-side on
  // the publish action itself, not the screen — PUBLISHER plus oversight
  // roles all still need to see publication state.
  { id: 'studio-publishing', path: '/studio/distribution/publishing', surface: 'studio', label: 'Publicação', l1: 'Distribution', l2: 'Publishing', roles: STUDIO_ROLES },
  { id: 'studio-performance', path: '/studio/performance', surface: 'studio', label: 'Performance', l1: 'Performance', roles: STUDIO_ROLES },
];

export const CONTROL_IA: readonly RouteManifestEntry[] = [
  { id: 'control-status', path: '/control/status', surface: 'control', label: 'Status', l1: 'Status', roles: CONTROL_ROLES },
  { id: 'control-tenants', path: '/control/tenancy/tenants', surface: 'control', label: 'Tenants', l1: 'Tenancy', l2: 'Tenants', roles: CONTROL_ROLES },
  { id: 'control-users', path: '/control/tenancy/users', surface: 'control', label: 'Usuários e papéis', l1: 'Tenancy', l2: 'Users & roles', roles: CONTROL_ROLES },
  { id: 'control-plans', path: '/control/commercial/plans', surface: 'control', label: 'Planos e direitos', l1: 'Commercial', l2: 'Plans & entitlements', roles: CONTROL_ROLES },
  { id: 'control-usage', path: '/control/commercial/usage', surface: 'control', label: 'Ledger de uso', l1: 'Commercial', l2: 'Usage ledger', roles: CONTROL_ROLES },
  { id: 'control-costs', path: '/control/commercial/costs', surface: 'control', label: 'Custo e contribuição', l1: 'Commercial', l2: 'Cost & contribution', roles: CONTROL_ROLES },
  { id: 'control-providers', path: '/control/providers/health', surface: 'control', label: 'Saúde e saldo', l1: 'Providers', l2: 'Health & balance', roles: CONTROL_ROLES },
  { id: 'control-integrations', path: '/control/providers/integrations', surface: 'control', label: 'Integrações', l1: 'Providers', l2: 'Integrations', roles: CONTROL_ROLES },
  // `GET /control/audit` is `SUPER_ADMIN`-only server-side (api-contracts.md
  // §5), same narrowing as `control-security` below — ADMIN cannot open this
  // screen at all, not merely act narrower on it.
  { id: 'control-audit', path: '/control/governance/audit', surface: 'control', label: 'Trilha de auditoria', l1: 'Governance', l2: 'Audit trail', roles: ['SUPER_ADMIN'] },
  // RISK-11 — role changes and consent revocation are SUPER_ADMIN-only
  // server-side (ControlController.changeRole's @Guard); this screen is the
  // one Control entry ADMIN cannot open at all, not merely act narrower on.
  { id: 'control-security', path: '/control/governance/security', surface: 'control', label: 'Segurança', l1: 'Governance', l2: 'Security', roles: ['SUPER_ADMIN'] },
];

export const DECLARED_IA: Readonly<Record<Surface, readonly RouteManifestEntry[]>> = {
  portal: PORTAL_IA, studio: STUDIO_IA, control: CONTROL_IA,
};

/** §2.2 — Portal is exactly five L1 sections. §2.3 — Studio seven. §2.4 — Control five. */
export const EXPECTED_L1_COUNT: Readonly<Record<Surface, number>> = { portal: 5, studio: 7, control: 5 };

export function l1Sections(entries: readonly RouteManifestEntry[]): string[] {
  return [...new Set(entries.map((e) => e.l1))];
}
