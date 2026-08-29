/**
 * P22.04 AC-1 — the real 7-value `knowledge_source.status` never throws
 * `UnknownStatusError` against the already-built P19.06 5-value vocabulary.
 */
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_STATES } from '@vyra/ui';
import { toClosedSetStatus } from '../src/lib/knowledge-status';

const CLOSED_SET = new Set(KNOWLEDGE_STATES);

describe('toClosedSetStatus', () => {
  const REAL_STATUSES = ['received', 'parsing', 'chunking', 'embedding', 'ready', 'failed', 'superseded'];

  it('maps every real backend status to a value in the closed set', () => {
    for (const real of REAL_STATUSES) {
      expect(CLOSED_SET.has(toClosedSetStatus(real))).toBe(true);
    }
  });

  it('never maps a failed source to anything but failed', () => {
    expect(toClosedSetStatus('failed')).toBe('failed');
  });
});
