'use client';

import { useState } from 'react';
import { Button, MediaPlayer, Banner, translate, type SignedMediaSource } from '@vyra/ui';
import { requestSignedMediaUrl } from '../../actions/content-actions';
import { errorPresentation } from '../../../lib/error-presentation';

/** P15.09 AC-2/AC-3 — the signed URL is requested only when the viewer opens this item, never on list render. */
export function LibraryItem({ itemId }: { itemId: string }) {
  const [source, setSource] = useState<SignedMediaSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const presentation = errorPresentation(error);

  if (!source) {
    return (
      <>
        {presentation && <Banner scope="region" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
        <Button
          onClick={() => {
            requestSignedMediaUrl(itemId)
              .then(setSource)
              .catch(() => setError('not_found'));
          }}
        >
          {translate('library.view')}
        </Button>
      </>
    );
  }

  return (
    <MediaPlayer source={source} title={translate('library.title')} onRequestRefresh={() => requestSignedMediaUrl(itemId)} />
  );
}
