import { cookies } from 'next/headers';
import { Card, StatusChip, Banner, translate } from '@vyra/ui';
import type { ConsentStatus, StudioIdentityVersion, AuditRecordView } from '@vyra/contracts';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { IdentityVersionTimeline } from '../../../../components/identity-version-timeline';
import { SetAsScopeButton } from '../set-as-scope-button';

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

interface StudioDigitalTwinView {
  id: string;
  status: string;
}

interface StudioVoiceCloneView {
  id: string;
  status: string;
  verificationState: string | null;
}

const TABS = ['overview', 'configuration', 'identity', 'knowledge', 'content', 'audit'] as const;
type Tab = (typeof TABS)[number];

function isTab(value: string | undefined): value is Tab {
  return (TABS as readonly string[]).includes(value ?? '');
}

/**
 * P22.09 AC-1 — client detail (§32.3) tabbed as Overview / Configuration /
 * Identity / Knowledge / Content / Audit, a `Set as scope` action, driven
 * by a plain `?tab=` query param (no `Tabs` primitive exists in `@vyra/ui`;
 * this is composition-layer routing, the same "plain markup, not a new
 * primitive" precedent `data-layout="L-workspace"` and
 * `StudioDegradedProvider` already established this epic — NG4).
 *
 * AC-2 — consent state now reads `GET /studio/consents?tenantId=`: the
 * client header (shown on every tab) states whether *any* identity owner
 * for this tenant has an active consent row. Actually disabling every
 * generation action on the specific tab that reads a specific owner's
 * consent (twin/voice provisioning) is wired at that owner's own screen.
 *
 * Configuration is disclosed, not built: `database-schema.md` §3.2's own
 * `client(profile jsonb, positioning jsonb, prohibited_topics text[])` has
 * no migration creating the table and no service/route anywhere in the
 * codebase — a brand-configuration domain this pass has no authority to
 * invent (its internal shape is an undecided product question, not a
 * missing Studio wire).
 */
