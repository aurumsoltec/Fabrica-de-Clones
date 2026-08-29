/** P21.05 AC-2 — lane count aggregation over the (fully-paginated) dataset. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { computeLaneCounts, type ContentItemRow } from '../src/lib/content-items';

function row(state: string): ContentItemRow {
  return { id: crypto.randomUUID(), state, campaignId: null, blockedReasonCode: null, updatedAt: new Date().toISOString() };
}

describe('P21.05 AC-2/AC-3 — computeLaneCounts', () => {
  it('groups rows into the five lanes and counts FAILED/BLOCKED separately as "problems", never inside a lane', () => {
    const rows = [
      row('REQUESTED'),
      row('SCRIPT_REVIEW'),
      row('VIDEO_REVIEW'),
      row('RENDERING'),
      row('READY'),
      row('PUBLISHED'),
      row('FAILED'),
      row('BLOCKED'),
    ];
    const { counts, problemsCount } = computeLaneCounts(rows);
    expect(counts.requested).toBe(1);
    expect(counts['your-review']).toBe(2);
    expect(counts['in-production']).toBe(1);
    expect(counts['ready-scheduled']).toBe(1);
    expect(counts.closed).toBe(1);
    expect(problemsCount).toBe(2);
    // Sum of laned counts + problems === total rows: nothing silently dropped.
    const laneTotal = Object.values(counts).reduce((a, b) => a + b, 0);
    expect(laneTotal + problemsCount).toBe(rows.length);
  });

  it('an empty dataset produces all-zero counts', () => {
    const { counts, problemsCount } = computeLaneCounts([]);
    expect(Object.values(counts).every((c) => c === 0)).toBe(true);
    expect(problemsCount).toBe(0);
  });
});
