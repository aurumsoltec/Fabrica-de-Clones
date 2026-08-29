import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  AlarmList, GateRegisterTable, PressureGaugeRow, ProviderHealthStrip, UnresolvedAlarmError,
  sortAlarmsAsserted, type AlarmEntry,
} from '../src/index';

/** P23.02 — the Control status board (§33.1). */

const ALARMS: AlarmEntry[] = [
  { id: '1', name: 'API 5xx rate', severity: 'high', condition: '> 1% for 5 min', runbookHref: '/runbooks/api-5xx' },
  { id: '2', name: 'Provider auth error', severity: 'critical', condition: 'any', runbookHref: '/runbooks/provider-auth' },
  { id: '3', name: 'Disk', severity: 'medium', condition: '> 70%', runbookHref: '/runbooks/disk' },
];

describe('AC-2 — alarms sort by severity and every one resolves to a runbook', () => {
  it('sorts critical before high before medium', () => {
    const sorted = sortAlarmsAsserted(ALARMS);
    expect(sorted.map((a) => a.severity)).toEqual(['critical', 'high', 'medium']);
  });

  it('EX-P23-10 — an alarm with no runbook link fails the assertion, naming the alarm', () => {
    const broken: AlarmEntry[] = [...ALARMS, { id: '4', name: 'Rogue alarm', severity: 'high', condition: 'any', runbookHref: null }];
    expect(() => sortAlarmsAsserted(broken)).toThrow(UnresolvedAlarmError);
    expect(() => sortAlarmsAsserted(broken)).toThrow(/Rogue alarm/);
  });

  it('every rendered alarm links to its runbook', () => {
    render(<AlarmList alarms={ALARMS} />);
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(3);
    for (const link of links) expect(link).toHaveAttribute('href');
  });
});

describe('AC-6 — all-clear renders per tile, not an empty page', () => {
  it('an absent alarm feed renders absent-by-design, not a blank region', () => {
    render(<AlarmList alarms={null} />);
    expect(screen.getByText(/Nenhuma rota expõe/)).toBeInTheDocument();
  });

  it('an empty (all-clear) alarm list is distinct from an absent feed', () => {
    render(<AlarmList alarms={[]} />);
    expect(screen.getByText('Nenhum alarme ativo')).toBeInTheDocument();
  });

  it('provider health strip renders absent-by-design when no snapshot has loaded', () => {
    render(<ProviderHealthStrip snapshots={[]} />);
    expect(screen.getByText('Nenhum snapshot de provedor disponível')).toBeInTheDocument();
  });

  it('every pressure gauge renders its own absent-by-design tile, labelled a review trigger', () => {
    render(<PressureGaugeRow />);
    expect(screen.getAllByText(/gatilho de revisão/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/NFR-06/)).toBeInTheDocument();
    expect(screen.getByText(/NFR-07/)).toBeInTheDocument();
    expect(screen.getByText(/NFR-08/)).toBeInTheDocument();
    expect(screen.getByText(/NFR-09/)).toBeInTheDocument();
  });
});

describe('AC-4 — the twelve-gate register renders owner, blocked capability and the Rules-4 semantics', () => {
  it('renders all twelve gates as open with owner and blocked capability', () => {
    render(<GateRegisterTable />);
    const rows = screen.getAllByRole('row');
    // 12 data rows + 1 header row.
    expect(rows).toHaveLength(13);
    expect(screen.getByText('GATE-COST01')).toBeInTheDocument();
    expect(screen.getAllByText('Aberto')).toHaveLength(12);
    expect(screen.getByText(/nunca uma fase/)).toBeInTheDocument();
  });
});
