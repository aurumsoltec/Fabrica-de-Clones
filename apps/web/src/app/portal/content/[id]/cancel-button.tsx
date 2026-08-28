'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Banner, translate } from '@vyra/ui';
import { cancelItemAction } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

/** T21 — cancellation is not eligible for every state; the server is the authority, this button just offers the action. */
export function CancelButton({ itemId }: { itemId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const presentation = errorPresentation(error);

  return (
    <div>
      {presentation && <Banner scope="region" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      <Button
        variant="destructive"
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await cancelItemAction(itemId);
            if (result.error) setError(result.error);
            else router.refresh();
          })
        }
      >
        {translate('contentDetail.cancel')}
      </Button>
    </div>
  );
}
