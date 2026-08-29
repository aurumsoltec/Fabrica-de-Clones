'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banner, Button, MediaPlayer, translate, type SignedMediaSource } from '@vyra/ui';
import { claimQaAction, releaseQaAction, requestStudioSignedMediaUrl } from '../../../actions/studio-actions';
import { QaForm } from './qa-form';

export interface QaQueueItem {
  id: string;
  tenantId: string;
  campaignId: string | null;
  stateEnteredAt: string;
  claimedBy: string | null;
  claimedAt: string | null;
}

/** RISK-18 (P22.06 AC-7) — per-item queue age, so the throughput bottleneck is measured, not felt. */
function elapsedSince(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  return `${Math.floor(seconds / 3600)} h`;
}

/**
 * P22.06 AC-6 (claim/release) and AC-8 (media playback inside QA) — each
 * queue row now carries its own claim state (`GET /studio/qa-queue`'s
 * `claimedBy`/`claimedAt`) and, once claimed by the current reviewer,
 * expands into the real signed-URL `MediaPlayer` (P19.05) plus the existing
 * `QaForm` verdict submission, pre-filled instead of hand-typed.
 */
export function QaQueueList({ items, currentUserId }: { items: readonly QaQueueItem[]; currentUserId: string }) {
  const router = useRouter();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sources, setSources] = useState<Record<string, SignedMediaSource>>({});

  async function claim(item: QaQueueItem) {
    setBusyId(item.id);
    setError(null);
    const result = await claimQaAction(item.tenantId, item.id);
    setBusyId(null);
    if (result.error) { setError(result.error); return; }
    setExpandedId(item.id);
    const media = await requestStudioSignedMediaUrl(item.tenantId, item.id);
    setSources((prev) => ({ ...prev, [item.id]: media }));
    router.refresh();
  }

  async function release(item: QaQueueItem) {
    setBusyId(item.id);
    setError(null);
    const result = await releaseQaAction(item.tenantId, item.id);
    setBusyId(null);
    if (result.error) { setError(result.error); return; }
    setExpandedId(null);
    router.refresh();
  }

  return (
    <ul className="vyra-qa-queue-list">
      {error && <Banner scope="page" tone="error" message={error} />}
      {items.map((item) => {
        const mine = item.claimedBy === currentUserId;
        const claimedByOther = item.claimedBy !== null && !mine;
        return (
          <li key={item.id} className="vyra-qa-queue-row">
            <span className="vyra-type-body-sm">{item.id}</span>
            <span className="vyra-type-body-sm">{item.tenantId}</span>
            {item.campaignId && (
              <span className="vyra-type-body-sm">
                {translate('studioQa.campaignLabel', undefined, { campaignId: item.campaignId })}
              </span>
            )}
            <span className="vyra-type-body-sm">
              {translate('studioQa.enteredAtLabel', undefined, { date: new Date(item.stateEnteredAt).toLocaleString('pt-BR') })}
            </span>
            <span className="vyra-type-body-sm">
              {translate('studioQa.queueAgeLabel', undefined, { age: elapsedSince(item.stateEnteredAt) })}
            </span>

            {claimedByOther ? (
              <span className="vyra-type-body-sm vyra-tone-warning">
                {translate('studioQa.claimedByOther', undefined, { reviewer: item.claimedBy! })}
              </span>
            ) : mine ? (
              <Button variant="secondary" disabled={busyId === item.id} onClick={() => void release(item)}>
                {translate('studioQa.releaseClaim')}
              </Button>
            ) : (
              <Button variant="primary" disabled={busyId === item.id} onClick={() => void claim(item)}>
                {translate('studioQa.claim')}
              </Button>
            )}

            {mine && expandedId === item.id && (
              <div className="vyra-qa-claimed-panel">
                {sources[item.id] ? (
                  <MediaPlayer
                    source={sources[item.id]!}
                    title={translate('studioQa.mediaTitle', undefined, { id: item.id })}
                    onRequestRefresh={() => requestStudioSignedMediaUrl(item.tenantId, item.id)}
                  />
                ) : (
                  <p className="vyra-type-body-sm">{translate('studioQa.mediaLoading')}</p>
                )}
                <QaForm contentItemId={item.id} tenantId={item.tenantId} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
