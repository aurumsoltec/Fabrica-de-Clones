import { cookies } from 'next/headers';
import { Card, StatusChip, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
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

/**
 * P22.09 — client detail (§32.3). No `GET /studio/tenants/{id}` route
 * exists — the target tenant is found by filtering `GET /studio/tenants`'s
 * full list, unchanged from P15.15. Identity state now reads real data
 * (ADR-0037's `GET /studio/digital-twins`/`voice-clones`) instead of
 * requiring the operator to already know an id to provision against.
 *
 * Disclosed (ADR-0037): no tenant-wide consent-state read exists (only
 * `GET /consents/{id}`, identity-owner-scoped), so AC-2's "consent state
 * on the client header" and the resulting generation-action disabling are
 * not implemented here — stating rather than guessing a consent state
 * this screen cannot actually read.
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
  let twins: StudioDigitalTwinView[] = [];
  let voices: StudioVoiceCloneView[] = [];
  let loadError: string | null = null;
  try {
    const [tenantsResult, itemsResult, twinsResult, voicesResult] = await Promise.all([
      apiCall<{ data: StudioTenantView[] }>('GET', '/studio/tenants', { cookieHeader: cookieHdr }),
      apiCall<{ data: StudioContentItemView[] }>('GET', `/studio/content-items?tenantId=${id}&limit=20`, { cookieHeader: cookieHdr }),
      apiCall<{ data: StudioDigitalTwinView[] }>('GET', `/studio/digital-twins?tenantId=${id}`, { cookieHeader: cookieHdr }),
      apiCall<{ data: StudioVoiceCloneView[] }>('GET', `/studio/voice-clones?tenantId=${id}`, { cookieHeader: cookieHdr }),
    ]);
    tenant = tenantsResult.body.data.find((t) => t.id === id) ?? null;
    items = itemsResult.body.data;
    twins = twinsResult.body.data;
    voices = voicesResult.body.data;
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
        <SetAsScopeButton tenantId={tenant.id} />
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
    </div>
  );
}
