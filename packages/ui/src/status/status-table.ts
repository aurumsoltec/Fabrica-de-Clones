import type { StatusKind } from '../icons/semantic';

/**
 * The status language — §21 (P18.13).
 *
 * **One table** keyed by the canonical state value. Every label, tone and
 * indicator in the product comes from here; a literal state string anywhere
 * else fails the string-source test (AC-3). That is what makes a state rename a
 * one-line change instead of a hunt.
 */

/** `workflows-state-machines.md` §2.1 — the 21 ContentItem states. */
export const CONTENT_ITEM_STATES = [
  'REQUESTED', 'BRIEFING', 'SCRIPTING', 'SCRIPT_REVIEW', 'SCRIPT_APPROVED',
  'VOICE_GENERATION', 'RENDER_QUEUED', 'RENDERING', 'INGESTING', 'QA',
  'VIDEO_REVIEW', 'READY', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'ARCHIVED',
  'REVISION_REQUESTED', 'REJECTED', 'FAILED', 'CANCELLED', 'BLOCKED',
] as const;
export type ContentItemState = (typeof CONTENT_ITEM_STATES)[number];

/**
 * P15 — named handles for the handful of states a Studio screen filters or
 * defaults to (the pipeline-stage queues in `studio/production/*`), so
 * those screens never spell the state literal themselves (AC-3's string-
 * source test only exempts this file, not the whole package).
 */
export const CONTENT_ITEM_STATE = {
  requested: 'REQUESTED',
  scripting: 'SCRIPTING',
  scriptReview: 'SCRIPT_REVIEW',
  revisionRequested: 'REVISION_REQUESTED',
  qa: 'QA',
  failed: 'FAILED',
} as const satisfies Record<string, ContentItemState>;

/**
 * §5.2 — the indicator class, which fixes the *shape*.
 *
 * Shape is the non-colour channel: it survives greyscale and colour-blindness,
 * which is why WCAG 1.4.1 is satisfied structurally rather than by adding a
 * colour-contrast note.
 */
export type IndicatorClass = 'terminal' | 'in_flight' | 'waiting_human' | 'blocked' | 'failed';

/** Semantic tone. Only `SCRIPT_REVIEW` and `VIDEO_REVIEW` may be `active` (AC-4). */
export type StatusTone = 'neutral' | 'active' | 'success' | 'warning' | 'danger' | 'info';

export interface StatusEntry {
  readonly state: string;
  readonly tone: StatusTone;
  readonly indicator: IndicatorClass;
  /** Icon shape kind, resolved from the indicator class. */
  readonly iconKind: StatusKind;
  /** pt-BR label. The single source of the words. */
  readonly label: string;
}

const INDICATOR_TO_ICON: Record<IndicatorClass, StatusKind> = {
  terminal: 'terminal',
  in_flight: 'in_flight',
  waiting_human: 'waiting_human',
  blocked: 'blocked',
  failed: 'failed',
};

const entry = (
  state: string, tone: StatusTone, indicator: IndicatorClass, label: string,
): StatusEntry => ({ state, tone, indicator, iconKind: INDICATOR_TO_ICON[indicator], label });

/**
 * §21.2 — the ContentItem vocabulary.
 *
 * `SCRIPT_REVIEW` and `VIDEO_REVIEW` are the **only** Portal states that use
 * lime: they are the two moments the product is waiting on the client, and
 * spending the accent anywhere else would stop it meaning "your turn".
 */
