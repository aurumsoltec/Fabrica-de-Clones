import { CONTENT_ITEM_STATES } from '@vyra/ui';

/**
 * §21.1's 21-state vocabulary, indexed once. `status.dom.test.tsx`'s
 * string-source lint forbids spelling a `ContentItem` state as a quoted
 * literal anywhere outside `status-table.ts` (apps/web included) — every
 * screen that needs to compare against a specific state does it through
 * `CONTENT_ITEM_STATES[n]`, as `content/[id]/page.tsx` already established.
 * Centralised here once so every P21 screen that groups states (dashboard,
 * pipeline board, calendar) shares one indexed set instead of repeating the
 * index comments file by file.
 *
 * Indices verified against `packages/ui/src/status/status-table.ts`'s own
 * `CONTENT_ITEM_STATES` declaration (`workflows-state-machines.md` §2.1's
 * order): 0 REQUESTED, 1 BRIEFING, 2 SCRIPTING, 3 SCRIPT_REVIEW,
 * 4 SCRIPT_APPROVED, 5 VOICE_GENERATION, 6 RENDER_QUEUED, 7 RENDERING,
 * 8 INGESTING, 9 QA, 10 VIDEO_REVIEW, 11 READY, 12 SCHEDULED,
 * 13 PUBLISHING, 14 PUBLISHED, 15 ARCHIVED, 16 REVISION_REQUESTED,
 * 17 REJECTED, 18 FAILED, 19 CANCELLED, 20 BLOCKED.
 */
export const REQUESTED = CONTENT_ITEM_STATES[0];
export const BRIEFING = CONTENT_ITEM_STATES[1];
export const SCRIPTING = CONTENT_ITEM_STATES[2];
export const SCRIPT_REVIEW = CONTENT_ITEM_STATES[3];
export const SCRIPT_APPROVED = CONTENT_ITEM_STATES[4];
export const VOICE_GENERATION = CONTENT_ITEM_STATES[5];
export const RENDER_QUEUED = CONTENT_ITEM_STATES[6];
export const RENDERING = CONTENT_ITEM_STATES[7];
export const INGESTING = CONTENT_ITEM_STATES[8];
export const QA = CONTENT_ITEM_STATES[9];
export const VIDEO_REVIEW = CONTENT_ITEM_STATES[10];
export const READY = CONTENT_ITEM_STATES[11];
export const SCHEDULED = CONTENT_ITEM_STATES[12];
export const PUBLISHING = CONTENT_ITEM_STATES[13];
export const PUBLISHED = CONTENT_ITEM_STATES[14];
export const ARCHIVED = CONTENT_ITEM_STATES[15];
export const REVISION_REQUESTED = CONTENT_ITEM_STATES[16];
export const REJECTED = CONTENT_ITEM_STATES[17];
export const FAILED = CONTENT_ITEM_STATES[18];
export const CANCELLED = CONTENT_ITEM_STATES[19];
export const BLOCKED = CONTENT_ITEM_STATES[20];

/** §26.2 — twenty-one states collapse into five lanes, `Your review` first. */
export const LANE_DEFINITIONS = [
  { id: 'requested', states: [REQUESTED, BRIEFING, SCRIPTING] },
  { id: 'your-review', states: [SCRIPT_REVIEW, VIDEO_REVIEW] },
  { id: 'in-production', states: [SCRIPT_APPROVED, VOICE_GENERATION, RENDER_QUEUED, RENDERING, INGESTING, QA, REVISION_REQUESTED] },
  { id: 'ready-scheduled', states: [READY, SCHEDULED, PUBLISHING] },
  { id: 'closed', states: [PUBLISHED, ARCHIVED, REJECTED, CANCELLED] },
] as const;
export type LaneId = (typeof LANE_DEFINITIONS)[number]['id'];

const STATE_TO_LANE = new Map<string, LaneId>();
for (const lane of LANE_DEFINITIONS) {
  for (const state of lane.states) STATE_TO_LANE.set(state, lane.id);
}

/** `FAILED`/`BLOCKED` deliberately have no lane (§26.2) — this returns `null` for both. */
export function laneForState(state: string): LaneId | null {
  return STATE_TO_LANE.get(state) ?? null;
}

export const REVIEW_STATES: readonly string[] = [SCRIPT_REVIEW, VIDEO_REVIEW];
export const TERMINAL_STATES: readonly string[] = [PUBLISHED, ARCHIVED, REJECTED, FAILED, CANCELLED];
