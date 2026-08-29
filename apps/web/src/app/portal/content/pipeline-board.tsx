'use client';

import Link from 'next/link';
import { Card, StatusChip, Timestamp, translate, BLOCKED_REASON_TABLE, type BlockedReason, type StringKey } from '@vyra/ui';
import { DragIntentProvider, Draggable } from '@vyra/ui/drag';
import { LANE_DEFINITIONS, BLOCKED, type LaneId } from '../../../lib/content-item-states';
import type { ContentItemRow } from '../../../lib/content-items';
import { BlockedReasonBanner } from '../../../components/blocked-reason-banner';

/**
 * §26.2/§31.5 `PipelineBoard` — five lanes (`Your review` first) plus, always
 * visible and never hidden in a secondary tab, the problems section for
 * `FAILED`/`BLOCKED` (AC-3). §26.5 caps rendering at 200 cards, matching
 * `fetchAllContentItems`'s own pagination cap upstream.
 *
 * AC-5 — drag is disabled everywhere on the Portal board: the client's only
 * pipeline write is scheduling a `READY` item, which happens in the
 * calendar or the item drawer, not here. `targets={[]}` means no drop is
 * ever valid; every card still renders through the real `Draggable`
 * primitive with `draggable={false}` so a grab attempt is announced
 * (`P19.08` AC-5), not silently ignored.
 */

const LANE_LABEL_KEY: Readonly<Record<LaneId, StringKey>> = {
  requested: 'dashboard.laneRequested',
  'your-review': 'dashboard.laneYourReview',
  'in-production': 'dashboard.laneInProduction',
  'ready-scheduled': 'dashboard.laneReadyScheduled',
  closed: 'dashboard.laneClosed',
};

function isKnownBlockedReason(code: string | null | undefined): code is BlockedReason {
  return !!code && code in BLOCKED_REASON_TABLE;
}

function ContentCard({ row }: { row: ContentItemRow }) {
  return (
    <Draggable id={row.id} currentTargetId="board" draggable={false} nonDraggableReason={translate('pipeline.notDraggableReason')}>
      <Card variant="object" independentlyActionable>
        <Link href={`/portal/content/${row.id}`} className="vyra-pipeline-card-link">
          <StatusChip vocabulary="contentItem" state={row.state} />
          <Timestamp value={row.updatedAt} />
        </Link>
      </Card>
    </Draggable>
  );
}

export function PipelineBoard({
  lanes,
  problems,
}: {
  lanes: Readonly<Record<LaneId, readonly ContentItemRow[]>>;
  problems: readonly ContentItemRow[];
}) {
  return (
    <DragIntentProvider targets={[]} onMoveIntent={async () => false}>
      <div className="vyra-pipeline-board" data-layout="L-board">
        {problems.length > 0 && (
          <section id="vyra-pipeline-problems" className="vyra-pipeline-lane vyra-pipeline-lane-problems" data-tone="danger">
            <header>
              <h2 className="vyra-type-heading-sm">{translate('pipeline.problemsLaneTitle')}</h2>
              <span className="vyra-type-mono-sm">{problems.length}</span>
            </header>
            <ul>
              {problems.map((row) => (
                <li key={row.id}>
                  <ContentCard row={row} />
                  {row.state === BLOCKED && isKnownBlockedReason(row.blockedReasonCode) && (
                    <BlockedReasonBanner reason={row.blockedReasonCode} />
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {LANE_DEFINITIONS.map((lane) => (
          <section key={lane.id} className="vyra-pipeline-lane">
            <header>
              <h2 className="vyra-type-heading-sm">{translate(LANE_LABEL_KEY[lane.id])}</h2>
              <span className="vyra-type-mono-sm">{lanes[lane.id].length}</span>
            </header>
            {lanes[lane.id].length === 0 ? (
              <p className="vyra-type-body-sm">{translate('pipeline.laneEmpty')}</p>
            ) : (
              <ul>
                {lanes[lane.id].map((row) => (
                  <li key={row.id}>
                    <ContentCard row={row} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </DragIntentProvider>
  );
}
