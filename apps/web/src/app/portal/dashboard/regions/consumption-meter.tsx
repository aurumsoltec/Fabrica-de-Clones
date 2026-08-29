import { cookies } from 'next/headers';
import { Card, EmptyState, Skeleton, translate } from '@vyra/ui';
import { Meter } from '@vyra/ui/charts';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/**
 * §31.3 row 3, 4-col — the consumption meter. AC-4 asks for reserved and
 * committed rendered *separately*, because a reservation is not a charge.
 *
 * `GET /usage/current-cycle` (`api-contracts.md` §3.5,
 * `portal-commercial.controller.ts`) already folds from the ledger — AC-4's
 * "not a cached total" half holds — but its response
 * (`{cycleId, entitlementSeconds, remainingSeconds, cycleStart, cycleEnd}`)
 * carries no reserved/committed split, and no Portal-facing route exposes
 * raw ledger entries (`usageLedgerEntryViewSchema`'s `entryType` is
 * `Control`-only, `GET /control/usage`). Splitting them here would mean
 * guessing from the pipeline's in-flight items — presenting an estimate as
 * a fact, which this product's own error-handling philosophy forbids
 * (§29.4: "an estimate is never presented as a fact"). This region renders
 * the one real number honestly instead of fabricating the split; the gap is
 * a contract-level one for a future story to close with a real API field.
 */

interface UsageCycleResponse {
  cycleId: string | null;
  entitlementSeconds: number | null;
  remainingSeconds: number | null;
}

const APPROACHING_THRESHOLD = 0.2; // AC-2 — configurable threshold, documented default (§31.12 pattern).

export async function ConsumptionMeter() {
  const jar = await cookies();
  const cookieHeader = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let cycle: UsageCycleResponse | null = null;
  let loadError: string | null = null;
  try {
    const result = await apiCall<UsageCycleResponse>('GET', '/usage/current-cycle', { cookieHeader });
    cycle = result.body;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="metric" title={translate('dashboard.consumptionTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  if (!cycle?.cycleId || cycle.entitlementSeconds === null || cycle.remainingSeconds === null) {
    return (
      <Card variant="metric" title={translate('dashboard.consumptionTitle')}>
        <EmptyState kind="absent-by-design" title={translate('dashboard.consumptionAbsentTitle')} body={translate('dashboard.consumptionAbsentBody')} />
      </Card>
    );
  }

  const used = cycle.entitlementSeconds - cycle.remainingSeconds;
  const ratio = cycle.entitlementSeconds > 0 ? cycle.remainingSeconds / cycle.entitlementSeconds : 0;
  const threshold: 'healthy' | 'approaching' | 'exhausted' =
    cycle.remainingSeconds <= 0 ? 'exhausted' : ratio <= APPROACHING_THRESHOLD ? 'approaching' : 'healthy';

  return (
    <Card variant="metric" title={translate('dashboard.consumptionTitle')}>
      <Meter
        label={translate('dashboard.consumptionMeterLabel')}
        value={used}
        target={cycle.entitlementSeconds}
        max={cycle.entitlementSeconds}
        valueFormatter={(seconds) => translate('dashboard.consumptionMinutes', undefined, { minutes: Math.floor(seconds / 60) })}
      />
      <p className="vyra-type-body-sm" data-threshold={threshold}>
        {threshold === 'exhausted' && translate('dashboard.consumptionExhausted')}
        {threshold === 'approaching' && translate('dashboard.consumptionApproaching')}
        {threshold === 'healthy' && translate('dashboard.consumptionHealthy')}
      </p>
    </Card>
  );
}

export function ConsumptionMeterSkeleton() {
  return (
    <Skeleton loading>
      <div data-skeleton-region="consumption">
        <Card variant="metric" title={translate('dashboard.consumptionTitle')}>
          <div className="vyra-skeleton-row" />
        </Card>
      </div>
    </Skeleton>
  );
}
