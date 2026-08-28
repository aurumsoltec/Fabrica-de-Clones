import { translate } from '../i18n/strings';

/**
 * `control-costs` — P23.07 (§29.4, §33.6, FR-C05, ADR-0025, RISK-14, GATE-COST01).
 *
 * The one rule every piece of this file enforces: an **estimated** cost is
 * never presented as a fact, and a set mixing estimated and reported values
 * never collapses into one unqualified number.
 */

export type CostSource = 'provider_api' | 'estimated' | 'manual';

export interface ProviderCostEntry {
  readonly id: string;
  readonly tenantId: string | null;
  readonly provider: string;
  readonly costType: string;
  /** Integer micros as a string (never a float — bigint does not survive JSON), `null` when genuinely unavailable. */
  readonly amountMicros: string | null;
  readonly currency: string;
  readonly source: CostSource;
  readonly costUnavailableReason: string | null;
  readonly recordedAt: string;
}

/** AC-2 — `estimated` gets the dashed-underline + chip treatment in every view; `provider_api`/`manual` render plainly (both are measured/explicit, never a guess). */
export function EstimatedValueChip({ entry, formatted }: { entry: Pick<ProviderCostEntry, 'source' | 'amountMicros' | 'costUnavailableReason'>; formatted: string }) {
  if (entry.amountMicros === null) {
    return (
      <span className="vyra-type-body-sm" data-cost-unavailable="true">
        {translate('controlCosts.unavailable', undefined, { reason: entry.costUnavailableReason ?? '' })}
      </span>
    );
  }
  if (entry.source === 'estimated') {
    return (
      <span className="vyra-type-body-md" data-estimated="true" data-underline="dashed">
        {formatted}
        <span className="vyra-type-label-sm" data-chip="estimated">{translate('controlCosts.estimatedChip')}</span>
      </span>
    );
  }
  return <span className="vyra-type-body-md" data-estimated="false">{formatted}</span>;
}

export interface CostAggregate {
  readonly totalMicros: bigint;
  readonly currency: string | null;
  readonly hasEstimated: boolean;
  readonly estimatedMicros: bigint;
  readonly unavailableCount: number;
}

/**
 * AC-3 — never an unqualified single number: the aggregate always carries
 * `hasEstimated` and the estimated share alongside the total, so a caller
 * cannot render `totalMicros` without also being handed what fraction of it
 * is a guess. Entries in different currencies are refused (never silently
 * summed) — the caller must pre-filter to one currency.
 */
export function aggregateCosts(entries: readonly ProviderCostEntry[]): CostAggregate {
  let totalMicros = 0n;
  let estimatedMicros = 0n;
  let hasEstimated = false;
  let unavailableCount = 0;
  let currency: string | null = null;

  for (const entry of entries) {
    if (entry.amountMicros === null) {
      unavailableCount += 1;
      continue;
    }
    if (currency === null) currency = entry.currency;
    else if (currency !== entry.currency) {
      throw new Error(
        `aggregateCosts: mixed currencies (${currency} and ${entry.currency}) — pre-filter to one currency before aggregating (ADR-0025).`,
      );
    }
    const amount = BigInt(entry.amountMicros);
    totalMicros += amount;
    if (entry.source === 'estimated') {
      hasEstimated = true;
      estimatedMicros += amount;
    }
  }

  return { totalMicros, currency, hasEstimated, estimatedMicros, unavailableCount };
}

/** AC-6 — export preserves the estimated/reported distinction: `source` is always a column, never dropped. */
export function exportCostEntriesToCsv(entries: readonly ProviderCostEntry[]): string {
  const header = 'id,provider,costType,amountMicros,currency,source,costUnavailableReason,recordedAt';
  const rows = entries.map((e) =>
    [e.id, e.provider, e.costType, e.amountMicros ?? '', e.currency, e.source, e.costUnavailableReason ?? '', e.recordedAt]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(','),
  );
  return [header, ...rows].join('\n');
}

/** AE3/EX-P23-02 — a provider with no cost field states the absence per provider, never a fabricated zero. */
export function ProviderCostRow({ entry, formatted }: { entry: ProviderCostEntry; formatted: string }) {
  return (
    <tr>
      <td>{entry.provider}</td>
      <td>{entry.costType}</td>
      <td><EstimatedValueChip entry={entry} formatted={formatted} /></td>
      <td data-mono="true">{entry.source}</td>
    </tr>
  );
}
