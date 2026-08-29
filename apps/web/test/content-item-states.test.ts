/**
 * §26.2 — the five-lane grouping shared by the dashboard pipeline summary
 * (P21.03) and the pipeline board (P21.05). `FAILED`/`BLOCKED` deliberately
 * get no lane.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_ITEM_STATES } from '@vyra/ui';
import { laneForState, LANE_DEFINITIONS, REVIEW_STATES, TERMINAL_STATES } from '../src/lib/content-item-states';

describe('P21.03/P21.05 — lane grouping matches §26.2 exactly', () => {
  it('groups all 21 states into exactly the five lanes plus two lane-less states', () => {
    const laned = CONTENT_ITEM_STATES.filter((s) => laneForState(s) !== null);
    const unlaned = CONTENT_ITEM_STATES.filter((s) => laneForState(s) === null);
    expect(laned).toHaveLength(19);
    expect(unlaned.sort()).toEqual(['BLOCKED', 'FAILED']);
  });

  it('"Your review" is exactly SCRIPT_REVIEW and VIDEO_REVIEW, sorted first in the lane list', () => {
    const yourReview = LANE_DEFINITIONS.find((l) => l.id === 'your-review');
    expect(yourReview?.states).toEqual(REVIEW_STATES);
    expect(LANE_DEFINITIONS[1]?.id).toBe('your-review');
  });

  it('every state maps to exactly one lane (no overlap)', () => {
    const seen = new Set<string>();
    for (const lane of LANE_DEFINITIONS) {
      for (const state of lane.states) {
        expect(seen.has(state), `"${state}" appears in more than one lane`).toBe(false);
        seen.add(state);
      }
    }
  });

  it('FAILED and BLOCKED are both terminal-ish but neither has a lane', () => {
    expect(laneForState('FAILED')).toBeNull();
    expect(laneForState('BLOCKED')).toBeNull();
  });

  it('TERMINAL_STATES matches the closed lane plus FAILED (which has no lane of its own)', () => {
    const closedLane = LANE_DEFINITIONS.find((l) => l.id === 'closed');
    expect(new Set(TERMINAL_STATES)).toEqual(new Set([...(closedLane?.states ?? []), 'FAILED']));
  });
});
