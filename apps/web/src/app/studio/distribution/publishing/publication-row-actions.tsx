'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Banner, translate } from '@vyra/ui';
import { cancelStudioScheduleAction } from '../../../actions/studio-actions';
import { isAigcDisclosureBlocked } from '../../../../lib/publishing-gates';

/**
 * P22.07 AC-3/AC-4 — the only "retry path legal for its state" this screen
 * offers: cancelling the failed schedule row (T20's own compensation,
 * `PgPublicationRepository.cancel`), idempotent on the publication id
 * (a second cancel on an already-cancelled row is a no-op). Re-scheduling
 * itself happens from the calendar (P22.08), not a second action here.
 */
export function PublicationRowActions({
  tenantId, publicationId, status, platform,
}: {
  tenantId: string;
  publicationId: string;
  status: string;
  platform: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  if (status !== 'failed' && status !== 'scheduled') return null;

  if (status === 'scheduled' && isAigcDisclosureBlocked(platform)) {
    return <Banner scope="region" tone="warning" message={translate('publishingBoard.gateTt02Blocked')} />;
  }

  async function handleCancel() {
    setRunning(true);
    const result = await cancelStudioScheduleAction(tenantId, publicationId);
    setRunning(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }

  return (
    <div>
      {error && <Banner scope="region" tone="error" message={error} />}
      <Button type="button" variant="secondary" loading={running} onClick={() => void handleCancel()}>
        {translate('publishingBoard.cancelAction')}
      </Button>
    </div>
  );
}
