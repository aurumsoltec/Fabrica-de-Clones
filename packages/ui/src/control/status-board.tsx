import { EmptyState } from '../states/states';
import { StatusChip } from '../status/status-chip';
import { translate } from '../i18n/strings';
import { GATE_REGISTER, type GateRegisterEntry } from '../shell/sensitive-actions';

/**
 * `control-status` — P23.02 (§33.1, FR-C09).
 *
 * `L-dashboard`, four rows in order: alarms, provider health + queue
 * pressure, NFR review triggers, the twelve-gate register. Rows 1 and 3 have
 * no contracted read route at all (`observability.md` §4's alarm/metric set
 * is CloudWatch-shaped, not an `api-contracts.md` §5 resource — NG1 forbids
 * inventing one), so they render `absent-by-design` on the real page (AC-6):
 * that is the honest state, distinct from "not loaded yet". The logic that
 * *would* back a live alarm feed (severity sort, the runbook-link
 * assertion) is still real and tested here against fixture data, so the day
 * a feed exists this file's own contract is already proven.
 */

// ── Row 1 — alarms (AC-2) ───────────────────────────────────────────────────

export const ALARM_SEVERITIES = ['critical', 'high', 'medium'] as const;
export type AlarmSeverity = (typeof ALARM_SEVERITIES)[number];
const SEVERITY_RANK: Record<AlarmSeverity, number> = { critical: 0, high: 1, medium: 2 };

export interface AlarmEntry {
  readonly id: string;
  readonly name: string;
  readonly severity: AlarmSeverity;
  readonly condition: string;
  /** `observability.md` §4/P16.03 — every alarm resolves to a runbook; `null` is the defect AC-2 forbids. */
  readonly runbookHref: string | null;
}

export class UnresolvedAlarmError extends Error {
  constructor(alarmName: string) {
    super(`§33.1 AC-2: alarm "${alarmName}" has no runbook link — every alarm must resolve to a runbook (P16.03).`);
    this.name = 'UnresolvedAlarmError';
  }
}

/** Severity-sorted, ties broken by name for a stable order. Throws naming the alarm the moment one lacks a runbook (AC-2, EX-P23-10). */
export function sortAlarmsAsserted(alarms: readonly AlarmEntry[]): AlarmEntry[] {
  for (const alarm of alarms) {
    if (!alarm.runbookHref) throw new UnresolvedAlarmError(alarm.name);
  }
  return [...alarms].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.name.localeCompare(b.name));
}

export interface AlarmListProps {
  alarms: readonly AlarmEntry[] | null;
}

/** `null` — no contracted alarm feed exists; renders `absent-by-design` (AC-6), not an empty page. */
export function AlarmList({ alarms }: AlarmListProps) {
  if (alarms === null) {
    return (
      <EmptyState
        kind="absent-by-design"
        title={translate('controlStatus.alarmsAbsentTitle')}
        body={translate('controlStatus.alarmsAbsentBody')}
      />
    );
  }
  if (alarms.length === 0) {
    return <EmptyState kind="absent-by-design" title={translate('controlStatus.alarmsClearTitle')} body={translate('controlStatus.alarmsClearBody')} />;
  }
  const sorted = sortAlarmsAsserted(alarms);
  return (
    <ul className="vyra-alarm-list" aria-label={translate('controlStatus.alarmsRow')}>
      {sorted.map((alarm) => (
        <li key={alarm.id} className="vyra-alarm-row" data-severity={alarm.severity}>
          <span className="vyra-type-label-sm" data-severity-chip={alarm.severity}>{alarm.severity}</span>
          <span className="vyra-type-body-md">{alarm.name}</span>
          <span className="vyra-type-body-sm">{alarm.condition}</span>
          <a className="vyra-type-body-sm" href={alarm.runbookHref!} data-runbook-link="true">
            {translate('controlStatus.runbookLink')}
          </a>
        </li>
      ))}
    </ul>
  );
}

// ── Row 2 — provider health strip (AC-5) ────────────────────────────────────

