import { cookies } from 'next/headers';
import { Card, StatusChip, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * P15.11 AC-4 — Digital Twin status, real binding to `GET /digital-twin/status`.
 * `provisioning|active|suspended|revoked` states render through the P18
 * `twin` vocabulary; `absent` covers "no twin yet", not named in FR-P11 but
 * the real initial state the endpoint returns. This screen offers no
 * generation action at all (that lives in Studio, never Portal), so a
 * revoked twin exposing "no generation action" is structural, not a
 * conditional this screen has to get right.
 */
interface TwinStatus {
  twin: { status: string } | null;
  voice: { status: string } | null;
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

  return (
    <div>
      <Card variant="metric" title={translate('twinStatus.twinTitle')}>
        <StatusChip vocabulary="twin" state={status?.twin?.status ?? 'absent'} />
      </Card>
      {/*
        Voice clone status has its own 7-value lifecycle (draft |
        awaiting_verification | training | ready | suspended | revoked |
        failed — VOICE_CLONE_STATUSES, packages/contracts) that only
        partially overlaps TWIN_STATES. P18's STATUS_VOCABULARIES has no
        `voice` table, so StatusChip would throw UnknownStatusError on
        'draft'/'training'/etc. — rendered as plain text until P18 adds one,
        rather than mis-binding it to the wrong vocabulary.
      */}
      <Card variant="metric" title={translate('twinStatus.voiceTitle')}>
        <p className="vyra-type-body-md">{status?.voice?.status ?? 'absent'}</p>
      </Card>
    </div>
  );
}
