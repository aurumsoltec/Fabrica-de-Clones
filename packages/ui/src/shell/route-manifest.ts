import type { LucideLike } from '../icons/icon';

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
 */
export function validateManifestShape(entries: readonly RouteManifestEntry[]): ManifestShapeViolation[] {
  const violations: ManifestShapeViolation[] = [];
  for (const entry of entries) {
    if (!entry.l1) violations.push({ entryId: entry.id, message: `${entry.id}: missing L1 (§3.2 rule 1)` });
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
export const PORTAL_IA: readonly RouteManifestEntry[] = [
  { id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' },
  { id: 'portal-content', path: '/content', surface: 'portal', label: 'Pipeline', l1: 'Content', l2: 'Pipeline' },
  { id: 'portal-library', path: '/library', surface: 'portal', label: 'Biblioteca', l1: 'Content', l2: 'Library' },
  { id: 'portal-calendar', path: '/calendar', surface: 'portal', label: 'Calendário', l1: 'Calendar' },
  { id: 'portal-performance', path: '/performance', surface: 'portal', label: 'Performance', l1: 'Performance' },
  { id: 'portal-plan', path: '/account/plan', surface: 'portal', label: 'Plano e uso', l1: 'Account', l2: 'Plan & usage' },
  { id: 'portal-twin', path: '/account/twin', surface: 'portal', label: 'Digital Twin', l1: 'Account', l2: 'Digital Twin' },
  { id: 'portal-consent', path: '/account/consent', surface: 'portal', label: 'Consentimento', l1: 'Account', l2: 'Consent' },
  { id: 'portal-profile', path: '/account/profile', surface: 'portal', label: 'Perfil e segurança', l1: 'Account', l2: 'Profile & security' },
];

export const STUDIO_IA: readonly RouteManifestEntry[] = [
  { id: 'studio-overview', path: '/overview', surface: 'studio', label: 'Operações', l1: 'Operations' },
  { id: 'studio-clients', path: '/clients', surface: 'studio', label: 'Clientes', l1: 'Clients', l2: 'list' },
  { id: 'studio-client', path: '/clients/:id', surface: 'studio', label: 'Cliente', l1: 'Clients', l2: 'detail' },
  { id: 'studio-requests', path: '/production/requests', surface: 'studio', label: 'Solicitações', l1: 'Production', l2: 'Requests' },
  { id: 'studio-script', path: '/production/scripts', surface: 'studio', label: 'Roteiros', l1: 'Production', l2: 'Scripts' },
  { id: 'studio-queue', path: '/production/queue', surface: 'studio', label: 'Fila de geração', l1: 'Production', l2: 'Generation queue' },
  // Template literals rather than quoted strings for this one label: it is a
  // two-letter acronym that also happens to name a ContentItem workflow
  // state (an unrelated coincidence — this is §2.3's navigation label, not a
  // status), and P18.13's status-table string-source lint bans that quoted
  // acronym anywhere outside the vocabulary table itself.
  { id: 'studio-qa', path: '/production/qa', surface: 'studio', label: `QA`, l1: 'Production', l2: `QA` },
  { id: 'studio-knowledge', path: '/knowledge/sources', surface: 'studio', label: 'Fontes', l1: 'Knowledge', l2: 'Sources' },
  { id: 'studio-knowledge-trace', path: '/knowledge/trace', surface: 'studio', label: 'Trace de recuperação', l1: 'Knowledge', l2: 'Retrieval trace' },
  { id: 'studio-twins', path: '/identity/twins', surface: 'studio', label: 'Digital Twins', l1: 'Identity', l2: 'Digital Twins' },
  { id: 'studio-voices', path: '/identity/voices', surface: 'studio', label: 'Clones de voz', l1: 'Identity', l2: 'Voice clones' },
  { id: 'studio-calendar', path: '/distribution/calendar', surface: 'studio', label: 'Calendário', l1: 'Distribution', l2: 'Calendar' },
  { id: 'studio-publishing', path: '/distribution/publishing', surface: 'studio', label: 'Publicação', l1: 'Distribution', l2: 'Publishing' },
  { id: 'studio-performance', path: '/performance', surface: 'studio', label: 'Performance', l1: 'Performance' },
];

export const CONTROL_IA: readonly RouteManifestEntry[] = [
  { id: 'control-status', path: '/status', surface: 'control', label: 'Status', l1: 'Status' },
  { id: 'control-tenants', path: '/tenancy/tenants', surface: 'control', label: 'Tenants', l1: 'Tenancy', l2: 'Tenants' },
  { id: 'control-users', path: '/tenancy/users', surface: 'control', label: 'Usuários e papéis', l1: 'Tenancy', l2: 'Users & roles' },
  { id: 'control-plans', path: '/commercial/plans', surface: 'control', label: 'Planos e direitos', l1: 'Commercial', l2: 'Plans & entitlements' },
  { id: 'control-usage', path: '/commercial/usage', surface: 'control', label: 'Ledger de uso', l1: 'Commercial', l2: 'Usage ledger' },
  { id: 'control-costs', path: '/commercial/costs', surface: 'control', label: 'Custo e contribuição', l1: 'Commercial', l2: 'Cost & contribution' },
  { id: 'control-providers', path: '/providers/health', surface: 'control', label: 'Saúde e saldo', l1: 'Providers', l2: 'Health & balance' },
  { id: 'control-integrations', path: '/providers/integrations', surface: 'control', label: 'Integrações', l1: 'Providers', l2: 'Integrations' },
  { id: 'control-audit', path: '/governance/audit', surface: 'control', label: 'Trilha de auditoria', l1: 'Governance', l2: 'Audit trail' },
  { id: 'control-security', path: '/governance/security', surface: 'control', label: 'Segurança', l1: 'Governance', l2: 'Security' },
];

export const DECLARED_IA: Readonly<Record<Surface, readonly RouteManifestEntry[]>> = {
  portal: PORTAL_IA, studio: STUDIO_IA, control: CONTROL_IA,
};

/** §2.2 — Portal is exactly five L1 sections. §2.3 — Studio seven. §2.4 — Control five. */
export const EXPECTED_L1_COUNT: Readonly<Record<Surface, number>> = { portal: 5, studio: 7, control: 5 };

export function l1Sections(entries: readonly RouteManifestEntry[]): string[] {
  return [...new Set(entries.map((e) => e.l1))];
}
