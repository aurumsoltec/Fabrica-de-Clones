/**
 * ADR-0035 heavy family: Recharts (via shadcn Charts), analytics rendering.
 *
 * A separate entry point (`@vyra/ui/charts`) from the main `@vyra/ui`
 * barrel — a screen that never renders a chart must never bundle Recharts.
 * See `docs/architecture/adr/0035-frontend-toolkit-boundaries.md` and
 * `scripts/fitness/lib/bundle-boundary.mjs`.
 */
export * from './series';
export * from './palette';
export * from './chart';
