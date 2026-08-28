import { cookies } from 'next/headers';
import { Card, StatusChip, Banner, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * Portal dashboard (P15.04) — real data binding, not a placeholder.
 *
 * Two of FR-P01's three named elements (pipeline state, recent performance
 * via the Twin/pipeline reads here) are real `apps/api` calls:
 * `GET /digital-twin/status` and `GET /content-items`. Renders `state`/
 * `status` only through the P18 status vocabulary — never
 * `currentRenderJobId`/`mediaAssetId`/`engine`, which are provider/job-shaped
 * values the Product Experience forbids in Portal.
 *
 * AC-1's third element, consumption (`GET /usage/current-cycle`), is not
 * bound: the route is contracted (api-contracts.md §3.5) but no controller
 * implements it anywhere in `apps/api` on this branch. Disclosed below
 * rather than silently dropped.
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
  let loadError: string | null = null;

  try {
    const [itemsResult, twinResult] = await Promise.all([
      apiCall<{ data: ContentItemView[]; nextCursor: string | null }>('GET', '/content-items?limit=10', {
        cookieHeader: cookieHdr,
      }),
      apiCall<TwinStatus>('GET', '/digital-twin/status', { cookieHeader: cookieHdr }),
    ]);
    items = itemsResult.body.data;
    twin = twinResult.body.twin;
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
      <Banner scope="region" tone="neutral" message={translate('dashboard.consumptionUnavailable')} />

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
