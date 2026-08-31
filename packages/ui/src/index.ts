/**
 * @vyra/ui — VYRA Design System (P18).
 *
 * Tokens are the contract between VYRA_PRODUCT_EXPERIENCE.md and this package.
 * Components consume the semantic layer only; the token lint enforces it.
 *
 * ADR-0035 / P24.06 — this is the **light** barrel. The heavy families
 * (chart, grid, editor, player, drag, and calendar — which itself depends on
 * drag, `calendar/calendar.tsx`'s own `DragIntentProvider`/`Draggable`/
 * `DropTarget` usage) are deliberately absent from it and live behind their
 * own entry points instead: `@vyra/ui/charts`, `@vyra/ui/grid`,
 * `@vyra/ui/editor`, `@vyra/ui/player`, `@vyra/ui/drag`, `@vyra/ui/calendar`
 * (see each family's own `index.ts`, and `package.json`'s `exports` map).
 * A screen imports one of those directly — never through this file — so
 * that a route which never renders a chart/grid/editor/player/drag/calendar
 * never bundles Recharts/TanStack Table/Tiptap/dnd-kit or the player's own
 * weight. `scripts/fitness/lib/bundle-boundary.mjs` is the static check that
 * keeps this true: it fails if this file ever re-exports one of the heavy
 * modules again, and it fails if a screen imports a heavy family it has no
 * declared need for.
 */
export * from './tokens/primitives';
export * from './tokens/semantics';
export * from './tokens/css';
export * from './tokens/scales';
export * from './tokens/contrast';
export { vyraTailwindPreset } from './tokens/tailwind-preset';
export * from './icons/icon';
export * from './icons/semantic';
export * from './icons/auth-glyphs';
export * from './primitives/surface';
export * from './primitives/controls';
export * from './primitives/combobox';
export * from './i18n/strings';
export * from './motion/motion';
export * from './layout/layout';
export * from './primitives/live-indicator';
export * from './status/status-table';
export * from './status/status-chip';
export * from './status/time';
export * from './overlays/overlay';
export * from './feedback/feedback';
export * from './forms/error-map';
export * from './forms/form';
export * from './states/states';
export * from './table/table';
export * from './tokens/viz';
export * from './tokens/auth';
export * from './media/signed-url';
export * from './media/upload';
export * from './shell/route-manifest';
export * from './shell/sensitive-actions';
export * from './overlays/mfa-reassertion';
export * from './control/status-board';
export * from './control/role-matrix';
export * from './control/impact-preview';
export * from './control/ledger';
export * from './control/append-only-assertion';
export * from './control/cost';
export * from './control/providers';
export * from './control/token-display-assertion';
export * from './control/audit';
export * from './shell/app-shell';
export * from './shell/nav-rail';
export * from './shell/command-palette';
export * from './shell/notification-centre';
export * from './shell/account-session';
export * from './shell/responsive-shell';
export * from './shell/global-banners';
export * from './shell/global-surfaces';
