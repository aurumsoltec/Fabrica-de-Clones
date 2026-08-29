/**
 * ADR-0035 heavy family: TanStack Table (headless), complex data grids.
 *
 * A separate entry point (`@vyra/ui/grid`) from the main `@vyra/ui` barrel —
 * a screen that never renders a data grid must never bundle TanStack Table.
 * The plain `Table` primitive (`table/table.tsx`, no sorting/filtering/
 * pinning/virtualisation) stays in the main barrel; it has no TanStack
 * dependency and is the one most screens actually need.
 */
export * from './virtualizer';
export * from './data-grid';
