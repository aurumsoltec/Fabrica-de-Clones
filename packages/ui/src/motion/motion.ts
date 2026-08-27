import {
  ANIMATABLE_PROPERTIES, DURATION_TOKENS, EASING_TOKENS, LIST_REFLOW_MAX_ROWS,
  MOTION_INTENT_EASING, REDUCED_MOTION_DURATION_MS,
  type DurationTokenName, type MotionPattern,
} from '../tokens/scales';

/**
 * Motion primitives and the reduced-motion contract — §10 (P18.06).
 *
 * Motion is functional: it explains where something came from or where it went.
 * Every pattern below is a *transition between two states the user caused*;
 * none of them decorates, and none auto-advances (AC-5).
 */

/** Live preference read. Injected in tests via the matchMedia stub. */
export function prefersReducedMotion(): boolean {
  if (typeof globalThis.matchMedia !== 'function') return false;
  return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface MotionSpec {
  readonly property: (typeof ANIMATABLE_PROPERTIES)[number];
  readonly durationMs: number;
  readonly easing: string;
  /** The §10.5 pattern this came from, for the conformance harness. */
  readonly pattern: MotionPattern;
}

export type MotionIntent = keyof typeof MOTION_INTENT_EASING;

/**
 * Build a motion spec.
 *
 * §10.4 — under `prefers-reduced-motion: reduce` every duration collapses to
 * 1ms **except** opacity cross-fades, which stay at `dur-fast`. A cross-fade
 * carries no movement, so it does not trigger vestibular symptoms; removing it
 * entirely would make state changes appear to teleport, which is worse.
 */
export function motion(
  pattern: MotionPattern,
  intent: MotionIntent,
  property: (typeof ANIMATABLE_PROPERTIES)[number],
  duration: DurationTokenName = 'dur-base',
  reduced = prefersReducedMotion(),
): MotionSpec {
  const easing = EASING_TOKENS[MOTION_INTENT_EASING[intent]];

  if (reduced) {
    const isOpacityFade = property === 'opacity';
    return {
      property,
      durationMs: isOpacityFade ? DURATION_TOKENS['dur-fast'] : REDUCED_MOTION_DURATION_MS,
      easing,
      pattern,
    };
  }

  return { property, durationMs: DURATION_TOKENS[duration], easing, pattern };
}

/** Render a spec as a CSS `transition` value. */
export const toTransition = (spec: MotionSpec): string =>
  `${spec.property} ${spec.durationMs}ms ${spec.easing}`;

/**
 * The eight §10.5 patterns, as reusable specs.
 *
 * Each names the property it animates, so the motion lint has nothing to catch:
 * a pattern cannot animate `height` because the type does not permit it.
 */
export const MOTION_SPECS: Record<MotionPattern, (reduced?: boolean) => MotionSpec> = {
  reveal: (r) => motion('reveal', 'enter', 'opacity', 'dur-fast', r),
  drawer: (r) => motion('drawer', 'enter', 'transform', 'dur-slow', r),
  dialog: (r) => motion('dialog', 'enter', 'transform', 'dur-base', r),
  'state-change': (r) => motion('state-change', 'move', 'opacity', 'dur-fast', r),
  'value-change': (r) => motion('value-change', 'move', 'opacity', 'dur-fast', r),
  live: (r) => motion('live', 'move', 'opacity', 'dur-slowest', r),
  drag: (r) => motion('drag', 'drop', 'transform', 'dur-base', r),
  'list-reflow': (r) => motion('list-reflow', 'move', 'transform', 'dur-fast', r),
};

/**
 * §10.5 — list reflow is capped at 24 animated rows and disables beyond that.
 *
 * Animating 500 rows is both useless and a frame-rate cliff; past the cap the
 * list simply reorders.
 */
export const shouldAnimateReflow = (rowCount: number, reduced = prefersReducedMotion()): boolean =>
  !reduced && rowCount <= LIST_REFLOW_MAX_ROWS;

/**
 * §10.4 — the reduced-motion substitutions.
 *
 * `glow-live` becomes a static ring, skeleton shimmer becomes a flat block, and
 * chart draw-in is skipped. Each is a *substitution*, not a removal: the
 * information the motion carried still has to reach the user.
 */
export interface ReducedMotionSubstitutions {
  readonly glowLive: 'pulsing' | 'static-ring';
  readonly skeleton: 'shimmer' | 'flat';
  readonly chartDrawIn: 'animated' | 'skipped';
  readonly dragFly: 'animated' | 'none-keyboard-equivalent';
}

export function reducedMotionSubstitutions(
  reduced = prefersReducedMotion(),
): ReducedMotionSubstitutions {
  return reduced
    ? {
        glowLive: 'static-ring',
        skeleton: 'flat',
        chartDrawIn: 'skipped',
        // Drag keeps its keyboard equivalent; only the fly animation goes.
        dragFly: 'none-keyboard-equivalent',
      }
    : { glowLive: 'pulsing', skeleton: 'shimmer', chartDrawIn: 'animated', dragFly: 'animated' };
}

/**
 * §10.6 — nothing auto-advances anywhere in the product, reduced motion or not.
 *
 * Exported as a constant so the conformance harness can assert it rather than
 * relying on nobody having added a carousel.
 */
export const AUTO_ADVANCE_PERMITTED = false;
