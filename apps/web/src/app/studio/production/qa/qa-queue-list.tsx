'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banner, Button, TextInput, translate, type SignedMediaSource } from '@vyra/ui';
import { MediaPlayer, type MediaAnnotation } from '@vyra/ui/player';
import { claimQaAction, releaseQaAction, requestStudioSignedMediaUrl, requestStudioQaChecklist } from '../../../actions/studio-actions';
import { QaForm, type QaChecklistItemRef } from './qa-form';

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
 * P22.06 AC-1 — the `L-workspace` of §32.11: queue rail (region 1), player
 * (region 2), checklist-and-verdict (region 3) — the same `data-layout=
 * "L-workspace"` structural marker `script-workspace.tsx` already
 * established for P22.02 (no `[data-layout]` CSS exists anywhere in this
 * codebase for that marker; it is a semantic region convention, not a grid
 * implementation, matching the existing precedent rather than inventing one
 * here).
 *
 * AC-3 — `GET /studio/qa-checklist?tenantId=` (`qa_checklist_item`,
 * migration 0036) returns whatever items the tenant has configured; there is
 * no fixed catalog anywhere in the product (a tenant with none configured
 * sees `studioQa.checklistUndefinedNote` rather than a fabricated list).
 * `QaForm` requires every returned item confirmed, server-enforced, before
 * a verdict can submit. `AI_ASSISTED` pre-population itself (an actual
 * per-item suggested answer) is not built — ADR-0033 refuses QA automation
 * at MVP — so `aiSuggested` is always absent today; the confirmation
 * mechanism exists ready for it regardless.
 *
 * AC-6 (claim/release) and AC-8 (media playback) — each queue row carries
 * its own claim state (`GET /studio/qa-queue`'s `claimedBy`/`claimedAt`);
 * the reviewer's own claimed item becomes this workspace's active object.
 */
export function QaQueueList({ items, currentUserId }: { items: readonly QaQueueItem[]; currentUserId: string }) {
  const router = useRouter();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sources, setSources] = useState<Record<string, SignedMediaSource>>({});
  const [marksByItem, setMarksByItem] = useState<Record<string, MediaAnnotation[]>>({});
  const [checklistByItem, setChecklistByItem] = useState<Record<string, QaChecklistItemRef[]>>({});

  async function claim(item: QaQueueItem) {
    setBusyId(item.id);
    setError(null);
    const result = await claimQaAction(item.tenantId, item.id);
    setBusyId(null);
    if (result.error) { setError(result.error); return; }
    setActiveId(item.id);
    const [media, checklist] = await Promise.all([
      requestStudioSignedMediaUrl(item.tenantId, item.id),
      requestStudioQaChecklist(item.tenantId),
    ]);
    setSources((prev) => ({ ...prev, [item.id]: media }));
    setChecklistByItem((prev) => ({ ...prev, [item.id]: checklist }));
    router.refresh();
  }

  async function release(item: QaQueueItem) {
    setBusyId(item.id);
    setError(null);
    const result = await releaseQaAction(item.tenantId, item.id);
    setBusyId(null);
    if (result.error) { setError(result.error); return; }
    if (activeId === item.id) setActiveId(null);
    router.refresh();
  }

  const active = items.find((i) => i.id === activeId && i.claimedBy === currentUserId) ?? null;
  const activeMarks = active ? marksByItem[active.id] ?? [] : [];
  const activeChecklist = active ? checklistByItem[active.id] ?? [] : [];

  return (
    <div className="vyra-qa-workspace" data-layout="L-workspace">
      {error && <Banner scope="page" tone="error" message={error} />}

      <section className="vyra-qa-workspace-rail" aria-label={translate('studioQa.queueRailLabel')}>
        <ul className="vyra-qa-queue-list">
          {items.map((item) => {
            const mine = item.claimedBy === currentUserId;
            const claimedByOther = item.claimedBy !== null && !mine;
            return (
              <li key={item.id} className="vyra-qa-queue-row" data-active={item.id === activeId || undefined}>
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
                  <>
                    {activeId !== item.id && (
                      <Button variant="secondary" onClick={() => setActiveId(item.id)}>
                        {translate('studioQa.openInWorkspace')}
                      </Button>
                    )}
                    <Button variant="secondary" disabled={busyId === item.id} onClick={() => void release(item)}>
                      {translate('studioQa.releaseClaim')}
                    </Button>
                  </>
                ) : (
                  <Button variant="primary" disabled={busyId === item.id} onClick={() => void claim(item)}>
                    {translate('studioQa.claim')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="vyra-qa-workspace-player" aria-label={translate('studioQa.playerRegionLabel')}>
        {!active ? (
          <p className="vyra-type-body-md">{translate('studioQa.noActiveItem')}</p>
        ) : sources[active.id] ? (
          <MediaPlayer
            source={sources[active.id]!}
            title={translate('studioQa.mediaTitle', undefined, { id: active.id })}
            onRequestRefresh={() => requestStudioSignedMediaUrl(active.tenantId, active.id)}
            annotations={activeMarks}
            onAnnotate={(atSeconds) => {
              const mark: MediaAnnotation = { id: crypto.randomUUID(), atSeconds, note: '' };
              setMarksByItem((prev) => ({ ...prev, [active.id]: [...(prev[active.id] ?? []), mark] }));
            }}
          />
        ) : (
          <p className="vyra-type-body-sm">{translate('studioQa.mediaLoading')}</p>
        )}
      </section>

      <section className="vyra-qa-workspace-verdict" aria-label={translate('studioQa.checklistVerdictRegionLabel')}>
        {!active ? (
          <p className="vyra-type-body-md">{translate('studioQa.noActiveItem')}</p>
        ) : (
          <>
            {activeChecklist.length === 0 && (
              <p className="vyra-type-body-sm">{translate('studioQa.checklistUndefinedNote')}</p>
            )}

            {activeMarks.length > 0 && (
              <ul className="vyra-qa-marks-list" aria-label={translate('studioQa.marksListLabel')}>
                {activeMarks.map((mark) => (
                  <li key={mark.id} className="vyra-qa-marks-row">
                    <span className="vyra-type-mono-sm">{Math.round(mark.atSeconds)}s</span>
                    <TextInput
                      label={translate('studioQa.markNoteLabel')}
                      value={mark.note}
                      onChange={(event) => {
                        const note = event.target.value;
                        setMarksByItem((prev) => ({
                          ...prev,
                          [active.id]: (prev[active.id] ?? []).map((m) => (m.id === mark.id ? { ...m, note } : m)),
                        }));
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}

            <QaForm
              contentItemId={active.id}
              tenantId={active.tenantId}
              marks={activeMarks}
              checklistItems={activeChecklist}
              onSubmitted={() => {
                setActiveId(null);
                router.refresh();
              }}
            />
          </>
        )}
      </section>
    </div>
  );
}
