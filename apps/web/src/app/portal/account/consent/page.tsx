import { cookies } from 'next/headers';
import { Card, Banner, TextInput, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { RevokeOwnConsentForm } from './revoke-consent-form';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

interface ConsentStatus {
  id: string;
  identityOwnerId: string;
  consentVersion: number;
  scope: { allowedUses: string[] };
  prohibitedUses: string[];
  validFrom: string;
  validUntil: string | null;
  active: boolean;
  revokedAt: string | null;
}

/**
 * P15.11 — `GET /consents/{id}` (ADR-0036) is real: identity-owner-only,
 * checked server-side. There is still no `GET /consents` list, so the id is
 * looked up explicitly (same convention as every other Control/Studio
 * lookup-by-id screen this session) rather than assumed to be "the one
 * consent" — a tenant may have more than one identity owner.
 */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ consentId?: string }> }) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let consent: ConsentStatus | null = null;
  let loadError: string | null = null;
  if (params.consentId) {
    try {
      const result = await apiCall<ConsentStatus>('GET', `/consents/${params.consentId}`, { cookieHeader: cookieHdr });
      consent = result.body;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }

  return (
    <div>
      <Card variant="panel" title={translate('consent.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TextInput name="consentId" label={translate('consent.lookupIdLabel')} defaultValue={params.consentId ?? ''} required />
          <button type="submit" className="vyra-button vyra-button-secondary">
            {translate('consent.lookupSubmit')}
          </button>
        </form>

        {loadError && (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        )}

        {consent && (
          <div>
            <p className="vyra-type-body-md">
              {consent.active ? translate('consent.statusActive') : translate('consent.statusInactive')}
            </p>
            <p className="vyra-type-body-sm">{translate('consent.versionLabel', undefined, { version: consent.consentVersion })}</p>
            <p className="vyra-type-body-sm">
              {translate('consent.allowedUsesLabel', undefined, { uses: consent.scope.allowedUses.join(', ') })}
            </p>
            {consent.prohibitedUses.length > 0 && (
              <p className="vyra-type-body-sm">
                {translate('consent.prohibitedUsesLabel', undefined, { uses: consent.prohibitedUses.join(', ') })}
              </p>
            )}
            <p className="vyra-type-body-sm">
              {translate('consent.validFromLabel', undefined, { validFrom: new Date(consent.validFrom).toLocaleString('pt-BR') })}
            </p>
            {consent.validUntil && (
              <p className="vyra-type-body-sm">
                {translate('consent.validUntilLabel', undefined, { validUntil: new Date(consent.validUntil).toLocaleString('pt-BR') })}
              </p>
            )}
            {consent.revokedAt && (
              <Banner
                scope="region"
                tone="warning"
                message={translate('consent.revokedAtLabel', undefined, { revokedAt: new Date(consent.revokedAt).toLocaleString('pt-BR') })}
              />
            )}
          </div>
        )}
      </Card>
      <Card variant="action" title={translate('consent.revokeTitle')}>
        <RevokeOwnConsentForm />
      </Card>
    </div>
  );
}
