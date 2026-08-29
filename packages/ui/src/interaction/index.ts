/**
 * ADR-0035 heavy family: dnd-kit, drag-and-drop for pipeline lanes and
 * calendar scheduling.
 *
 * A separate entry point (`@vyra/ui/drag`) from the main `@vyra/ui` barrel —
 * a screen with no drag interaction must never bundle dnd-kit.
 */
export * from './drag-intent';
export * from './drag';
