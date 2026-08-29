'use client';

import { useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { translate } from '@vyra/ui';
import { setPipelineViewCookieAction } from '../../actions/pipeline-actions';
import type { PipelineView } from '../../../lib/view-preference';

/** P21.05 AC-1 — switching updates the URL (authoritative for this render) and the per-user cookie (persists across visits). */
export function ViewSwitch({ current }: { current: PipelineView }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  const setView = (view: PipelineView) => {
    startTransition(() => {
      void setPipelineViewCookieAction(view);
      const next = new URLSearchParams(searchParams.toString());
      next.set('view', view);
      router.push(`/portal/content?${next.toString()}`);
    });
  };

  return (
    <div className="vyra-view-switch" role="group" aria-label={translate('pipeline.viewSwitchLabel')}>
      <button type="button" aria-pressed={current === 'board'} onClick={() => setView('board')}>
        {translate('pipeline.viewBoard')}
      </button>
      <button type="button" aria-pressed={current === 'table'} onClick={() => setView('table')}>
        {translate('pipeline.viewTable')}
      </button>
    </div>
  );
}
