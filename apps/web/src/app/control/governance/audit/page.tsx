import { cookies } from 'next/headers';
import { Card, EmptyState, TextInput, translate, type AuditRecordRow } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { AuditGrid } from './audit-grid';

/** P15.22/FF-17 — `control-audit` is `SUPER_ADMIN`-only (`packages/ui/src/shell/route-manifest.ts`'s narrower `CONTROL_IA` entry). */
export const routeGuard = { access: 'authenticated', roles: ['SUPER_ADMIN'] };

/**
 * P23.09 — the audit explorer (§33.9, FR-C07, ADR-0024, FF-11, FF-20).
 * Server-supported filters are `subjectType`/`actorId`/`cursor`
 * (`api-contracts.md` §5); `AuditGrid` adds action/tenant/correlation-id/
 * date-range as client-side filters over the loaded page (disclosed, not
 * silently narrower than it looks).
 */
export default async function ControlAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ subjectType?: string; actorId?: string; cursor?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const query = new URLSearchParams();
  if (params.subjectType) query.set('subjectType', params.subjectType);
  if (params.actorId) query.set('actorId', params.actorId);
  if (params.cursor) query.set('cursor', params.cursor);

  let entries: AuditRecordRow[] = [];
  let nextCursor: string | null = null;
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: AuditRecordRow[]; nextCursor: string | null }>(
      'GET',
      `/control/audit?${query.toString()}`,
      { cookieHeader: cookieHdr },
    );
    entries = result.body.data;
    nextCursor = result.body.nextCursor;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <Card variant="object" title={translate('controlAudit.title')}>
      <form method="get" className="vyra-content-filter-form">
        <TextInput name="subjectType" label={translate('controlAudit.subjectTypeLabel')} defaultValue={params.subjectType ?? ''} />
        <TextInput name="actorId" label={translate('controlAudit.actorIdLabel')} defaultValue={params.actorId ?? ''} />
        <button type="submit" className="vyra-button vyra-button-secondary">
          {translate('contentTracking.applyFilter')}
        </button>
      </form>

      {loadError ? (
        <div>
          <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
          <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
        </div>
      ) : entries.length === 0 ? (
        <EmptyState kind="first-run" title={translate('controlAudit.empty')} body={translate('controlAudit.serverFilterNote')} primaryAction={null} />
      ) : (
        <AuditGrid entries={entries} />
      )}

      {nextCursor && (
        <a
          href={`/control/governance/audit?${new URLSearchParams({
            ...(params.subjectType ? { subjectType: params.subjectType } : {}),
            ...(params.actorId ? { actorId: params.actorId } : {}),
            cursor: nextCursor,
          }).toString()}`}
        >
          {translate('table.loadMore')}
        </a>
      )}
    </Card>
  );
}
