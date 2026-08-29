'use client';

import { useEffect, useState } from 'react';
import { Card, Banner, Skeleton, translate, type SignedMediaSource } from '@vyra/ui';
import { MediaPlayer } from '@vyra/ui/player';
import { requestSignedMediaUrl } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

/**
 * §31.6 Video tab — read-only playback once a media asset exists, outside
 * `VIDEO_REVIEW` (the approval screen owns that state's own player + decision
 * bar). Same signed-URL-only delivery as `VideoApprovalSection` (AC-2 of
 * `P21.06`) — never a cached or public URL. AC-8 — an `AUTO`-approved item
 * states the policy and that VYRA QA was still performed (`FF-33`).
 */
export function ReadOnlyVideo({ itemId, tenantVideoApprovalMode }: { itemId: string; tenantVideoApprovalMode?: 'MANUAL' | 'AUTO' }) {
  const [source, setSource] = useState<SignedMediaSource | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    requestSignedMediaUrl(itemId)
      .then(setSource)
      .catch(() => setLoadError('provider_unavailable'));
  }, [itemId]);

  const presentation = errorPresentation(loadError);

  return (
    <Card variant="panel" title={translate('library.view')}>
      {presentation && <p className="vyra-type-body-sm">{presentation.message}</p>}
      {!source && !presentation && (
        <Skeleton loading>
          <div className="vyra-video-skeleton-frame" style={{ aspectRatio: '16 / 9' }} />
        </Skeleton>
      )}
      {source && <MediaPlayer source={source} title={translate('library.view')} onRequestRefresh={() => requestSignedMediaUrl(itemId)} />}
      {tenantVideoApprovalMode === 'AUTO' && (
        <Banner scope="region" tone="neutral" message={translate('videoApproval.autoPolicyNote')} />
      )}
    </Card>
  );
}
