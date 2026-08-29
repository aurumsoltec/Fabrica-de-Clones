import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../../lib/api';
import { errorPresentation } from '../../../../../lib/error-presentation';
import type { TenantRow } from '../tenants-grid';
import { TenantDetailTabs, type TenantAuditRow, type TenantIntegrationRow } from './tenant-detail-tabs';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

interface AuditRecordViewLite {
  id: string;
  actorUserId: string | null;
  action: string;
  subjectType: string;
  subjectId: string;
  occurredAt: string;
  correlationId: string | null;
}

/**
 * P23.03 — tenant detail (`L-object`, §33.2). `api-contracts.md` §5 has no
 * `GET /control/tenants/{id}` single-object read — the list route is the
 * only one, so this locates the tenant within it, the same constraint
 * `control/commercial/plans`'s own comment already documents for
 * subscriptions. `GET /control/audit` filters only by `subjectType` and
 * `actorId` server-side (no `subjectId`/tenant filter exists) — this fetches
 * `subjectType=tenant` and narrows to this tenant's own id client-side over
 * whatever page was returned; a tenant with audit history beyond the first
 * page's cursor is a real, disclosed limit of the current contract, not
 * this screen's choice.
 */
export default async function ControlTenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let tenant: TenantRow | null = null;
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: TenantRow[] }>('GET', '/control/tenants?limit=100', { cookieHeader: cookieHdr });
    tenant = result.body.data.find((t) => t.id === id) ?? null;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  let integrationRows: TenantIntegrationRow[] | null = null;
  try {
    const result = await apiCall<{ platform: unknown[]; tenantSocialConnections: TenantIntegrationRow[] | null }>(
      'GET',
      `/control/integrations?tenantId=${id}`,
      { cookieHeader: cookieHdr },
    );
    integrationRows = result.body.tenantSocialConnections;
  } catch {
    integrationRows = null;
  }

  let auditRows: TenantAuditRow[] | null = null;
  try {
    const result = await apiCall<{ data: AuditRecordViewLite[] }>('GET', '/control/audit?subjectType=tenant&limit=100', {
      cookieHeader: cookieHdr,
    });
    auditRows = result.body.data.filter((r) => r.subjectId === id);
  } catch {
    auditRows = null;
  }

  if (loadError || !tenant) {
    const presentation = errorPresentation(loadError ?? 'not_found');
    return (
      <Card variant="panel" title={translate('controlTenants.title')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  return (
    <Card variant="object" title={tenant.name}>
      <TenantDetailTabs tenant={tenant} auditRows={auditRows} integrationRows={integrationRows} />
    </Card>
  );
}