export const CONTENT_ITEM_STATUS: Readonly<Record<ContentItemState, StatusEntry>> = {
  REQUESTED: entry('REQUESTED', 'neutral', 'in_flight', 'Solicitado'),
  BRIEFING: entry('BRIEFING', 'neutral', 'in_flight', 'Em briefing'),
  SCRIPTING: entry('SCRIPTING', 'neutral', 'in_flight', 'Escrevendo roteiro'),
  SCRIPT_REVIEW: entry('SCRIPT_REVIEW', 'active', 'waiting_human', 'Roteiro para aprovação'),
  SCRIPT_APPROVED: entry('SCRIPT_APPROVED', 'success', 'terminal', 'Roteiro aprovado'),
  VOICE_GENERATION: entry('VOICE_GENERATION', 'neutral', 'in_flight', 'Gerando voz'),
  RENDER_QUEUED: entry('RENDER_QUEUED', 'neutral', 'in_flight', 'Na fila de renderização'),
  RENDERING: entry('RENDERING', 'neutral', 'in_flight', 'Renderizando'),
  INGESTING: entry('INGESTING', 'neutral', 'in_flight', 'Finalizando vídeo'),
  QA: entry('QA', 'neutral', 'in_flight', 'Em verificação'),
  VIDEO_REVIEW: entry('VIDEO_REVIEW', 'active', 'waiting_human', 'Vídeo para aprovação'),
  READY: entry('READY', 'success', 'terminal', 'Pronto'),
  SCHEDULED: entry('SCHEDULED', 'info', 'terminal', 'Agendado'),
  PUBLISHING: entry('PUBLISHING', 'neutral', 'in_flight', 'Publicando'),
  PUBLISHED: entry('PUBLISHED', 'success', 'terminal', 'Publicado'),
  ARCHIVED: entry('ARCHIVED', 'neutral', 'terminal', 'Arquivado'),
  REVISION_REQUESTED: entry('REVISION_REQUESTED', 'warning', 'waiting_human', 'Revisão solicitada'),
  REJECTED: entry('REJECTED', 'danger', 'terminal', 'Rejeitado'),
  FAILED: entry('FAILED', 'danger', 'failed', 'Falhou'),
  CANCELLED: entry('CANCELLED', 'neutral', 'terminal', 'Cancelado'),
  BLOCKED: entry('BLOCKED', 'danger', 'blocked', 'Bloqueado'),
};

/** §21.2 — the only two states permitted the lime `active` tone. */
export const LIME_STATES: readonly ContentItemState[] = ['SCRIPT_REVIEW', 'VIDEO_REVIEW'];

/** §21.3 — the closed set of BLOCKED reasons, each with its next action. */
export const BLOCKED_REASONS = [
  'consent_revoked', 'twin_revoked', 'voice_revoked', 'subscription_suspended',
  'entitlement_exhausted', 'ingestion_failed', 'provider_balance_depleted',
] as const;
export type BlockedReason = (typeof BLOCKED_REASONS)[number];

export interface BlockedReasonEntry {
  readonly reason: BlockedReason;
  readonly message: string;
  readonly nextAction: string | null;
  /** `provider_balance_depleted` is internal only — never shown in Portal. */
  readonly portalVisible: boolean;
}

export const BLOCKED_REASON_TABLE: Readonly<Record<BlockedReason, BlockedReasonEntry>> = {
  consent_revoked: {
    reason: 'consent_revoked',
    message: 'O consentimento para esta identidade foi revogado',
    nextAction: 'Revisar consentimento',
    portalVisible: true,
  },
  twin_revoked: {
    reason: 'twin_revoked',
    message: 'O Digital Twin ou a voz não está mais disponível',
    nextAction: 'Falar com a VYRA',
    portalVisible: true,
  },
  voice_revoked: {
    reason: 'voice_revoked',
    message: 'O Digital Twin ou a voz não está mais disponível',
    nextAction: 'Falar com a VYRA',
    portalVisible: true,
  },
  subscription_suspended: {
    reason: 'subscription_suspended',
    message: 'A assinatura está suspensa',
    nextAction: 'Resolver pagamento',
    portalVisible: true,
  },
  entitlement_exhausted: {
    reason: 'entitlement_exhausted',
    message: 'A capacidade do plano para o período foi utilizada',
    nextAction: 'Ver plano',
    portalVisible: true,
  },
  ingestion_failed: {
    reason: 'ingestion_failed',
    // ADR-0034 / FF-32: usage stays committed and nothing is re-billed. Saying
    // so is the point — silence is what makes this state feel like a bug.
    message:
      'A finalização do vídeo não foi concluída. A VYRA está recuperando; ' +
      'a geração já está contabilizada e não será cobrada novamente',
    nextAction: null,
    portalVisible: true,
  },
  provider_balance_depleted: {
    reason: 'provider_balance_depleted',
    message: 'Saldo do provedor esgotado',
    nextAction: 'Control: saldo do provedor',
    portalVisible: false,
  },
};

