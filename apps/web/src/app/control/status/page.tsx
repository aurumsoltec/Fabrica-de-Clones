import { cookies } from 'next/headers';
import {
  AlarmList, Card, GateRegisterTable, PressureGaugeRow, ProviderHealthStrip, translate,
  type ProviderHealthSnapshot,
} from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

/**
 * P23.02 — `control-status`, `L-dashboard` (§33.1): four rows in order —
 * active alarms, provider health + queue pressure, NFR review triggers, the
 * launch gate register. Row 2 is the only one bound to a real read
 * (`GET /control/provider-health`, `P15.18`/`P16.05` — a polled snapshot, no
 * synchronous provider call, FF-16). Rows 1 and 3 have no contracted read
 * route at all (see `packages/ui/src/control/status-board.tsx`'s header
 * comment) and render `absent-by-design`, honestly, rather than a fabricated
 * feed — AC-6 is exactly that this is a state, not an empty page.
 */
export default async function ControlStatusPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let snapshots: ProviderHealthSnapshot[] = [];
  let providerLoadError: string | null = null;
  try {
    const result = await apiCall<{ data: ProviderHealthSnapshot[] }>('GET', '/control/provider-health', {
      cookieHeader: cookieHdr,
    });
    snapshots = result.body.data;
  } catch (err) {
    providerLoadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <div className="vyra-status-board">
      <Card variant="panel" title={translate('controlStatus.alarmsRow')}>
        <AlarmList alarms={null} />
      </Card>
      <Card variant="panel" title={translate('controlStatus.providersRow')}>
        {providerLoadError ? (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(providerLoadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(providerLoadError)?.nextAction}</p>
          </div>
        ) : (
          <ProviderHealthStrip snapshots={snapshots} />
        )}
      </Card>
      <Card variant="panel" title={translate('controlStatus.pressureRow')}>
        <PressureGaugeRow />
      </Card>
      <Card variant="panel" title={translate('controlStatus.gateRegisterRow')}>
        <GateRegisterTable />
      </Card>
    </div>
  );
}
