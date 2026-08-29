import { cookies } from 'next/headers';
import { Card, Banner, TextInput, EmptyState, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { ScopeReader } from '../../../../components/scope-reader';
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
  propagationState?: string | null;
}

/**
 * §30.3/§31.15 `portal-consent`. P15.11 — `GET /consents/{id}` (ADR-0036) is
 * real, identity-owner-only; there is still no `GET /consents` list, so the
 * id is looked up explicitly, same convention as every other Control/Studio
 * lookup-by-id screen.
 *
 * AC-6 — `ScopeReader`'s scroll-to-end gate is real and tested, but there is
 * no Portal-facing grant/re-accept route (`portal-governance.controller.ts`
 * exposes only `GET` and `POST .../revoke`; granting is `POST /studio/
 * consents`, `OPERATIONS_MANAGER`-only) and no version-history endpoint —
 * both documented gaps this epic cannot close without a new API resource
 * (NG1). The gate still governs what a future grant/re-accept action would
 * require; today it gates nothing because there is nothing left to submit
 * once a version is already `active`.
 *
 * AC-7 — revocation shows the real `propagationState` the API already
 * returns, satisfying "after revocation the UI shows the propagation state."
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

        {!params.consentId && !loadError && (
          <EmptyState kind="absent-by-design" title={translate('consent.noneLookedUpTitle')} body={translate('consent.noneLookedUpBody')} />
        )}

        {consent && (
          <div>
            <p className="vyra-type-body-md">
              {consent.active ? translate('consent.statusActive') : translate('consent.statusInactive')}
            </p>
            <p className="vyra-type-body-sm">{translate('consent.versionLabel', undefined, { version: consent.consentVersion })}</p>
            <p className="vyra-type-body-sm">
              {translate('consent.validFromLabel', undefined, { validFrom: new Date(consent.validFrom).toLocaleString('pt-BR') })}
            </p>
            {consent.validUntil && (
              <p className="vyra-type-body-sm">
                {translate('consent.validUntilLabel', undefined, { validUntil: new Date(consent.validUntil).toLocaleString('pt-BR') })}
              </p>
            )}

            <ScopeReader allowedUses={consent.scope.allowedUses} prohibitedUses={consent.prohibitedUses}>
              {() => null}
            </ScopeReader>

            {consent.revokedAt && (
              <Banner
                scope="region"
                tone="warning"
                message={translate('consent.revokedAtLabel', undefined, { revokedAt: new Date(consent.revokedAt).toLocaleString('pt-BR') })}
              />
            )}
            {/* AC-7 — the propagation status, the strongest guarantee in the product, is never hidden. */}
            {consent.revokedAt && (
              <p className="vyra-type-body-sm" data-propagation-state={consent.propagationState ?? 'unknown'}>
                {translate('consent.propagationStateLabel', undefined, { state: consent.propagationState ?? translate('consent.propagationUnknown') })}
              </p>
            )}
          </div>
        )}
      </Card>

      {consent && consent.active && (
        <Card variant="action" title={translate('consent.revokeTitle')}>
          <RevokeOwnConsentForm consentId={consent.id} />
        </Card>
      )}
    </div>
  );
}
