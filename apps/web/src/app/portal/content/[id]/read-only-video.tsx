'use client';

import { useEffect, useState } from 'react';
import { Card, MediaPlayer, translate, type SignedMediaSource } from '@vyra/ui';
import { requestSignedMediaUrl } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

/**
 * §31.6 Video tab — read-only playback once a media asset exists, outside
 * `VIDEO_REVIEW` (the approval screen owns that state's own player + decision
 * bar). Same signed-URL-only delivery as `VideoApprovalSection` (AC-2 of
 * `P21.06`) — never a cached or public URL.
 */
export function ReadOnlyVideo({ itemId }: { itemId: string }) {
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
      {source && <MediaPlayer source={source} title={translate('library.view')} onRequestRefresh={() => requestSignedMediaUrl(itemId)} />}
    </Card>
  );
}