/** §21.4 — the five secondary vocabularies, same table, same guarantees. */
// P15.11 — the real `DIGITAL_TWIN_STATUSES` (packages/contracts) is draft |
// provisioning | active | suspended | revoked | failed; 'absent' is this
// table's own addition for "no twin record exists yet" (the app-level case
// GET /digital-twin/status returns as `null`, not a status string). 'draft'
// and 'failed' were missing entirely — a twin actually in either state
// would have thrown UnknownStatusError the first time it rendered.
export const TWIN_STATES = ['absent', 'draft', 'provisioning', 'active', 'suspended', 'revoked', 'failed'] as const;
export const KNOWLEDGE_STATES = ['uploaded', 'processing', 'indexed', 'partial', 'failed'] as const;
export const PUBLICATION_STATES = ['scheduled', 'publishing', 'published', 'failed', 'restricted', 'cancelled'] as const;
export const PROVIDER_STATES = ['healthy', 'degraded', 'unavailable', 'balance_low', 'balance_depleted'] as const;
export const SUBSCRIPTION_STATES = ['active', 'past_due', 'suspended', 'cancelled'] as const;

/**
 * P23 — Control-only vocabularies. `§21.4` fixes twin/knowledge/publication/
 * provider/subscription; these five are Control's own domain concepts
 * (`tenant`, internal `user`, ledger `entryType`, integration `connection`,
 * provider circuit `breaker`) with no prior table entry — added here rather
 * than left as inline literals so C-13 (status vocabulary drawn from one
 * table, never paraphrased) holds for Control the same way it holds for
 * Portal/Studio.
 */
export const TENANT_STATES = ['active', 'suspended', 'closed'] as const;
export const INTERNAL_USER_STATES = ['invited', 'active', 'suspended', 'locked', 'disabled', 'closed'] as const;
export const LEDGER_ENTRY_TYPES = ['reserve', 'commit', 'release', 'adjustment'] as const;
/**
 * `packages/contracts/src/social/connections.ts`'s real
 * `SOCIAL_CONNECTION_STATUSES` — mirrored, not re-declared as a fork:
 * `connect` is the OAuth flow's own in-progress state, and its terminal
 * failure name is simply `invalid` — not a longer, connection-prefixed
 * variant, which would collide with an unrelated stable HTTP `ErrorCode`
 * of that longer name (`packages/contracts/test/error-codes.test.ts` is
 * what would catch that).
 */
export const CONNECTION_STATES = ['connect', 'active', 'expiring', 'refreshed', 'revoked', 'invalid'] as const;
export const BREAKER_STATES = ['closed', 'half_open', 'open'] as const;

const table = (rows: Array<[string, StatusTone, IndicatorClass, string]>) =>
  Object.fromEntries(rows.map(([s, t, i, l]) => [s, entry(s, t, i, l)])) as Record<string, StatusEntry>;

export const TWIN_STATUS = table([
  ['absent', 'neutral', 'terminal', 'Não configurado'],
  ['draft', 'neutral', 'terminal', 'Rascunho'],
  ['provisioning', 'neutral', 'in_flight', 'Provisionando'],
  ['active', 'success', 'terminal', 'Ativo'],
  ['suspended', 'warning', 'blocked', 'Suspenso'],
  ['failed', 'danger', 'failed', 'Falhou'],
  ['revoked', 'danger', 'terminal', 'Revogado'],
]);

export const KNOWLEDGE_STATUS = table([
  ['uploaded', 'neutral', 'terminal', 'Enviado'],
  ['processing', 'neutral', 'in_flight', 'Processando'],
  ['indexed', 'success', 'terminal', 'Indexado'],
  ['partial', 'warning', 'terminal', 'Parcial'],
  ['failed', 'danger', 'failed', 'Falhou'],
]);

export const PUBLICATION_STATUS = table([
  ['scheduled', 'info', 'terminal', 'Agendado'],
  ['publishing', 'neutral', 'in_flight', 'Publicando'],
  ['published', 'success', 'terminal', 'Publicado'],
  ['failed', 'danger', 'failed', 'Falhou'],
  ['restricted', 'warning', 'blocked', 'Restrito'],
  // P15.08 — calendarEntrySchema's real `status` enum (calendar.ts,
  // api-contracts.md §3.3) is scheduled|publishing|published|failed|
  // cancelled, not 'restricted' (which this table already carried for a
  // different, not-yet-wired case). Missing 'cancelled' would throw
  // UnknownStatusError the first time a cancelled entry rendered.
  ['cancelled', 'neutral', 'terminal', 'Cancelado'],
]);

