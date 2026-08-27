import { ERROR_CODES, type ErrorCode } from '@vyra/contracts';

/**
 * Stable-code → message map — §13.3 (P18.09 AC-3, AC-4).
 *
 * Every entry renders a VYRA sentence and a next action. The RFC 9457 `detail`
 * field is **never** rendered: it is server prose the product did not write, it
 * is not translated, and under ACR-001 an `internal_error` carries none at all.
 *
 * The map is keyed off `ERROR_CODES` rather than a hand-written list, so a code
 * added to the contract fails the completeness test until it is given a
 * message. The story text says "thirteen"; ACR-001 added a fourteenth, and
 * deriving from the contract means the map tracked it automatically.
 */

/** Where the message belongs (AC-4). */
export type ErrorScope = 'field' | 'form';

export interface ErrorPresentation {
  readonly code: ErrorCode;
  readonly scope: ErrorScope;
  /** A VYRA sentence — never the server's `detail`. */
  readonly message: string;
  /** What the user can do next. */
  readonly nextAction: string;
}

const present = (
  code: ErrorCode, scope: ErrorScope, message: string, nextAction: string,
): ErrorPresentation => ({ code, scope, message, nextAction });

export const ERROR_PRESENTATION: Readonly<Record<ErrorCode, ErrorPresentation>> = {
  // The only field-scoped code: it is the one that names members.
  validation_failed: present(
    'validation_failed', 'field',
    'Alguns campos precisam de atenção.',
    'Corrija os campos destacados e envie novamente.',
  ),
  unauthenticated: present(
    'unauthenticated', 'form',
    'Sua sessão expirou.',
    'Entre novamente para continuar.',
  ),
  forbidden: present(
    'forbidden', 'form',
    'Você não tem permissão para esta ação.',
    'Peça acesso ao responsável pela conta.',
  ),
  not_found: present(
    'not_found', 'form',
    'Este item não está mais disponível.',
    'Volte para a lista e atualize.',
  ),
  conflict: present(
    'conflict', 'form',
    'Este item foi alterado por outra ação.',
    'Recarregue para ver a versão atual antes de enviar.',
  ),
  idempotency_key_reuse: present(
    'idempotency_key_reuse', 'form',
    'Esta solicitação já havia sido registrada.',
    'Abrindo o item existente.',
  ),
  entitlement_exhausted: present(
    'entitlement_exhausted', 'form',
    'A capacidade do plano para o período foi utilizada.',
    'Veja seu plano para entender os limites.',
  ),
  consent_revoked: present(
    'consent_revoked', 'form',
    'O consentimento para esta identidade foi revogado.',
    'Revise o consentimento antes de continuar.',
  ),
  capability_unsupported: present(
    'capability_unsupported', 'form',
    'Este recurso não está disponível para esta configuração.',
    'Escolha outra opção ou fale com a VYRA.',
  ),
  provider_unavailable: present(
    'provider_unavailable', 'form',
    'Um serviço externo está indisponível no momento.',
    'Tente novamente em alguns minutos.',
  ),
  rate_limited: present(
    'rate_limited', 'form',
    'Muitas solicitações em pouco tempo.',
    'Aguarde um instante e tente novamente.',
  ),
  connection_invalid: present(
    'connection_invalid', 'form',
    'A conexão com este canal precisa ser refeita.',
    'Reconecte o canal nas configurações.',
  ),
  state_transition_not_allowed: present(
    'state_transition_not_allowed', 'form',
    'Esta ação não é possível no estado atual do item.',
    'Recarregue para ver o estado atual.',
  ),
  internal_error: present(
    'internal_error', 'form',
    'Algo deu errado do nosso lado.',
    'Tente novamente. Se persistir, informe o código de correlação abaixo.',
  ),
};

/** §13.3 — codes that render form-scoped with their specific next action. */
export const FORM_SCOPED_CODES: readonly ErrorCode[] = ERROR_CODES.filter(
  (code) => ERROR_PRESENTATION[code].scope === 'form',
);

export const FIELD_SCOPED_CODES: readonly ErrorCode[] = ERROR_CODES.filter(
  (code) => ERROR_PRESENTATION[code].scope === 'field',
);

/**
 * `idempotency_key_reuse` resolves to the existing object rather than showing
 * an error (§13.4, AC-5). It is listed here so the submit path can branch on
 * one exported rule instead of re-deriving it.
 */
export const RESOLVES_TO_EXISTING: readonly ErrorCode[] = ['idempotency_key_reuse'];

export const presentError = (code: ErrorCode): ErrorPresentation => ERROR_PRESENTATION[code];
