'use client';

import { EmptyState } from '../states/states';
import { Meter } from '../charts/chart';
import { StatusChip } from '../status/status-chip';
import { translate } from '../i18n/strings';
import { GATE_REGISTER } from '../shell/sensitive-actions';

/**
 * `control-providers` / `control-integrations` — P23.08 (§21.4, §33.7,
 * §33.8, FR-C06, FR-C08, FF-10, FF-16).
 */

export interface ProviderSnapshot {
  readonly provider: string;
  readonly providerMode: 'mock' | 'live';
  /** `providerOperationalSnapshotSchema`'s real values today: `'mock' | 'unknown'` — never a fabricated `'healthy'` (no per-vendor health check exists yet). */
  readonly status: string;
  readonly observedAt: string;
  readonly balanceMicros: string | null;
  readonly balanceCurrency: string | null;
  readonly balanceReason: string | null;
  readonly capabilityNote: string;
}

/**
 * AC-1 — the five-state vocabulary (`healthy`/`degraded`/`unavailable`/
 * `balance_low`/`balance_depleted`) is real and rendered (`StatusChip`,
 * vocabulary `provider`), but `providerOperationalSnapshotSchema.status` has
 * no per-vendor health check behind it yet (P16.05's own comment) — every
 * snapshot today reports `mock`/`unknown`, honestly labelled as such rather
 * than mapped onto a fabricated `healthy`. `P4.03`'s circuit-breaker state
 * has no Control read route at all — the breaker chip renders
 * `absent-by-design`, not a guessed `closed`.
 */
export function ProviderCard({ snapshot }: { snapshot: ProviderSnapshot }) {
  const knownState = snapshot.status === 'mock' || snapshot.status === 'unknown' ? null : snapshot.status;

  return (
    <div className="vyra-provider-card" data-provider={snapshot.provider}>
      <p className="vyra-type-heading-md">{snapshot.provider}</p>
      {knownState ? (
        <StatusChip vocabulary="provider" state={knownState} />
      ) : (
        <span className="vyra-type-label-sm" data-provider-mode={snapshot.providerMode}>
          {translate('controlProviders.statusUnknownNote', undefined, { mode: snapshot.providerMode })}
        </span>
      )}
      <p className="vyra-type-body-sm">{snapshot.capabilityNote}</p>

      <BalanceMeter snapshot={snapshot} />

      <EmptyState kind="absent-by-design" title={translate('controlProviders.breakerAbsentTitle')} body={translate('controlProviders.breakerAbsentBody')} />
    </div>
  );
}

/** AC-2/AC-3 — a meter with the last successful sync time; a stale sync is stated, never hidden (FF-16 — no synchronous fetch is ever offered here). */
export function BalanceMeter({ snapshot }: { snapshot: ProviderSnapshot }) {
  if (snapshot.balanceMicros === null) {
    return (
      <div data-balance="unknown">
        <p className="vyra-type-body-sm">{translate('controlProviders.balanceUnknown', undefined, { reason: snapshot.balanceReason ?? '' })}</p>
        <SyncTimestamp observedAt={snapshot.observedAt} />
      </div>
    );
  }
  const amount = Number(snapshot.balanceMicros) / 1_000_000;
  return (
    <div data-balance="known">
      <Meter label={translate('controlProviders.balanceMeterLabel')} value={amount} target={amount} max={Math.max(amount, 1)} />
      <p className="vyra-type-body-sm">{amount.toFixed(2)} {snapshot.balanceCurrency}</p>
      <SyncTimestamp observedAt={snapshot.observedAt} />
    </div>
  );
}

function SyncTimestamp({ observedAt }: { observedAt: string }) {
  return (
    <time className="vyra-type-mono-sm" dateTime={observedAt} data-last-sync="true">
      {translate('controlProviders.lastSyncLabel', undefined, { time: new Date(observedAt).toLocaleString('pt-BR') })}
    </time>
  );
}

/** AC-4 — no Control route exposes the P4.02 error-class taxonomy; absent-by-design rather than raw vendor error text (which would itself violate FF-20). */
export function ErrorClassBreakdown() {
  return <EmptyState kind="absent-by-design" title={translate('controlProviders.errorClassAbsentTitle')} body={translate('controlProviders.errorClassAbsentBody')} />;
}

/** AC-6 — the four gate-dependent conditions, stated plainly from the same GATE_REGISTER the status board renders. */
export function GateConditionNotice({ gate }: { gate: 'GATE-MT01' | 'GATE-MT02' | 'GATE-TT01' | 'GATE-COST01' }) {
  const entry = GATE_REGISTER.find((g) => g.gate === gate);
  const key: Record<typeof gate, string> = {
    'GATE-MT01': 'controlIntegrations.gateMt01',
    'GATE-MT02': 'controlIntegrations.gateMt02',
    'GATE-TT01': 'controlIntegrations.gateTt01',
    'GATE-COST01': 'controlIntegrations.gateCost01',
  };
  return (
    <p className="vyra-type-body-sm" data-gate={gate}>
      {translate(key[gate] as never)} <span data-mono="true">({entry?.owner})</span>
    </p>
  );
}

export interface SocialConnectionRow {
  readonly id: string;
  readonly tenantId?: string;
  readonly platform: string;
  readonly status: string;
  readonly tokenExpiresAt: string | null;
  readonly healthCheckFailedReason: string | null;
}

/**
 * AC-5/AC-7 — tenant × channel × state × expiry, with reconnect offered for
 * `expiring`/`revoked`/`invalid` (`SOCIAL_CONNECTION_STATUSES`'s three
 * states that need operator attention). **No token value is rendered,
 * copyable or partially revealed** — `SocialConnectionRow` above has no
 * token field at all to render (`socialConnectionViewSchema` never exposes
 * one), which is what `token-display-assertion.ts` proves stays true.
 */
export function ConnectionRow({ connection, onReconnect }: { connection: SocialConnectionRow; onReconnect?: () => void }) {
  const canReconnect = ['expiring', 'revoked', 'invalid'].includes(connection.status);
  return (
    <tr data-connection-status={connection.status}>
      <td>{connection.platform}</td>
      <td><StatusChip vocabulary="connection" state={connection.status} /></td>
      <td>
        {connection.tokenExpiresAt ? (
          <time dateTime={connection.tokenExpiresAt}>{new Date(connection.tokenExpiresAt).toLocaleDateString('pt-BR')}</time>
        ) : (
          '—'
        )}
      </td>
      <td>
        {canReconnect && onReconnect ? (
          <button type="button" className="vyra-button vyra-button-secondary" onClick={onReconnect}>
            {translate('controlIntegrations.reconnect')}
          </button>
        ) : null}
      </td>
    </tr>
  );
}
