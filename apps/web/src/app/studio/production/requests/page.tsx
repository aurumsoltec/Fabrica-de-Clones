import { cookies } from 'next/headers';
import { Card, Select, StatusChip, translate, CONTENT_ITEM_STATES, CONTENT_ITEM_STATE } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope } from '../../../../lib/session';
import { RetryIngestionForm } from './retry-ingestion-form';

/** P15.22/FF-17 — `GET /studio/content-items` and T11c are `OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-requests` entry). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface StudioContentItemView {
  id: string;
  state: string;
  campaignId: string | null;
  updatedAt: string;
}

interface StudioContentRequestView {
  id: string;
  objective: string;
  channel: string;
  priority: string | null;
  desiredDate: string | null;
  createdAt: string;
}

/**
 * P22.09 AC-3 — request/briefing oversight (§32.4). The content-item view
 * of `T01`'s pipeline stage stays real (`GET /studio/content-items?
 * tenantId=&state=`); the briefing panel below is new (ADR-0037's `GET
 * /studio/content-requests?tenantId=`), the same objective/channel/
 * priority fields the Portal's own intake already shows.
 */
export default async function StudioRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; state?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const tenantId = resolveStudioTenantId(params.tenantId, await readStudioClientScope());

  const tenantOptions = await TenantOptions(cookieHdr);

  let items: StudioContentItemView[] = [];
  let requests: StudioContentRequestView[] = [];
  let loadError: string | null = null;
  if (tenantId) {
    const query = new URLSearchParams({ tenantId, state: params.state ?? CONTENT_ITEM_STATE.requested });
    try {
      const [itemsResult, requestsResult] = await Promise.all([
        apiCall<{ data: StudioContentItemView[] }>('GET', `/studio/content-items?${query.toString()}`, { cookieHeader: cookieHdr }),
        apiCall<{ data: StudioContentRequestView[] }>('GET', `/studio/content-requests?tenantId=${tenantId}&limit=20`, { cookieHeader: cookieHdr }),
      ]);
      items = itemsResult.body.data;
      requests = requestsResult.body.data;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }

  return (
    <div>
      <Card variant="object" title={translate('studioRequests.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TenantSelect options={tenantOptions} defaultValue={tenantId} />
          <Select
            name="state"
            label={translate('contentTracking.filterState')}
            defaultValue={params.state ?? CONTENT_ITEM_STATE.requested}
            options={CONTENT_ITEM_STATES.map((s) => ({ value: s, label: s }))}
          />
          <button type="submit" className="vyra-button vyra-button-secondary">
            {translate('contentTracking.applyFilter')}
          </button>
        </form>

        {loadError && (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        )}

        {!tenantId ? (
          <p className="vyra-type-body-md">{translate('studioRequests.selectTenant')}</p>
        ) : items.length === 0 ? (
          <p className="vyra-type-body-md">{translate('studioRequests.empty')}</p>
        ) : (
          <ul className="vyra-content-list">
            {items.map((item) => (
              <li key={item.id} className="vyra-content-row">
                <StatusChip vocabulary="contentItem" state={item.state} />
                <span className="vyra-type-body-sm">{new Date(item.updatedAt).toLocaleString('pt-BR')}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {tenantId && (
        <Card variant="panel" title={translate('studioRequests.briefingsTitle')}>
          {requests.length === 0 ? (
            <p className="vyra-type-body-md">{translate('studioRequests.noBriefings')}</p>
          ) : (
            <ul className="vyra-content-list">
              {requests.map((req) => (
                <li key={req.id} className="vyra-content-row">
                  <span className="vyra-type-body-md">{req.objective}</span>
                  <span className="vyra-type-body-sm">{req.channel}</span>
                  <span className="vyra-type-body-sm">{req.priority}</span>
                  <span className="vyra-type-body-sm">{new Date(req.createdAt).toLocaleDateString('pt-BR')}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Card variant="action" title={translate('studioRequests.retryIngestionTitle')}>
        <RetryIngestionForm />
      </Card>
    </div>
  );
}
