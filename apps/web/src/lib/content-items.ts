import 'server-only';
import { apiCall } from './api';
import { LANE_DEFINITIONS, laneForState, FAILED, BLOCKED, type LaneId } from './content-item-states';

/**
 * P21.05 AC-2 — "lane counts reflecting the server total rather than the
 * loaded page." `GET /content-items` (`api-contracts.md` §3.2) is
 * cursor-paginated with no dedicated count endpoint (NG1: no new API
 * resource this epic could add one with) — the only way to a real total is
 * to actually walk every page via `nextCursor`, which is what this does.
 * `MAX_PAGES` bounds it the same way §26.5 bounds board rendering itself
 * (200 cards before the board defers to the table) — a tenant's own content
 * operation is not unbounded, and this is a real fold over real pages, never
 * an estimate.
 */
const PAGE_LIMIT = 100;
const MAX_PAGES = 20; // 2,000 items — well beyond any single tenant's realistic in-flight + recent volume.

export interface ContentItemRow {
  id: string;
  state: string;
  campaignId: string | null;
  channel?: string;
  blockedReasonCode: string | null;
  stateEnteredAt?: string;
  updatedAt: string;
}

export async function fetchAllContentItems(cookieHeader: string): Promise<{ rows: ContentItemRow[]; truncated: boolean }> {
  const rows: ContentItemRow[] = [];
  let cursor: string | null = null;
  let truncated = false;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ limit: String(PAGE_LIMIT) });
    if (cursor) query.set('cursor', cursor);
    const result = await apiCall<{ data: ContentItemRow[]; nextCursor: string | null }>(
      'GET',
      `/content-items?${query.toString()}`,
      { cookieHeader },
    );
    rows.push(...result.body.data);
    cursor = result.body.nextCursor;
    if (!cursor) break;
    if (page === MAX_PAGES - 1) truncated = true;
  }

  return { rows, truncated };
}

export interface LaneCounts {
  readonly counts: Readonly<Record<LaneId, number>>;
  readonly problemsCount: number; // FAILED + BLOCKED — §26.2, neither has a lane of its own.
  readonly truncated: boolean;
}

export function computeLaneCounts(rows: readonly ContentItemRow[]): Omit<LaneCounts, 'truncated'> {
  const counts = Object.fromEntries(LANE_DEFINITIONS.map((l) => [l.id, 0])) as Record<LaneId, number>;
  let problemsCount = 0;
  for (const row of rows) {
    if (row.state === FAILED || row.state === BLOCKED) {
      problemsCount += 1;
      continue;
    }
    const lane = laneForState(row.state);
    if (lane) counts[lane] += 1;
  }
  return { counts, problemsCount };
}
