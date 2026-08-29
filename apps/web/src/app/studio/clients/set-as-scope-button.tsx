'use client';

import { useRouter } from 'next/navigation';
import { Button, translate } from '@vyra/ui';
import { setStudioClientScopeAction } from '../../actions/session-actions';

/** P22.09 AC-1 — the "Set as scope" action that drives the whole Studio surface (same mechanism as P22.01's shell selector). */
export function SetAsScopeButton({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={() => {
        void setStudioClientScopeAction(tenantId);
        router.push(`/studio/clients/${tenantId}?tenantId=${tenantId}`);
        router.refresh();
      }}
    >
      {translate('studioClients.setAsScope')}
    </Button>
  );
}
