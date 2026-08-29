import { translate } from '../i18n/strings';

/**
 * `control-audit` / `control-security` — P23.09 (§33.9, §33.10, FR-C07,
 * ADR-0024, FF-20).
 */

export interface AuditRecordRow {
  readonly id: string;
  readonly tenantId: string | null;
  readonly actorUserId: string | null;
  readonly actorType: 'portal' | 'internal';
  readonly action: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly occurredAt: string;
  readonly correlationId: string | null;
  readonly metadata: Record<string, unknown>;
}

/** AC-2 — these three actions start an investigation; every other row is ordinary. */
export const SENSITIVE_AUDIT_ACTIONS: readonly string[] = ['consent_revoked', 'role_changed', 'session_revoked'];

export function isSensitiveAuditAction(action: string): boolean {
  return SENSITIVE_AUDIT_ACTIONS.includes(action);
}

/**
 * AC-3/FF-20/EX-P23-05 — the redaction rule: a metadata key shaped like a
 * credential (mirroring `packages/observability`'s own `REDACTED_KEYS`,
 * duplicated here for the same ADR-0003 reason `CONTROL_ROLES` duplicates
 * `INTERNAL_ROLES` — `apps/web` cannot import `@vyra/observability`) always
 * renders the literal string `"[redacted]"`, **even when the key is absent
 * from the metadata object entirely** — a redacted field must never be
 * indistinguishable from one that was simply never recorded. No audit
 * write path today actually redacts anything (a disclosed gap: `audit_
 * record.metadata` is written raw, never through the observability
 * redaction layer) — this is the mechanism that would render it correctly
 * the day one does, proven against seeded fixtures.
 */
const REDACTED_KEY_PATTERN =
  /(pass(word|wd)?|secret|token|api[_-]?key|apikey|authorization|credential|cookie|session|private[_-]?key)/i;

export const REDACTED_DISPLAY_VALUE = '[redacted]';

export function formatAuditMetadataValue(key: string, value: unknown): string {
  if (REDACTED_KEY_PATTERN.test(key) || value === REDACTED_DISPLAY_VALUE) return REDACTED_DISPLAY_VALUE;
  if (value === undefined || value === null) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export class BlankRedactionError extends Error {
  constructor(key: string) {
    super(`FF-20/EX-P23-05: metadata field "${key}" is redacted but rendered blank — it must render "[redacted]".`);
    this.name = 'BlankRedactionError';
  }
}

/** Scans every `[data-redacted="true"]` cell and fails, naming the key, if any renders empty. */
export function assertNoBlankRedaction(container: ParentNode): void {
  const cells = container.querySelectorAll('[data-redacted="true"]');
  for (const cell of Array.from(cells)) {
    const text = (cell.textContent ?? '').trim();
    if (text === '') throw new BlankRedactionError(cell.getAttribute('data-field') ?? '(unknown field)');
  }
}

/** AC-2 — the before/after diff, rendering every field through the redaction rule above. */
export function AuditDiffViewer({ before, after }: { before: Record<string, unknown> | null; after: Record<string, unknown> | null }) {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  if (keys.size === 0) return <p className="vyra-type-body-sm">{translate('controlAudit.noDiff')}</p>;

  return (
    <div className="vyra-table-scroll">
      <table className="vyra-audit-diff">
        <thead>
          <tr>
            <th scope="col">{translate('controlAudit.fieldColumn')}</th>
            <th scope="col">{translate('controlAudit.beforeColumn')}</th>
            <th scope="col">{translate('controlAudit.afterColumn')}</th>
          </tr>
        </thead>
        <tbody>
          {[...keys].map((key) => {
            const beforeValue = formatAuditMetadataValue(key, before?.[key]);
            const afterValue = formatAuditMetadataValue(key, after?.[key]);
            const redacted = beforeValue === REDACTED_DISPLAY_VALUE || afterValue === REDACTED_DISPLAY_VALUE;
            return (
              <tr key={key}>
                <td data-mono="true">{key}</td>
                <td data-redacted={redacted || undefined} data-field={key}>{beforeValue}</td>
                <td data-redacted={redacted || undefined} data-field={key}>{afterValue}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CorrelationIdChip({ correlationId }: { correlationId: string | null }) {
  if (!correlationId) return <span className="vyra-type-body-sm">—</span>;
  return <span className="vyra-type-mono-sm" data-correlation-id={correlationId}>{correlationId}</span>;
}

export function ActorChip({ row }: { row: Pick<AuditRecordRow, 'actorUserId' | 'actorType'> }) {
  return (
    <span className="vyra-type-body-sm" data-actor-type={row.actorType}>
      {row.actorUserId ?? translate('controlAudit.systemActor')}
    </span>
  );
}

/** AC-2 — sensitive-action rows are visually elevated so an investigation starts from them. */
export function AuditActionCell({ action }: { action: string }) {
  return (
    <span className="vyra-type-body-md" data-elevated={isSensitiveAuditAction(action) || undefined}>
      {action}
    </span>
  );
}

export const SECURITY_POLICY_PANEL_KEYS = ['mfaMandatoryRoles', 'reassertionWindowSeconds', 'lockoutThreshold'] as const;

/** §33.10 — read-only policy panel sourced from configuration (never a form). */
export function PolicyPanel({ mfaMandatoryRoles, reassertionWindowSeconds }: { mfaMandatoryRoles: readonly string[]; reassertionWindowSeconds: number }) {
  return (
    <dl className="vyra-policy-panel" aria-label={translate('controlSecurity.policyPanelTitle')}>
      <dt>{translate('controlSecurity.mfaMandatoryRolesLabel')}</dt>
      <dd data-mono="true">{mfaMandatoryRoles.join(', ')}</dd>
      <dt>{translate('controlSecurity.reassertionWindowLabel')}</dt>
      <dd data-mono="true">{reassertionWindowSeconds}s</dd>
    </dl>
  );
}
