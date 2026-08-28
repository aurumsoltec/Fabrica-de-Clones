'use client';

import { useActionState, useEffect, useState } from 'react';
import { Button, TextArea, Banner, Card, MediaPlayer, translate, BLOCKED_REASON_TABLE, type SignedMediaSource } from '@vyra/ui';
import {
  approveVideoAction,
  rejectVideoAction,
  requestSignedMediaUrl,
  type FormActionState,
} from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import type { GenerationGuardReason } from '../../../../lib/generation-guard';

const INITIAL_STATE: FormActionState = { error: null };

/**
 * P15.07. AC-1 — playback is a short-TTL signed URL issued after an
 * authorization check (`requestSignedMediaUrl`), never a public object;
 * `MediaPlayer` (P19.05) requests a fresh one itself on expiry, this
 * component never caches the URL beyond the initial fetch. AC-2 wired to the
 * real T15/T16 routes. AC-3 is structural: this section only renders from
 * `VIDEO_REVIEW`, which the engine only reaches after a passing QA record
 * (T14 -> T15's precondition) — there is no "no QA record" case this screen
 * could show a control for. AC-4 (ADR-0036) — `tenantVideoApprovalMode`
 * comes from `GET /content-items/{id}` (`tenant_approval_policy`, P8.09).
 */
export function VideoApprovalSection({
  itemId,
  tenantVideoApprovalMode,
  blockedReason,
}: {
  itemId: string;
  tenantVideoApprovalMode: 'MANUAL' | 'AUTO';
  blockedReason: GenerationGuardReason | null;
}) {
  const [source, setSource] = useState<SignedMediaSource | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [approveKey] = useState(() => crypto.randomUUID());
  // §28.4/AC-4 — same pre-empted disabling as the script approval screen.
  const approveBlocked = blockedReason !== null;
  const approveDisabledReason = blockedReason ? BLOCKED_REASON_TABLE[blockedReason].message : undefined;

  useEffect(() => {
    requestSignedMediaUrl(itemId)
      .then(setSource)
      .catch(() => setLoadError('provider_unavailable'));
  }, [itemId]);

  const [approveState, approveDispatch, approvePending] = useActionState(
    async () => approveVideoAction(itemId, approveKey),
    INITIAL_STATE,
  );
  const [rejectState, rejectAction, rejectPending] = useActionState(rejectVideoAction, INITIAL_STATE);
  const approveError = errorPresentation(approveState.error);
  const rejectError = errorPresentation(rejectState.error);
  const loadErrorPresentation = errorPresentation(loadError);

  return (
    <Card variant="panel" title={translate('videoApproval.title')}>
      {loadErrorPresentation && (
        <Banner scope="region" tone="error" message={`${loadErrorPresentation.message} ${loadErrorPresentation.nextAction}`} />
      )}
      {source && (
        <MediaPlayer
          source={source}
          title={translate('videoApproval.title')}
          onRequestRefresh={() => requestSignedMediaUrl(itemId)}
        />
      )}
      {tenantVideoApprovalMode === 'AUTO' && (
        <Banner scope="region" tone="neutral" message={translate('videoApproval.autoPolicyNote')} />
      )}

      <p className="vyra-type-body-sm vyra-approval-consequence">{translate('videoApproval.consequence')}</p>
      {approveError && <Banner scope="region" tone="error" message={`${approveError.message} ${approveError.nextAction}`} />}
      <form action={approveDispatch}>
        <Button type="submit" loading={approvePending} disabled={approveBlocked} disabledReason={approveDisabledReason}>
          {translate('videoApproval.approve')}
        </Button>
      </form>

      {rejectError && <Banner scope="region" tone="error" message={`${rejectError.message} ${rejectError.nextAction}`} />}
      <form action={rejectAction}>
        <input type="hidden" name="itemId" value={itemId} />
        <TextArea name="reason" label={translate('videoApproval.reasonLabel')} required />
        <Button type="submit" variant="destructive" loading={rejectPending}>
          {translate('videoApproval.reject')}
        </Button>
      </form>
    </Card>
  );
}
