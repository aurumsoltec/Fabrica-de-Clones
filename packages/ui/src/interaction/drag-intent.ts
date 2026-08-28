/**
 * Drag-as-intent — §26.3, §26.4, FF-06 (P19.08).
 *
 * Pure state/logic, independent of dnd-kit or the DOM: a drag never mutates
 * domain state. It produces an *intent* — "move item X to target Y" — that
 * the caller's `onMoveIntent` reports upstream; the workflow engine is the
 * only thing that actually decides (FF-06). Kept pure so the keyboard-cycle
 * and revert semantics are unit-testable without a pointer or a DOM.
 */

export interface DragTarget {
  readonly id: string;
  readonly label: string;
  /** Supplied by the caller as data — the primitive never derives permission itself (AC-1). */
  readonly valid: boolean;
  /** Required when `valid` is false and this target is reachable via keyboard cycling. */
  readonly invalidReason?: string;
}

/**
 * §26.4 — arrow-key cycling. Invalid targets are skipped (never becomes the
 * "current" target while cycling); wraps around; returns the starting index
 * unchanged when no valid target exists anywhere in the set.
 */
export function cycleToValidTarget(
  targets: readonly DragTarget[], fromIndex: number, direction: 1 | -1,
): number {
  if (targets.length === 0) return fromIndex;
  let index = fromIndex;
  for (let step = 0; step < targets.length; step += 1) {
    index = (index + direction + targets.length) % targets.length;
    if (targets[index]!.valid) return index;
  }
  return fromIndex;
}

export type KeyboardDragPhase = 'idle' | 'lifted';

export interface KeyboardDragState {
  readonly phase: KeyboardDragPhase;
  readonly itemId: string | null;
  readonly originTargetId: string | null;
  readonly currentTargetIndex: number | null;
}

export const IDLE_DRAG_STATE: KeyboardDragState = {
  phase: 'idle', itemId: null, originTargetId: null, currentTargetIndex: null,
};

/** The count of `valid` targets — used to decide whether a lift can even begin. */
export const hasAnyValidTarget = (targets: readonly DragTarget[]): boolean =>
  targets.some((t) => t.valid);
