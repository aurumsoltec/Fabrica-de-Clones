import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  EstimatedValueChip, ProviderCostRow, aggregateCosts, exportCostEntriesToCsv, type ProviderCostEntry,
} from '../src/index';

/** P23.07 — cost and contribution with the estimated-value distinction (RISK-14, GATE-COST01, ADR-0025). */

const ENTRIES: ProviderCostEntry[] = [
  { id: 'c-1', tenantId: 't-1', provider: 'heygen', costType: 'video_render', amountMicros: '1000000', currency: 'USD', source: 'provider_api', costUnavailableReason: null, recordedAt: '2026-01-01T00:00:00Z' },
  { id: 'c-2', tenantId: 't-1', provider: 'elevenlabs', costType: 'voice_synthesis', amountMicros: '500000', currency: 'USD', source: 'estimated', costUnavailableReason: null, recordedAt: '2026-01-01T00:00:00Z' },
  { id: 'c-3', tenantId: null, provider: 'aws', costType: 'storage', amountMicros: null, currency: 'USD', source: 'estimated', costUnavailableReason: 'no per-tenant allocation yet', recordedAt: '2026-01-01T00:00:00Z' },
];

describe('AE3/EX-P23-02/AC-2 — an estimated cost is visually distinct in every view', () => {
  it('an estimated entry carries the dashed-underline + chip treatment', () => {
    render(<EstimatedValueChip entry={ENTRIES[1]!} formatted="$0.50" />);
    expect(screen.getByText('$0.50')).toHaveAttribute('data-estimated', 'true');
    expect(screen.getByText('estimado')).toBeInTheDocument();
  });

  it('a provider_api (reported) entry never carries the estimated chip', () => {
    render(<EstimatedValueChip entry={ENTRIES[0]!} formatted="$1.00" />);
    expect(screen.getByText('$1.00')).toHaveAttribute('data-estimated', 'false');
    expect(screen.queryByText('estimado')).not.toBeInTheDocument();
  });

  it('AC-4 — a provider with no cost field states the absence, never a fabricated zero', () => {
    render(<EstimatedValueChip entry={ENTRIES[2]!} formatted="—" />);
    expect(screen.getByText(/Indisponível: no per-tenant allocation yet/)).toBeInTheDocument();
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
  });
});

describe('AC-3 — a mixed set never aggregates into an unqualified number', () => {
  it('the aggregate always states whether and how much is estimated', () => {
    const result = aggregateCosts(ENTRIES);
    expect(result.totalMicros).toBe(1_500_000n);
    expect(result.hasEstimated).toBe(true);
    expect(result.estimatedMicros).toBe(500_000n);
    expect(result.unavailableCount).toBe(1);
  });

  it('an all-reported set states hasEstimated: false, never silently omitting the qualifier', () => {
    const result = aggregateCosts([ENTRIES[0]!]);
    expect(result.hasEstimated).toBe(false);
    expect(result.estimatedMicros).toBe(0n);
  });

  it('refuses to silently sum mixed currencies', () => {
    const mixed: ProviderCostEntry[] = [ENTRIES[0]!, { ...ENTRIES[1]!, currency: 'BRL' }];
    expect(() => aggregateCosts(mixed)).toThrow(/mixed currencies/);
  });
});

describe('AC-6 — export preserves the estimated/reported distinction', () => {
  it('every row carries its source column', () => {
    const csv = exportCostEntriesToCsv(ENTRIES);
    const lines = csv.split('\n');
    expect(lines[0]).toContain('source');
    expect(lines[2]).toContain('"estimated"');
    expect(lines[1]).toContain('"provider_api"');
  });
});

describe('render — the cost grid row', () => {
  it('renders provider, cost type, value and source together', () => {
    render(
      <table>
        <tbody>
          <ProviderCostRow entry={ENTRIES[0]!} formatted="$1.00" />
        </tbody>
      </table>,
    );
    expect(screen.getByText('heygen')).toBeInTheDocument();
    expect(screen.getByText('provider_api')).toBeInTheDocument();
  });
});