export default async function StudioClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const rawTab = (await searchParams).tab;
  const tab: Tab = isTab(rawTab) ? rawTab : 'overview';
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let tenant: StudioTenantView | null = null;
  let consents: ConsentStatus[] = [];
  let items: StudioContentItemView[] = [];
  let twins: StudioDigitalTwinView[] = [];
  let voices: StudioVoiceCloneView[] = [];
  let identityVersions: StudioIdentityVersion[] = [];
  let auditRecords: AuditRecordView[] = [];
  let loadError: string | null = null;
  try {
    const [tenantsResult, consentsResult] = await Promise.all([
      apiCall<{ data: StudioTenantView[] }>('GET', '/studio/tenants', { cookieHeader: cookieHdr }),
      apiCall<{ data: ConsentStatus[] }>('GET', `/studio/consents?tenantId=${id}`, { cookieHeader: cookieHdr }),
    ]);
    tenant = tenantsResult.body.data.find((t) => t.id === id) ?? null;
    consents = consentsResult.body.data;

    if (tab === 'content') {
      const result = await apiCall<{ data: StudioContentItemView[] }>('GET', `/studio/content-items?tenantId=${id}&limit=20`, { cookieHeader: cookieHdr });
      items = result.body.data;
    } else if (tab === 'identity') {
      const [twinsResult, voicesResult, versionsResult] = await Promise.all([
        apiCall<{ data: StudioDigitalTwinView[] }>('GET', `/studio/digital-twins?tenantId=${id}`, { cookieHeader: cookieHdr }),
        apiCall<{ data: StudioVoiceCloneView[] }>('GET', `/studio/voice-clones?tenantId=${id}`, { cookieHeader: cookieHdr }),
        apiCall<{ data: StudioIdentityVersion[] }>('GET', `/studio/identity-versions?tenantId=${id}`, { cookieHeader: cookieHdr }),
      ]);
      twins = twinsResult.body.data;
      voices = voicesResult.body.data;
      identityVersions = versionsResult.body.data;
    } else if (tab === 'audit') {
      const result = await apiCall<{ data: AuditRecordView[] }>('GET', `/studio/audit?tenantId=${id}&limit=50`, { cookieHeader: cookieHdr });
      auditRecords = result.body.data;
    }
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }
  // P22.09 AC-2 — "consent state visible on the client header": at least one
  // active row across every identity owner this tenant has means generation
  // is permitted somewhere; zero active rows is the one state that must
  // disable every generation action, everywhere, with the reason (FF-30).
  const anyActiveConsent = consents.some((c) => c.active);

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
        <Banner
          scope="region"
          tone={consents.length === 0 ? 'neutral' : anyActiveConsent ? 'success' : 'error'}
          message={
            consents.length === 0
              ? translate('studioClientDetail.consentNone')
              : anyActiveConsent
                ? translate('studioClientDetail.consentActive')
                : translate('studioClientDetail.consentInactive')
          }
        />
        <SetAsScopeButton tenantId={tenant.id} />

        <nav aria-label={translate('studioClientDetail.tabsLabel')} className="vyra-client-detail-tabs">
          {TABS.map((t) => (
            <a
              key={t}
              href={`?tab=${t}`}
              aria-current={t === tab ? 'page' : undefined}
              className="vyra-type-label-md"
            >
              {translate(`studioClientDetail.tab.${t}` as const)}
            </a>
          ))}
        </nav>
      </Card>

      {tab === 'overview' && (
        <Card variant="panel" title={translate('studioClientDetail.tab.overview')}>
          <p className="vyra-type-body-sm">{translate('studioClientDetail.overviewHint')}</p>
        </Card>
      )}

      {tab === 'configuration' && (
        <Card variant="panel" title={translate('studioClientDetail.tab.configuration')}>
          <Banner scope="region" tone="neutral" message={translate('studioClientDetail.configurationNotBuilt')} />
        </Card>
      )}

      {tab === 'content' && (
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
      )}

      {tab === 'identity' && (
        <>
          <Card variant="panel" title={translate('studioClientDetail.identityTitle')}>
            {twins.length === 0 && voices.length === 0 ? (
              <p className="vyra-type-body-md">{translate('studioClientDetail.noIdentity')}</p>
            ) : (
              <ul className="vyra-identity-list">
                {twins.map((twin) => (
                  <li key={twin.id} className="vyra-identity-row">
                    <span className="vyra-type-body-sm">{translate('studioClientDetail.twinLabel')}</span>
                    <span className="vyra-type-mono-sm">{twin.status}</span>
                  </li>
                ))}
                {voices.map((voice) => (
                  <li key={voice.id} className="vyra-identity-row">
                    <span className="vyra-type-body-sm">{translate('studioClientDetail.voiceLabel')}</span>
                    <span className="vyra-type-mono-sm">{voice.status}</span>
                    {voice.verificationState && <span className="vyra-type-mono-sm">{voice.verificationState}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <IdentityVersionTimeline versions={identityVersions} />
        </>
      )}

      {tab === 'knowledge' && (
        <Card variant="panel" title={translate('studioClientDetail.tab.knowledge')}>
          <p className="vyra-type-body-sm">{translate('studioClientDetail.knowledgeLinkHint')}</p>
          <a className="vyra-button vyra-button-secondary" href={`/studio/knowledge/sources?tenantId=${tenant.id}`}>
            {translate('studioClientDetail.knowledgeLinkAction')}
          </a>
        </Card>
      )}

      {tab === 'audit' && (
        <Card variant="panel" title={translate('studioClientDetail.tab.audit')}>
          {auditRecords.length === 0 ? (
            <p className="vyra-type-body-md">{translate('studioClientDetail.auditEmpty')}</p>
          ) : (
            <ul className="vyra-audit-list">
              {auditRecords.map((record) => (
                <li key={record.id} className="vyra-audit-row">
                  <span className="vyra-type-mono-sm">{record.action}</span>
                  <span className="vyra-type-body-sm">{record.actorType}</span>
                  <span className="vyra-type-body-sm">{new Date(record.occurredAt).toLocaleString('pt-BR')}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
