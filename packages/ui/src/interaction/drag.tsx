'use client';

import {
  DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { animate } from 'motion/react';
import {
  createContext, useCallback, useContext, useMemo, useRef, useState,
  type KeyboardEvent, type ReactNode,
} from 'react';
import { translate } from '../i18n/strings';
import { prefersReducedMotion } from '../motion/motion';
import { EASING_TOKENS, DURATION_TOKENS } from '../tokens/scales';
import { ErrorState } from '../states/states';
import { cycleToValidTarget, IDLE_DRAG_STATE, type DragTarget, type KeyboardDragState } from './drag-intent';

/**
 * Drag-and-drop interaction primitives — §26.3, §26.4, FF-06 (P19.08).
 *
 * dnd-kit lives entirely inside this file and drives the **pointer** path
 * only. The keyboard path is a parallel, independently-built state machine
 * (`drag-intent.ts`) — dnd-kit's generic keyboard sensor moves by pixel
 * deltas and lets collision detection decide the target, which cannot
 * express "cycle only through valid targets, skip and announce the rest";
 * that is a product-specific interaction, not a coordinate problem. Both
 * paths converge on the same `onMoveIntent` callback, so a screen cannot
 * tell which one fired.
 */

/** §26.3 / §22.4 — touch requires a deliberate long-press before a drag starts. */
export const TOUCH_LONG_PRESS_MS = 200;

/** Motion's `ease` option wants a 4-number cubic-bezier tuple, not the CSS function string. */
function cubicBezierTuple(css: string): [number, number, number, number] {
  const numbers = css.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [0, 0, 1, 1];
  return [numbers[0]!, numbers[1]!, numbers[2]!, numbers[3]!];
}

export interface DragIntentProviderProps {
  targets: readonly DragTarget[];
  /** Resolves to whether the server accepted the move — FF-06: the primitive never decides. */
  onMoveIntent: (itemId: string, fromTargetId: string, toTargetId: string) => Promise<boolean>;
  children: ReactNode;
}

interface DragIntentContextValue {
  targets: readonly DragTarget[];
  keyboardState: KeyboardDragState;
  beginKeyboardDrag: (itemId: string, originTargetId: string) => void;
  moveKeyboard: (direction: 1 | -1) => void;
  commitKeyboardDrop: () => Promise<void>;
  cancelKeyboardDrag: () => void;
  announce: (message: string) => void;
  announcement: string;
  rejectedError: boolean;
  clearRejectedError: () => void;
  onMoveIntent: DragIntentProviderProps['onMoveIntent'];
  registerItemNode: (itemId: string, node: HTMLElement | null) => void;
}

const DragIntentContext = createContext<DragIntentContextValue | null>(null);

function useDragIntentContext(): DragIntentContextValue {
  const ctx = useContext(DragIntentContext);
  if (!ctx) throw new Error('Draggable/DropTarget must be used inside a DragIntentProvider');
  return ctx;
}

/**
 * The provider owns: the target list, the keyboard state machine, the
 * live-region announcement, and the optimistic-commit/revert flow — the same
 * flow whether the move started by pointer or by keyboard.
 */
export function DragIntentProvider({ targets, onMoveIntent, children }: DragIntentProviderProps) {
  const [keyboardState, setKeyboardState] = useState<KeyboardDragState>(IDLE_DRAG_STATE);
  const [announcement, setAnnouncement] = useState('');
  const [rejectedError, setRejectedError] = useState(false);
  const itemNodes = useRef(new Map<string, HTMLElement>());

  const announce = useCallback((message: string) => setAnnouncement(message), []);

  const registerItemNode = useCallback((itemId: string, node: HTMLElement | null) => {
    if (node) itemNodes.current.set(itemId, node);
    else itemNodes.current.delete(itemId);
  }, []);

  const beginKeyboardDrag = useCallback((itemId: string, originTargetId: string) => {
    const originIndex = targets.findIndex((t) => t.id === originTargetId);
    setKeyboardState({
      phase: 'lifted', itemId, originTargetId,
      currentTargetIndex: originIndex >= 0 ? originIndex : 0,
    });
    announce(translate('drag.lifted', undefined, { item: itemId }));
  }, [targets, announce]);

  const moveKeyboard = useCallback((direction: 1 | -1) => {
    setKeyboardState((state) => {
      if (state.phase !== 'lifted' || state.currentTargetIndex === null) return state;
      const nextIndex = cycleToValidTarget(targets, state.currentTargetIndex, direction);
      const target = targets[nextIndex];
      if (target) announce(translate('drag.movedTo', undefined, { target: target.label }));
      else announce(translate('drag.noValidTargets'));
      return { ...state, currentTargetIndex: nextIndex };
    });
  }, [targets, announce]);

  const runRevertAnimation = useCallback((itemId: string) => {
    if (prefersReducedMotion()) return;
    const node = itemNodes.current.get(itemId);
    if (!node) return;
    try {
      // §26.3 — "emphasized easing" back to origin; `ease-drop` is exactly
      // the §10.2 drop-intent easing already established for this pattern.
      // `animate`'s DOM-element overload types resolve loosely here (the
      // `motion` package's public types reference `framer-motion`, which is
      // not itself a direct dependency), so the animation options are
      // widened rather than fought — this call is a best-effort flourish;
      // the state revert above it is the actual AC-4 contract.
      const target = { transform: ['translate3d(8px, 8px, 0)', 'translate3d(0, 0, 0)'] };
      const options = {
        duration: DURATION_TOKENS['dur-base'] / 1000,
        ease: cubicBezierTuple(EASING_TOKENS['ease-drop']),
      };
      void (animate as (node: HTMLElement, target: unknown, options: unknown) => unknown)(node, target, options);
    } catch {
      // Best-effort visual flourish; the state revert below is the real contract.
    }
  }, []);

  const commitKeyboardDrop = useCallback(async () => {
    const state = keyboardState;
    if (state.phase !== 'lifted' || state.itemId === null || state.originTargetId === null || state.currentTargetIndex === null) return;
    const target = targets[state.currentTargetIndex];
    const itemId = state.itemId;
    const originTargetId = state.originTargetId;
    setKeyboardState(IDLE_DRAG_STATE);
    if (!target || !target.valid) {
      announce(translate('drag.cancelled'));
      return;
    }
    announce(translate('drag.dropped', undefined, { item: itemId, target: target.label }));
    const accepted = await onMoveIntent(itemId, originTargetId, target.id);
    if (!accepted) {
      runRevertAnimation(itemId);
      setRejectedError(true);
    }
  }, [keyboardState, targets, onMoveIntent, announce, runRevertAnimation]);

  const cancelKeyboardDrag = useCallback(() => {
    setKeyboardState(IDLE_DRAG_STATE);
    announce(translate('drag.cancelled'));
  }, [announce]);

  const clearRejectedError = useCallback(() => setRejectedError(false), []);

  // Pointer path — dnd-kit. Converges on the same commit flow.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: TOUCH_LONG_PRESS_MS, tolerance: 5 } }),
  );

  const onDragEnd = useCallback((event: DragEndEvent) => {
    const itemId = String(event.active.id);
    const targetId = event.over ? String(event.over.id) : null;
    if (!targetId) return;
    const target = targets.find((t) => t.id === targetId);
    if (!target || !target.valid) return;
    const originTargetId = String(event.active.data.current?.originTargetId ?? '');
    void (async () => {
      const accepted = await onMoveIntent(itemId, originTargetId, targetId);
      if (!accepted) {
        runRevertAnimation(itemId);
        setRejectedError(true);
      }
    })();
  }, [targets, onMoveIntent, runRevertAnimation]);

  const value = useMemo<DragIntentContextValue>(() => ({
    targets, keyboardState, beginKeyboardDrag, moveKeyboard, commitKeyboardDrop,
    cancelKeyboardDrag, announce, announcement, rejectedError, clearRejectedError,
    onMoveIntent, registerItemNode,
  }), [
    targets, keyboardState, beginKeyboardDrag, moveKeyboard, commitKeyboardDrop,
    cancelKeyboardDrag, announce, announcement, rejectedError, clearRejectedError,
    onMoveIntent, registerItemNode,
  ]);

  return (
    <DragIntentContext.Provider value={value}>
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        {rejectedError && (
          <ErrorState scope="region" code="validation_failed" onRetry={undefined} />
        )}
        {children}
        <div aria-live="assertive" className="vyra-drag-live-region" data-visually-hidden="true">
          {announcement}
        </div>
      </DndContext>
    </DragIntentContext.Provider>
  );
}

