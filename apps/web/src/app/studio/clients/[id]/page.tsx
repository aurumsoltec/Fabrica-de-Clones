import { cookies } from 'next/headers';
import { Card, StatusChip, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — `GET /studio/tenants` is `ADMIN, OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-client` entry). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'] };

interface StudioTenantView {
  id: string;
  name: string;
  slug: string;
  status: string;
}

interface StudioContentItemView {
  id: string;
  state: string;
  updatedAt: string;
}

/**
 * P15.15 — client detail. No `GET /studio/tenants/{id}` route exists
 * (`api-contracts.md` §4 only lists the collection endpoint) — the target
 * tenant is found by filtering `GET /studio/tenants`'s full list, then its
 * recent activity is read from `GET /studio/content-items?tenantId=`.
 */
export default async function StudioClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let tenant: StudioTenantView | null = null;
  let items: StudioContentItemView[] = [];
  let loadError: string | null = null;
  try {
    const [tenantsResult, itemsResult] = await Promise.all([
      apiCall<{ data: StudioTenantView[] }>('GET', '/studio/tenants', { cookieHeader: cookieHdr }),
      apiCall<{ data: StudioContentItemView[] }>('GET', `/studio/content-items?tenantId=${id}&limit=20`, {
        cookieHeader: cookieHdr,
      }),
    ]);
    tenant = tenantsResult.body.data.find((t) => t.id === id) ?? null;
    items = itemsResult.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('studioClientDetail.loadErrorTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  if (!tenant) {
    return (
      <Card variant="panel" title={translate('studioClientDetail.notFoundTitle')}>
        <p className="vyra-type-body-md">{translate('studioClientDetail.notFound')}</p>
      </Card>
    );
  }

  return (
    <div>
      <Card variant="object" title={tenant.name} eyebrow={tenant.slug}>
        <p className="vyra-type-body-sm">{translate('studioClientDetail.statusLabel')}: {tenant.status}</p>
      </Card>
      <Card variant="panel" title={translate('studioClientDetail.activityTitle')}>
        {items.length === 0 ? (
          <p className="vyra-type-body-md">{translate('studioClientDetail.noActivity')}</p>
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
    </div>
  );
}
