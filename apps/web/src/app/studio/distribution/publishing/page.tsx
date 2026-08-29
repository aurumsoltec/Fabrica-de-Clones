import { cookies } from 'next/headers';
import { Card, StatusChip, translate, type StringKey } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope } from '../../../../lib/session';
import { isSelfOnlyRestricted } from '../../../../lib/publishing-gates';
import { PublicationRowActions } from './publication-row-actions';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

interface CalendarEntry {
  id: string;
  contentItemId: string;
  channelId: string;
  platform: string;
  campaignId: string | null;
  scheduledFor: string;
  status: 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled';
  mode: string;
  externalPostId: string | null;
  lastErrorClass: string | null;
  tenantId?: string;
}

interface SocialConnectionView {
  id: string;
  platform: string;
  status: string;
  tokenExpiresAt: string | null;
}

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const to = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}

const LANES = ['scheduled', 'publishing', 'published', 'failed'] as const;

const LANE_LABEL_KEY: Record<(typeof LANES)[number], StringKey> = {
  scheduled: 'publishingBoard.laneScheduled',
  publishing: 'publishingBoard.lanePublishing',
  published: 'publishingBoard.lanePublished',
  failed: 'publishingBoard.laneFailed',
};

/**
 * P22.07 — the publishing board (§32.13). Reuses `GET /studio/calendar`
 * (ADR-0036/0037) — the four lanes are exactly `scheduled_publication.
 * status`; no separate `/studio/publications` route exists (see ADR-0037).
 * Cross-tenant by default (`tenantId` omitted), scoping down through the
 * shared client-scope selector — never per-screen tenant lookup.
 *
 * FF-10 — no token value ever renders below: `SocialConnectionView` (the
 * same shape `GET /social-connections` returns) carries only status and
 * expiry, never a token.
 */
export default async function StudioPublishingPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; from?: string; to?: string }>;
}) {
  const params = await searchParams;
  const { from, to } = { ...defaultRange(), ...params };
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const tenantId = resolveStudioTenantId(params.tenantId, await readStudioClientScope());
  const tenantOptions = await TenantOptions(cookieHdr);

  let entries: CalendarEntry[] = [];
  let connections: SocialConnectionView[] = [];
  let loadError: string | null = null;
  try {
    const query = new URLSearchParams({ from, to });
    if (tenantId) query.set('tenantId', tenantId);
    const result = await apiCall<{ data: CalendarEntry[] }>('GET', `/studio/calendar?${query.toString()}`, { cookieHeader: cookieHdr });
    entries = result.body.data;
    if (tenantId) {
      const connResult = await apiCall<{ data: SocialConnectionView[] }>(
        'GET', `/studio/social-connections?tenantId=${tenantId}`, { cookieHeader: cookieHdr },
      );
      connections = connResult.body.data;
    }
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <div>
      <Card variant="object" title={translate('studioPublishing.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TenantSelect options={tenantOptions} defaultValue={tenantId} />
          <input type="hidden" name="from" value={from} />
          <input type="hidden" name="to" value={to} />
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

        {/* Connection health strip (AC-1, AC-6, AC-7) — only meaningful once a client is scoped. */}
        {tenantId && (
          <section aria-label={translate('publishingBoard.connectionHealthLabel')}>
            <h3 className="vyra-type-heading-sm">{translate('publishingBoard.connectionHealthLabel')}</h3>
            {connections.length === 0 ? (
              <p className="vyra-type-body-sm">{translate('publishingBoard.noConnections')}</p>
            ) : (
              <ul className="vyra-connection-health-list">
                {connections.map((c) => (
                  <li key={c.id} className="vyra-connection-health-row">
                    <span className="vyra-type-body-md">{c.platform}</span>
                    <span className="vyra-type-mono-sm">{c.status}</span>
                    {c.tokenExpiresAt && (
                      <span className="vyra-type-body-sm">
                        {translate('publishingBoard.expiresLabel', undefined, { date: new Date(c.tokenExpiresAt).toLocaleDateString('pt-BR') })}
                      </span>
                    )}
                    {(c.status === 'invalid' || c.status === 'expiring' || c.status === 'revoked') && (
                      <span className="vyra-type-body-sm">{translate('publishingBoard.reconnectHint')}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {!tenantId && <p className="vyra-type-body-sm">{translate('publishingBoard.crossTenantNote')}</p>}

        {entries.length === 0 ? (
          <p className="vyra-type-body-md">{translate('studioPublishing.empty')}</p>
        ) : (
          LANES.map((lane) => {
            const laneEntries = entries.filter((e) => e.status === lane);
            if (laneEntries.length === 0) return null;
            return (
              <section key={lane} aria-label={translate(LANE_LABEL_KEY[lane])}>
                <h3 className="vyra-type-heading-sm">{translate(LANE_LABEL_KEY[lane])}</h3>
                <ul className="vyra-publishing-lane-list">
                  {laneEntries.map((entry) => (
                    <li key={entry.id} className="vyra-publishing-row">
                      <StatusChip vocabulary="publication" state={entry.status} />
                      <span className="vyra-type-body-md">{entry.platform}</span>
                      {entry.tenantId && <span className="vyra-type-body-sm">{entry.tenantId}</span>}
                      <span className="vyra-type-body-sm">{new Date(entry.scheduledFor).toLocaleString('pt-BR')}</span>
                      {isSelfOnlyRestricted(entry.platform) && (
                        <span className="vyra-type-body-sm vyra-tone-warning">{translate('publishingBoard.gateTt01Restriction')}</span>
                      )}
                      {entry.status === 'failed' && entry.lastErrorClass && (
                        <span className="vyra-type-body-sm">{translate('publishingBoard.errorClassLabel', undefined, { errorClass: entry.lastErrorClass })}</span>
                      )}
                      {entry.status === 'published' && entry.externalPostId && (
                        <a className="vyra-type-body-sm" href={`https://www.${entry.platform}.com`} target="_blank" rel="noreferrer">
                          {translate('publishingBoard.viewPost')}
                        </a>
                      )}
                      {tenantId && (
                        <PublicationRowActions tenantId={tenantId} publicationId={entry.id} status={entry.status} platform={entry.platform} />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </Card>
    </div>
  );
}
