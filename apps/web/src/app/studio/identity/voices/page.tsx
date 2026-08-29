import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import type { ConsentStatus, StudioIdentityVersion } from '@vyra/contracts';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope } from '../../../../lib/session';
import { IdentityVersionTimeline } from '../../../../components/identity-version-timeline';
import { VerifyStartVoiceCloneForm } from './voice-form';

/** P15.22/FF-17 — mirrors `studio-voices`'s narrower role set (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface StudioVoiceCloneView {
  id: string;
  kind: string;
  status: string;
  verificationState: string | null;
  consentId: string;
  createdAt: string;
}

/**
 * P22.09 AC-4/AC-5 — voice clone identity state (§32.9). `GET /studio/
 * voice-clones?tenantId=` (ADR-0037) closes P15.13's "no list endpoint"
 * gap. AC-5's "no voice-verification override exists" is structural here:
 * this file renders `verificationState` as read-only text and offers
 * exactly one action anywhere on the page — `verify-start`, which asks the
 * provider to check, never asserts a result itself (FF-12).
 */
export default async function StudioVoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const tenantId = resolveStudioTenantId(params.tenantId, await readStudioClientScope());
  const tenantOptions = await TenantOptions(cookieHdr);

  let voices: StudioVoiceCloneView[] = [];
  let consents: ConsentStatus[] = [];
  let identityVersions: StudioIdentityVersion[] = [];
  let loadError: string | null = null;
  if (tenantId) {
    try {
      const [voicesResult, consentsResult, versionsResult] = await Promise.all([
        apiCall<{ data: StudioVoiceCloneView[] }>('GET', `/studio/voice-clones?tenantId=${tenantId}`, { cookieHeader: cookieHdr }),
        apiCall<{ data: ConsentStatus[] }>('GET', `/studio/consents?tenantId=${tenantId}`, { cookieHeader: cookieHdr }),
        apiCall<{ data: StudioIdentityVersion[] }>('GET', `/studio/identity-versions?tenantId=${tenantId}`, { cookieHeader: cookieHdr }),
      ]);
      voices = voicesResult.body.data;
      consents = consentsResult.body.data;
      identityVersions = versionsResult.body.data;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }
  const anyActiveConsent = consents.some((c) => c.active);

  return (
    <div>
      <Card variant="object" title={translate('studioVoices.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TenantSelect options={tenantOptions} defaultValue={tenantId} />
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
        ) : voices.length === 0 ? (
          <p className="vyra-type-body-md">{translate('studioVoices.empty')}</p>
        ) : (
          <ul className="vyra-identity-list">
            {voices.map((voice) => (
              <li key={voice.id} className="vyra-identity-row">
                <span className="vyra-type-body-sm">{voice.kind}</span>
                <span className="vyra-type-mono-sm">{voice.status}</span>
                {voice.verificationState && <span className="vyra-type-mono-sm">{voice.verificationState}</span>}
                <span className="vyra-type-body-sm">{new Date(voice.createdAt).toLocaleDateString('pt-BR')}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="vyra-type-body-sm">{translate('studioVoices.noOverrideNote')}</p>
      </Card>

      <Card variant="action" title={translate('studioVoices.verifyStartTitle')}>
        <VerifyStartVoiceCloneForm
          disabled={tenantId !== undefined && !anyActiveConsent}
          disabledReason={tenantId !== undefined && !anyActiveConsent ? translate('studioTwins.noActiveConsentReason') : undefined}
        />
      </Card>

      {tenantId && <IdentityVersionTimeline versions={identityVersions} />}
    </div>
  );
}
