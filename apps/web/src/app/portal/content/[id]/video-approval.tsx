'use client';

import { useActionState, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Button, Banner, Skeleton, translate, BLOCKED_REASON_TABLE, type SignedMediaSource } from '@vyra/ui';
import { MediaPlayer } from '@vyra/ui/player';
import {
  approveVideoAction,
  rejectVideoAction,
  requestSignedMediaUrl,
  type FormActionState,
} from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import { RequestRevisionDialog } from './request-revision-dialog';
import type { GenerationGuardReason } from '../../../../lib/generation-guard';
import type { RequestContext } from './script-approval';

const INITIAL_STATE: FormActionState = { error: null };

/**
 * §28.3 `L-workspace` — same skeleton as script approval, canvas replaced by
 * the `P19.05` player. Side-by-side comparison against revision *n-1*
 * (§24.5) is not implemented: no historical media-asset reference is
 * exposed anywhere in the contract (`ContentItem` carries only the current
 * `mediaAssetId`), so there is nothing to compare against without a new API
 * surface (NG1). QA notes similarly have no Portal-facing read route — AC-8
 * instead states the FF-33 structural guarantee itself ("VYRA QA was
 * performed"), which holds unconditionally rather than rendering fabricated
 * findings.
 */
export function VideoApprovalSection({
  itemId,
  tenantVideoApprovalMode,
  blockedReason,
  request,
}: {
  itemId: string;
  tenantVideoApprovalMode: 'MANUAL' | 'AUTO';
  blockedReason: GenerationGuardReason | null;
  request?: RequestContext | null;
}) {
  const router = useRouter();
  const [source, setSource] = useState<SignedMediaSource | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [approveKey] = useState(() => crypto.randomUUID());
  const [showRevisionDialog, setShowRevisionDialog] = useState(false);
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
  const isConcurrentChange = approveState.error === 'state_transition_not_allowed';
  useEffect(() => {
    if (isConcurrentChange) router.refresh();
  }, [isConcurrentChange, router]);

  const approveError = errorPresentation(approveState.error);
  const loadErrorPresentation = errorPresentation(loadError);

  return (
    <div className="vyra-approval-workspace" data-layout="L-workspace">
      {request && (
        <aside className="vyra-approval-context-rail" aria-label={translate('approval.contextRailLabel')}>
          <p className="vyra-type-label-sm">{translate('contentRequest.objectiveLabel')}</p>
          <p className="vyra-type-body-sm">{request.objective}</p>
          <p className="vyra-type-label-sm">{translate('contentRequest.channelLabel')}</p>
          <p className="vyra-type-body-sm">{request.channel}</p>
        </aside>
      )}

      <Card variant="panel" title={translate('videoApproval.title')}>
        {loadErrorPresentation && (
          <Banner scope="region" tone="error" message={`${loadErrorPresentation.message} ${loadErrorPresentation.nextAction}`} />
        )}
        {!source && !loadErrorPresentation && (
          <Skeleton loading>
            <div className="vyra-video-skeleton-frame" style={{ aspectRatio: '16 / 9' }} />
          </Skeleton>
        )}
        {source && (
          <MediaPlayer source={source} title={translate('videoApproval.title')} onRequestRefresh={() => requestSignedMediaUrl(itemId)} />
        )}
        {tenantVideoApprovalMode === 'AUTO' && (
          <Banner scope="region" tone="neutral" message={translate('videoApproval.autoPolicyNote')} />
        )}
      </Card>

      <aside className="vyra-approval-inspector" aria-label={translate('approval.inspectorLabel')}>
        {/* AC-8/FF-33 — VYRA QA is never skippable by a tenant approval setting; this line renders unconditionally, not only for AUTO policy. */}
        <p className="vyra-type-body-sm">{translate('approval.qaPerformedNote')}</p>
      </aside>

      {isConcurrentChange && <Banner scope="page" tone="warning" message={translate('approval.concurrentChangeNotice')} />}
      {!isConcurrentChange && <p className="vyra-type-body-sm vyra-approval-consequence">{translate('videoApproval.consequence')}</p>}
      {approveError && !isConcurrentChange && (
        <Banner scope="region" tone="error" message={`${approveError.message} ${approveError.nextAction}`} />
      )}

      <div className="vyra-approval-decision-bar" data-sticky="bottom">
        <form action={approveDispatch}>
          <Button type="submit" loading={approvePending} disabled={approveBlocked || approvePending} disabledReason={approveDisabledReason}>
            {translate('videoApproval.approve')}
          </Button>
        </form>
        <Button type="button" variant="secondary" onClick={() => setShowRevisionDialog((v) => !v)}>
          {translate('videoApproval.reject')}
        </Button>
      </div>

      {showRevisionDialog && (
        <RequestRevisionDialog itemId={itemId} revisionCount={0} hasBudgetCap={false} action={rejectVideoAction} />
      )}
    </div>
  );
}