export interface DraggableProps {
  id: string;
  currentTargetId: string;
  draggable: boolean;
  /** AC-5 — required when `draggable` is false; announced on grab attempt, not silently refused. */
  nonDraggableReason?: string;
  children: ReactNode;
}

/**
 * A draggable item. `role="button"` because it is one — the drag starts from
 * an explicit, focusable, keyboard-operable control, not an implicit
 * pointer-only affordance.
 */
export function Draggable({ id, currentTargetId, draggable, nonDraggableReason, children }: DraggableProps) {
  const ctx = useDragIntentContext();
  const { attributes, listeners, setNodeRef, transform } = useDraggable({
    id, disabled: !draggable, data: { originTargetId: currentTargetId },
  });
  const lifted = ctx.keyboardState.phase === 'lifted' && ctx.keyboardState.itemId === id;
  const reduced = prefersReducedMotion();

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!draggable) {
        ctx.announce(translate('drag.notDraggable', undefined, { reason: nonDraggableReason ?? '' }));
        return;
      }
      if (lifted) void ctx.commitKeyboardDrop();
      else ctx.beginKeyboardDrag(id, currentTargetId);
      return;
    }
    if (!lifted) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { event.preventDefault(); ctx.moveKeyboard(1); }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { event.preventDefault(); ctx.moveKeyboard(-1); }
    if (event.key === 'Escape') { event.preventDefault(); ctx.cancelKeyboardDrag(); }
  };

  return (
    <div
      ref={(node) => { setNodeRef(node); ctx.registerItemNode(id, node); }}
      {...(draggable ? { ...attributes, ...listeners } : {})}
      role="button"
      tabIndex={0}
      aria-roledescription={translate('drag.instructions')}
      aria-disabled={!draggable || undefined}
      aria-pressed={lifted}
      data-lifted={lifted || undefined}
      onKeyDown={onKeyDown}
      style={
        transform && !reduced
          ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
          : undefined
      }
    >
      {children}
    </div>
  );
}

export interface DropTargetProps {
  target: DragTarget;
  children: ReactNode;
}

export function DropTarget({ target, children }: DropTargetProps) {
  const ctx = useDragIntentContext();
  const { setNodeRef, isOver } = useDroppable({ id: target.id, disabled: !target.valid });
  const isCurrentKeyboardTarget =
    ctx.keyboardState.phase === 'lifted' &&
    ctx.targets[ctx.keyboardState.currentTargetIndex ?? -1]?.id === target.id;

  return (
    <div
      ref={setNodeRef}
      data-drop-target={target.id}
      data-valid={target.valid}
      data-over={isOver || isCurrentKeyboardTarget || undefined}
      title={!target.valid ? target.invalidReason : undefined}
    >
      {children}
    </div>
  );
}
