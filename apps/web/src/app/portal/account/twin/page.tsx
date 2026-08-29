import { cookies } from 'next/headers';
import { Card, StatusChip, Banner, EmptyState, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TwinElapsedTimer } from './twin-elapsed-timer';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

/**
 * §30.2/§31.14 `portal-twin`. `StatusChip vocabulary="twin"` already carries
 * the five-state tone/indicator mapping (`status-table.ts`'s own `TWIN_
 * STATUS`) — this screen adds the copy and actions §30.2's table specifies
 * per state, and the elapsed-time chip while `provisioning` (client-side,
 * same honest "first observed by this browser" proxy `P21.02`'s onboarding
 * checklist uses — no `provisioningStartedAt` timestamp exists in the real
 * `GET /digital-twin/status` response).
 *
 * AC-4 — `revoked` exposes no generation action anywhere on this screen (or
 * any other Portal screen — structural: no Portal screen ever offers a
 * generation control at all, that authority lives entirely server-side).
 * No "restore"/"reactivate" affordance exists for any state.
 *
 * AC-5 — voice preview (`WaveformPlayer`, P19.06) needs a signed audio URL
 * and precomputed peaks; no Portal-facing route returns either for a voice
 * clone (`GET /digital-twin/status` returns only `{status, kind,
 * verificationState}`) — stated as absent rather than fabricated.
 */
interface TwinStatus {
  twin: { status: string } | null;
  voice: { status: string; verificationState?: string } | null;
}

export default async function TwinStatusPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let status: TwinStatus | null = null;
  let loadError: string | null = null;
  try {
    const result = await apiCall<TwinStatus>('GET', '/digital-twin/status', { cookieHeader: cookieHdr });
    status = result.body;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('twinStatus.loadErrorTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  const twinState = status?.twin?.status ?? 'absent';
  const voiceState = status?.voice?.status ?? 'absent';

  return (
    <div>
      <Card variant="metric" title={translate('twinStatus.twinTitle')}>
        {twinState === 'absent' ? (
          <EmptyState kind="absent-by-design" title={translate('twinStatus.absentTitle')} body={translate('twinStatus.copy.absent')} />
        ) : (
          <>
            <StatusChip vocabulary="twin" state={twinState} />
            <p className="vyra-type-body-sm">{translate(`twinStatus.copy.${twinState}` as Parameters<typeof translate>[0])}</p>
            {(twinState === 'provisioning' || twinState === 'draft') && (
              <TwinElapsedTimer stepId="twin-account" label={translate('twinStatus.provisioningLabel')} />
            )}
            {twinState === 'revoked' && <Banner scope="region" tone="error" message={translate('twinStatus.revokedNotice')} />}
          </>
        )}
      </Card>

      <Card variant="metric" title={translate('twinStatus.voiceTitle')}>
        {/*
          Voice clone has its own 7-value lifecycle (draft |
          awaiting_verification | training | ready | suspended | revoked |
          failed) that only partially overlaps TWIN_STATES; P18's
          STATUS_VOCABULARIES has no `voice` table, so StatusChip would throw
          UnknownStatusError — rendered as plain text, same choice this
          screen already made before P21.
        */}
        <p className="vyra-type-body-md">{voiceState}</p>
        <p className="vyra-type-body-sm">{translate('twinStatus.voicePreviewAbsent')}</p>
      </Card>
    </div>
  );
}
