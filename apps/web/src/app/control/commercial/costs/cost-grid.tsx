'use client';

import {
  AppendOnlyNotice, ProviderCostRow, aggregateCosts, exportCostEntriesToCsv, translate, type ProviderCostEntry,
} from '@vyra/ui';

function formatMicros(amountMicros: string, currency: string): string {
  return `${(Number(amountMicros) / 1_000_000).toFixed(2)} ${currency}`;
}

function download(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * P23.07 — the provider cost grid (§33.6). AC-6 — append-only, same rules
 * as `P23.06` AC-2 (no edit/delete affordance — `AppendOnlyNotice` states it,
 * `assertNoEditOrDeleteAffordance` proves it, `packages/ui/test/cost.dom.
 * test.tsx` and `apps/web/test/accessibility.dom.test.tsx` exercise it).
 */
export function CostGrid({ entries }: { entries: readonly ProviderCostEntry[] }) {
  const knownEntries = entries.filter((e): e is ProviderCostEntry & { amountMicros: string } => e.amountMicros !== null);
  const byCurrency = new Map<string, ProviderCostEntry[]>();
  for (const entry of knownEntries) {
    byCurrency.set(entry.currency, [...(byCurrency.get(entry.currency) ?? []), entry]);
  }

  return (
    <div>
      <AppendOnlyNotice />
      <p className="vyra-type-body-sm">{translate('controlCosts.twoLedgersNote')}</p>

      {[...byCurrency.entries()].map(([currency, rows]) => {
        const aggregate = aggregateCosts(rows);
        return (
          <div key={currency} className="vyra-cost-aggregate">
            <p className="vyra-type-heading-md">
              {translate('controlCosts.aggregateLabel', undefined, {
                amount: (Number(aggregate.totalMicros) / 1_000_000).toFixed(2),
                currency,
              })}
            </p>
            {aggregate.hasEstimated && (
              <p className="vyra-type-body-sm" data-estimated-share="true">
                {translate('controlCosts.aggregateEstimatedShare', undefined, {
                  amount: (Number(aggregate.estimatedMicros) / 1_000_000).toFixed(2),
                  currency,
                })}
              </p>
            )}
          </div>
        );
      })}
      {entries.some((e) => e.amountMicros === null) && (
        <p className="vyra-type-body-sm">
          {translate('controlCosts.aggregateUnavailable', undefined, { count: entries.filter((e) => e.amountMicros === null).length })}
        </p>
      )}

      {entries.length === 0 ? (
        <p className="vyra-type-body-md">{translate('controlCosts.empty')}</p>
      ) : (
        <div className="vyra-table-scroll">
          <table className="vyra-cost-table">
            <thead>
              <tr>
                <th scope="col">{translate('controlCosts.title')}</th>
                <th scope="col" />
                <th scope="col" />
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <ProviderCostRow
                  key={entry.id}
                  entry={entry}
                  formatted={entry.amountMicros !== null ? formatMicros(entry.amountMicros, entry.currency) : '—'}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <button
        type="button"
        className="vyra-button vyra-button-secondary"
        onClick={() => download('provider-costs.csv', exportCostEntriesToCsv(entries))}
      >
        {translate('controlCosts.exportButton')}
      </button>
    </div>
  );
}