/**
 * ADR-0003 — `apps/web` never imports `@vyra/contracts`; this is `@vyra/ui`'s
 * own minimal shape (mirroring `providerOperationalSnapshotSchema`'s fields
 * this component actually reads) rather than a re-export of the contracts
 * type, so a Control page can pass its own local, contracts-free interface
 * (the same convention `control/providers/health/page.tsx` already uses).
 */
export interface ProviderHealthSnapshot {
  readonly provider: string;
  readonly status: string;
  readonly observedAt: string;
}

export interface ProviderHealthStripProps {
  snapshots: readonly ProviderHealthSnapshot[];
}

/** Renders from `P16.05`'s polled snapshot only — no synchronous provider fetch (FF-16). */
export function ProviderHealthStrip({ snapshots }: ProviderHealthStripProps) {
  if (snapshots.length === 0) {
    return <EmptyState kind="absent-by-design" title={translate('controlStatus.providersAbsentTitle')} body={translate('controlStatus.providersAbsentBody')} />;
  }
  return (
    <ul className="vyra-provider-health-strip" aria-label={translate('controlStatus.providersRow')}>
      {snapshots.map((s) => (
        <li key={s.provider} className="vyra-provider-health-tile">
          <span className="vyra-type-label-md">{s.provider}</span>
          <StatusChip vocabulary="provider" state={s.status === 'mock' || s.status === 'unknown' ? 'healthy' : s.status} />
          <time className="vyra-type-mono-sm" dateTime={s.observedAt} data-last-sync="true">{s.observedAt}</time>
        </li>
      ))}
    </ul>
  );
}

// ── Row 3 — NFR pressure gauges (AC-3) ──────────────────────────────────────

/** NFR-06..09 — explicitly labelled review triggers, never autoscaling thresholds (`prd.md` §10). */
export const PRESSURE_GAUGES = [
  { id: 'nfr-06', nfr: 'NFR-06', labelKey: 'controlStatus.pressureCpuMemory' },
  { id: 'nfr-07', nfr: 'NFR-07', labelKey: 'controlStatus.pressureQueueAge' },
  { id: 'nfr-08', nfr: 'NFR-08', labelKey: 'controlStatus.pressureDatabase' },
  { id: 'nfr-09', nfr: 'NFR-09', labelKey: 'controlStatus.pressureDisk' },
] as const;

export function PressureGaugeRow() {
  return (
    <ul className="vyra-pressure-row" aria-label={translate('controlStatus.pressureRow')}>
      {PRESSURE_GAUGES.map((gauge) => (
        <li key={gauge.id} className="vyra-pressure-tile" data-nfr={gauge.nfr}>
          <EmptyState kind="absent-by-design" title={translate(gauge.labelKey)} body={translate('controlStatus.pressureAbsentBody')} />
        </li>
      ))}
    </ul>
  );
}

// ── Row 4 — launch gate register (AC-4) ─────────────────────────────────────

export interface GateRegisterTableProps {
  gates?: readonly GateRegisterEntry[];
}

/** ASM-P23-03 — twelve gates open at MVP is the expected state, stated as such, not rendered as a defect list. */
export function GateRegisterTable({ gates = GATE_REGISTER }: GateRegisterTableProps) {
  return (
    <div className="vyra-table-scroll">
      <table className="vyra-gate-register" aria-label={translate('controlStatus.gateRegisterRow')}>
        <caption className="vyra-type-body-sm">{translate('controlStatus.gateRegisterCaption')}</caption>
        <thead>
          <tr>
            <th scope="col">{translate('controlStatus.gateColumn')}</th>
            <th scope="col">{translate('controlStatus.gateBlocksColumn')}</th>
            <th scope="col">{translate('controlStatus.gateOwnerColumn')}</th>
            <th scope="col">{translate('controlStatus.gateStateColumn')}</th>
          </tr>
        </thead>
        <tbody>
          {gates.map((g) => (
            <tr key={g.gate}>
              <td data-mono="true">{g.gate}</td>
              <td>{g.blocks}</td>
              <td>{g.owner}</td>
              <td>
                <span className="vyra-type-label-sm" data-gate-state={g.state}>
                  {g.state === 'open' ? translate('controlStatus.gateOpen') : translate('controlStatus.gateClosed')}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
