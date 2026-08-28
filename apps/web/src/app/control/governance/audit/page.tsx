import { cookies } from 'next/headers';
import { Card, TextInput, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — `control-audit` is `SUPER_ADMIN`-only (`packages/ui/src/shell/route-manifest.ts`'s narrower `CONTROL_IA` entry). */
export const routeGuard = { access: 'authenticated', roles: ['SUPER_ADMIN'] };

interface AuditRecordView {
  id: string;
  tenantId: string | null;
  actorUserId: string | null;
  actorType: string;
  action: string;
  subjectType: string;
  subjectId: string;
  occurredAt: string;
  correlationId: string | null;
  metadata: Record<string, unknown>;
}

/**
 * P15.18 — the audit trail, binding `GET /control/audit?subjectType=&
 * actorId=` (`api-contracts.md` §5), read-only.
 *
 * AC-4 — `metadata` is rendered raw: every mutation that writes an audit
 * record here shapes its own `{before, after}` (`control-admin.controller.
 * ts`'s `tenant_status_changed`, `control.controller.ts`'s `role_changed`),
 * so this is the "before and after" the AC names, without this screen
 * inventing a second schema for it. `audit_record` has no `role` or `ip`
 * column at all (`0003_identity_and_audit.sql`) — a pre-existing gap this
 * screen cannot render around; correlation id is shown, and actor/subject
 * identify the "who"/"what" the schema does carry.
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

  let entries: AuditRecordView[] = [];
  let nextCursor: string | null = null;
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: AuditRecordView[]; nextCursor: string | null }>(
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
        <p className="vyra-type-body-md">{translate('controlAudit.empty')}</p>
      ) : (
        <ul className="vyra-audit-list">
          {entries.map((entry) => (
            <li key={entry.id} className="vyra-audit-row">
              <span className="vyra-type-body-sm">{new Date(entry.occurredAt).toLocaleString('pt-BR')}</span>
              <span className="vyra-type-body-md">{entry.action}</span>
              <span className="vyra-type-body-sm">{entry.subjectType}#{entry.subjectId}</span>
              <span className="vyra-type-body-sm">{entry.actorType}</span>
              {Object.keys(entry.metadata).length > 0 && (
                <span className="vyra-type-body-sm">{JSON.stringify(entry.metadata)}</span>
              )}
            </li>
          ))}
        </ul>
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
