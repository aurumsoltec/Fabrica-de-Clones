import { describe, expect, it } from 'vitest';
import {
  AUTO_ADVANCE_PERMITTED, DURATION_TOKENS, LIST_REFLOW_MAX_ROWS, MOTION_PATTERNS,
  MOTION_SPECS, REDUCED_MOTION_DURATION_MS, motion, prefersReducedMotion,
  reducedMotionSubstitutions, shouldAnimateReflow, toTransition,
} from '../src/index';
import { setReducedMotion } from './support/setup';

/** P18.06 — motion primitives and the reduced-motion contract (§10). */

describe('AC-3 — the eight §10.5 patterns exist as reusable primitives', () => {
  it('every pattern has a spec', () => {
    for (const pattern of MOTION_PATTERNS) {
      expect(MOTION_SPECS, pattern).toHaveProperty(pattern);
      expect(MOTION_SPECS[pattern]().pattern).toBe(pattern);
    }
  });

  it('every spec animates only transform or opacity (AC-2)', () => {
    for (const pattern of MOTION_PATTERNS) {
      expect(['transform', 'opacity']).toContain(MOTION_SPECS[pattern]().property);
    }
  });

  it('renders as a CSS transition value', () => {
    const spec = MOTION_SPECS.dialog();
    expect(toTransition(spec)).toMatch(/^transform \d+ms cubic-bezier/);
  });

  it('AC-3 — list reflow is capped at 24 rows and disables beyond', () => {
    expect(LIST_REFLOW_MAX_ROWS).toBe(24);
    expect(shouldAnimateReflow(24, false)).toBe(true);
    expect(shouldAnimateReflow(25, false)).toBe(false);
  });
});

describe('AC-1 — durations and easings', () => {
  it('no spec exceeds 480ms', () => {
    for (const pattern of MOTION_PATTERNS) {
      expect(MOTION_SPECS[pattern]().durationMs, pattern).toBeLessThanOrEqual(480);
    }
  });

  it('enter/exit/move/drop each take their prescribed easing', () => {
    expect(motion('dialog', 'enter', 'transform').easing).toBe('cubic-bezier(0.16, 1, 0.3, 1)');
    expect(motion('dialog', 'exit', 'transform').easing).toBe('cubic-bezier(0.4, 0, 1, 1)');
    expect(motion('dialog', 'move', 'transform').easing).toBe('cubic-bezier(0.4, 0, 0.2, 1)');
    expect(motion('drag', 'drop', 'transform').easing).toBe('cubic-bezier(0.34, 1.56, 0.64, 1)');
  });
});

describe('AC-4 / AC-6 — the reduced-motion contract', () => {
  it('reads the live preference', () => {
    expect(prefersReducedMotion()).toBe(false);
    setReducedMotion(true);
    expect(prefersReducedMotion()).toBe(true);
  });

  it('AC-6 — under reduce, no animated primitive exceeds 1ms except opacity fades', () => {
    setReducedMotion(true);
    for (const pattern of MOTION_PATTERNS) {
      const spec = MOTION_SPECS[pattern]();
      if (spec.property === 'opacity') {
        // §10.4 — cross-fades stay at dur-fast: they carry no movement, and
        // removing them entirely makes state changes appear to teleport.
        expect(spec.durationMs, pattern).toBe(DURATION_TOKENS['dur-fast']);
      } else {
        expect(spec.durationMs, pattern).toBe(REDUCED_MOTION_DURATION_MS);
      }
    }
  });

  it('every transform-based pattern collapses to 1ms', () => {
    setReducedMotion(true);
    for (const pattern of MOTION_PATTERNS) {
      const spec = MOTION_SPECS[pattern]();
      if (spec.property === 'transform') expect(spec.durationMs).toBe(1);
    }
  });

  it('substitutes rather than removes', () => {
    const normal = reducedMotionSubstitutions(false);
    expect(normal).toEqual({
      glowLive: 'pulsing', skeleton: 'shimmer', chartDrawIn: 'animated', dragFly: 'animated',
    });

    const reduced = reducedMotionSubstitutions(true);
    expect(reduced.glowLive, 'glow-live becomes a static ring').toBe('static-ring');
    expect(reduced.skeleton, 'shimmer becomes a flat block').toBe('flat');
    expect(reduced.chartDrawIn, 'chart draw-in is skipped').toBe('skipped');
    expect(reduced.dragFly, 'drag keeps its keyboard equivalent').toBe('none-keyboard-equivalent');
  });

  it('disables list reflow entirely under reduce', () => {
    expect(shouldAnimateReflow(3, true)).toBe(false);
  });
});

describe('AC-5 — nothing auto-advances, reduced motion or not', () => {
  it('auto-advance is not permitted anywhere', () => {
    expect(AUTO_ADVANCE_PERMITTED).toBe(false);
  });
});
