import { Card, translate } from '@vyra/ui';
import type { StudioIdentityVersion } from '@vyra/contracts';

/**
 * P22.09 AC-4 — the twin/voice screens' shared identity version timeline
 * (`GET /studio/identity-versions?tenantId=`, ADR-0037): full history across
 * all five `IDENTITY_ELEMENTS`, newest version first per element. Read-only;
 * `digital-identity`'s own module boundary is what ever writes a version.
 */
export function IdentityVersionTimeline({ versions }: { versions: readonly StudioIdentityVersion[] }) {
  return (
    <Card variant="panel" title={translate('studioIdentity.timelineTitle')}>
      {versions.length === 0 ? (
        <p className="vyra-type-body-md">{translate('studioIdentity.timelineEmpty')}</p>
      ) : (
        <ul className="vyra-identity-version-list">
          {versions.map((v) => (
            <li key={v.id} className="vyra-identity-version-row">
              <span className="vyra-type-body-sm">{v.element}</span>
              <span className="vyra-type-mono-sm">{translate('studioIdentity.versionLabel', undefined, { version: v.versionNumber })}</span>
              <span className="vyra-type-body-sm">
                {v.activeTo === null
                  ? translate('studioIdentity.activeSince', undefined, { date: new Date(v.activeFrom).toLocaleDateString('pt-BR') })
                  : translate('studioIdentity.supersededRange', undefined, {
                      from: new Date(v.activeFrom).toLocaleDateString('pt-BR'),
                      to: new Date(v.activeTo).toLocaleDateString('pt-BR'),
                    })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