export const PROVIDER_STATUS = table([
  ['healthy', 'success', 'terminal', 'Saudável'],
  ['degraded', 'warning', 'blocked', 'Degradado'],
  ['unavailable', 'danger', 'failed', 'Indisponível'],
  ['balance_low', 'warning', 'blocked', 'Saldo baixo'],
  ['balance_depleted', 'danger', 'blocked', 'Saldo esgotado'],
]);

export const SUBSCRIPTION_STATUS = table([
  ['active', 'success', 'terminal', 'Ativa'],
  ['past_due', 'warning', 'blocked', 'Em atraso'],
  ['suspended', 'danger', 'blocked', 'Suspensa'],
  ['cancelled', 'neutral', 'terminal', 'Cancelada'],
]);

/** P23.03 — tenant lifecycle (`api-contracts.md` §5's `controlTenantViewSchema.status`). */
export const TENANT_STATUS = table([
  ['active', 'success', 'terminal', 'Ativo'],
  ['suspended', 'danger', 'blocked', 'Suspenso'],
  ['closed', 'neutral', 'terminal', 'Encerrado'],
]);

/** P23.04 — internal staff account state (`controlUserViewSchema.status`, plus `invited`/`disabled` for §33.3's AC-5). */
export const INTERNAL_USER_STATUS = table([
  ['invited', 'info', 'waiting_human', 'Convidado'],
  ['active', 'success', 'terminal', 'Ativo'],
  ['suspended', 'warning', 'blocked', 'Suspenso'],
  ['locked', 'danger', 'blocked', 'Bloqueado'],
  ['disabled', 'neutral', 'terminal', 'Desativado'],
  ['closed', 'neutral', 'terminal', 'Encerrado'],
]);

/** P23.06 — `usage_ledger_entry.entry_type` (`usage-ledger.md` §3); a reservation is never presented as a charge (AC-3). */
export const LEDGER_ENTRY_TYPE_STATUS = table([
  ['reserve', 'neutral', 'in_flight', 'Reserva'],
  ['commit', 'success', 'terminal', 'Consumo confirmado'],
  ['release', 'neutral', 'terminal', 'Liberação'],
  ['adjustment', 'info', 'terminal', 'Ajuste'],
]);

/** P23.08 — the real tenant social-connection state (`social_connection`/`SOCIAL_CONNECTION_STATUSES`, §33.8). */
export const CONNECTION_STATUS = table([
  ['connect', 'neutral', 'in_flight', 'Conectando'],
  ['active', 'success', 'terminal', 'Ativo'],
  ['expiring', 'warning', 'blocked', 'Expirando'],
  ['refreshed', 'success', 'terminal', 'Renovado'],
  ['revoked', 'danger', 'terminal', 'Revogado'],
  ['invalid', 'danger', 'failed', 'Inválido'],
]);

/** P23.08 — `P4.03` circuit-breaker state. */
export const BREAKER_STATUS = table([
  ['closed', 'success', 'terminal', 'Fechado'],
  ['half_open', 'warning', 'blocked', 'Meio-aberto'],
  ['open', 'danger', 'blocked', 'Aberto'],
]);

/** Every vocabulary, for the completeness and string-source tests. */
export const STATUS_VOCABULARIES = {
  contentItem: CONTENT_ITEM_STATUS as Record<string, StatusEntry>,
  twin: TWIN_STATUS,
  knowledge: KNOWLEDGE_STATUS,
  publication: PUBLICATION_STATUS,
  provider: PROVIDER_STATUS,
  subscription: SUBSCRIPTION_STATUS,
  tenant: TENANT_STATUS,
  internalUser: INTERNAL_USER_STATUS,
  ledgerEntryType: LEDGER_ENTRY_TYPE_STATUS,
  connection: CONNECTION_STATUS,
  breaker: BREAKER_STATUS,
} as const;
