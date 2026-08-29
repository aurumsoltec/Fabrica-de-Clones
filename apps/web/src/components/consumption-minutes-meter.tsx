'use client';

import { translate } from '@vyra/ui';
import { Meter } from '@vyra/ui/charts';

/**
 * `<Meter>`'s `valueFormatter` is a function prop — it can never cross the
 * Server/Client Component boundary (React RSC: "Functions cannot be passed
 * directly to Client Components"). Both call sites that need the seconds
 * -> minutes formatting (`portal/dashboard/regions/consumption-meter.tsx`,
 * `portal/account/plan/page.tsx`) are `async` Server Components fetching
 * from `apiCall`, so the formatter has to be built here, client-side,
 * from plain serializable number props — never passed in as a closure.
 */
export function ConsumptionMinutesMeter({
  value,
  target,
  max,
}: {
  value: number;
  target: number;
  max: number;
}) {
  return (
    <Meter
      label={translate('dashboard.consumptionMeterLabel')}
      value={value}
      target={target}
      max={max}
      valueFormatter={(seconds) => translate('dashboard.consumptionMinutes', undefined, { minutes: Math.floor(seconds / 60) })}
    />
  );
}
