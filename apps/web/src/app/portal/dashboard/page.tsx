import { cookies } from 'next/headers';
import { Card, StatusChip, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * Portal dashboard (P15.04) — real data binding, all three FR-P01 elements.
 * `GET /content-items` (pipeline state), `GET /digital-twin/status` (recent
 * status), and `GET /usage/current-cycle` (consumption, AC-2 — the ledger
 * fold, never a mutable counter). AC-3/AC-4 — no provider call, no client-
 * supplied `tenantId`: every read here derives tenancy server-side from the
 * session, same as every other Portal route. Renders `state`/`status` only
 * through the P18 status vocabulary — never `currentRenderJobId`/
 * `mediaAssetId`/`engine`, which are provider/job-shaped values the Product
 * Experience forbids in Portal.
 */

interface ContentItemView {
  id: string;
  state: string;
  blockedReasonCode: string | null;
  stateEnteredAt: string;
  updatedAt: string;
}

interface TwinStatus {
  twin: { status: string; engine: string | null } | null;
  voice: { status: string } | null;
}

interface UsageCycleResponse {
  cycleId: string | null;
  entitlementSeconds: number | null;
  remainingSeconds: number | null;
}

async function cookieHeader(): Promise<string> {
  const jar = await cookies();
  return jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

export default async function PortalDashboardPage() {
  const cookieHdr = await cookieHeader();

  let items: ContentItemView[] = [];
  let twin: TwinStatus['twin'] = null;
  let cycle: UsageCycleResponse | null = null;
  let loadError: string | null = null;

  try {
    const [itemsResult, twinResult, cycleResult] = await Promise.all([
      apiCall<{ data: ContentItemView[]; nextCursor: string | null }>('GET', '/content-items?limit=10', {
        cookieHeader: cookieHdr,
      }),
      apiCall<TwinStatus>('GET', '/digital-twin/status', { cookieHeader: cookieHdr }),
      apiCall<UsageCycleResponse>('GET', '/usage/current-cycle', { cookieHeader: cookieHdr }),
    ]);
    items = itemsResult.body.data;
    twin = twinResult.body.twin;
    cycle = cycleResult.body;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('dashboard.loadErrorTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  return (
    <div className="vyra-portal-dashboard">
      <Card variant="metric" title={translate('dashboard.consumptionTitle')}>
        {cycle?.cycleId ? (
          <p className="vyra-type-body-md">
            {translate('dashboard.consumptionValue', undefined, {
              remaining: cycle.remainingSeconds ?? 0,
              entitlement: cycle.entitlementSeconds ?? 0,
            })}
          </p>
        ) : (
          <p className="vyra-type-body-md">{translate('plan.noActiveCycle')}</p>
        )}
      </Card>

      <Card variant="metric" title={translate('dashboard.twinTitle')}>
        <StatusChip vocabulary="twin" state={twin?.status ?? 'absent'} />
      </Card>

      <Card
        variant="object"
        title={translate('dashboard.pipelineTitle')}
        eyebrow={translate('dashboard.itemCount', undefined, { count: items.length })}
      >
        {items.length === 0 ? (
          <p className="vyra-type-body-md">{translate('dashboard.pipelineEmpty')}</p>
        ) : (
          <ul className="vyra-dashboard-item-list">
            {items.map((item) => (
              <li key={item.id} className="vyra-dashboard-item-row">
                <StatusChip vocabulary="contentItem" state={item.state} />
                <span className="vyra-type-body-sm">
                  {new Date(item.updatedAt).toLocaleDateString('pt-BR', { dateStyle: 'medium' })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
