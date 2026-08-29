/**
 * ADR-0035 / P24.06 AC-3 — the route-level dynamic-import boundary, as a
 * static fitness check.
 *
 * The architectural fix: `packages/ui`'s light barrel (`src/index.ts`) no
 * longer re-exports the five heavy families named in ADR-0035's own closing
 * consequence ("the editor, grid and chart primitives... so a Portal user
 * never downloads the Studio script editor") plus the player and calendar
 * families P24.06's own AC-3 names. Each lives behind its own subpath
 * instead (`@vyra/ui/charts`, `@vyra/ui/grid`, `@vyra/ui/editor`,
 * `@vyra/ui/player`, `@vyra/ui/drag`, `@vyra/ui/calendar` —
 * `packages/ui/package.json`'s `exports` map), so a route that imports only
 * the light barrel never bundles Recharts, TanStack Table, Tiptap, dnd-kit
 * or the player/calendar weight, regardless of what any other route needs.
 *
 * This file is the corresponding *lint*, not the fix itself: it fails if
 * the light barrel ever re-exports a heavy module again (the boundary
 * silently regressing), and it fails if any `apps/web` source file imports
 * a heavy-family name from the bare `@vyra/ui` specifier instead of its
 * subpath (a screen bypassing the boundary the same way a raw library
 * import would — ADR-0035's own "consumed only through a packages/ui
 * primitive... caught by the same dependency lint that enforces FF-04").
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Every heavy family: its subpath, and the exported names that live only there (extend when a family gains an export). */
export const HEAVY_FAMILIES = {
  charts: {
    subpath: '@vyra/ui/charts',
    srcModules: ['./charts/series', './charts/palette', './charts/chart'],
    names: [
      'LineChart', 'MultiLineChart', 'AreaChart', 'BarChart', 'StackedBarChart',
      'Meter', 'Sparkline', 'CalendarHeatGrid', 'CHART_PRIMITIVES', 'ChartSeries',
      'seriesColour', 'seriesDash', 'seriesMarker', 'mergeSeriesRows',
      'assertNoCoercedGap', 'checkAdjacentSeriesDistinguishability',
    ],
  },
  grid: {
    subpath: '@vyra/ui/grid',
    srcModules: ['./grid/virtualizer', './grid/data-grid'],
    names: [
      'DataGrid', 'GridColumn', 'BulkAction', 'ColumnPinning', 'GridFilterChip', 'GridSort',
      'MAX_USER_PINS', 'computeVirtualRange', 'keyboardTargetIndex', 'scrollTopToReveal',
    ],
  },
  editor: {
    subpath: '@vyra/ui/editor',
    srcModules: ['./editor/schema', './editor/script-editor'],
    names: [
      'ScriptEditor', 'validateScriptDocument', 'countSpokenWords', 'serializeForSynthesis',
      'scriptSchema', 'HOOK_MAX_CHARS', 'SCRIPT_NODE_NAMES', 'SCRIPT_MARK_NAMES',
    ],
  },
  player: {
    subpath: '@vyra/ui/player',
    srcModules: ['./media/media-player', './media/waveform-player'],
    names: ['MediaPlayer', 'MediaComparisonPlayer', 'WaveformPlayer', 'WAVEFORM_HEIGHT_PX', 'MediaAnnotation'],
  },
  drag: {
    subpath: '@vyra/ui/drag',
    srcModules: ['./interaction/drag-intent', './interaction/drag'],
    names: ['DragIntentProvider', 'Draggable', 'DropTarget', 'cycleToValidTarget', 'TOUCH_LONG_PRESS_MS', 'DragTarget'],
  },
  calendar: {
    subpath: '@vyra/ui/calendar',
    srcModules: ['./calendar/calendar'],
    names: [
      'MonthGrid', 'WeekColumns', 'AgendaList', 'CalendarChip', 'CalendarTimezoneHeader',
      'CALENDAR_VIEWS', 'CalendarView', 'CalendarItem', 'buildMonthGrid', 'buildWeekDays',
      'prefersCoarsePointerBelowMd',
    ],
  },
};

/** AC-3 (barrel regression) — the light barrel must not re-export any heavy family's source module. */
export function checkBarrelBoundary(root) {
  const indexPath = join(root, 'packages/ui/src/index.ts');
  const source = readFileSync(indexPath, 'utf8');
  const violations = [];
  for (const [family, { srcModules }] of Object.entries(HEAVY_FAMILIES)) {
    for (const mod of srcModules) {
      if (source.includes(`from '${mod}'`)) {
        violations.push({ family, message: `packages/ui/src/index.ts still re-exports ${mod} (${family} family)` });
      }
    }
  }
  return violations;
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'test'].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) { out.push(...walk(full)); continue; }
    if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

/**
 * AC-3 (screen boundary) — no `apps/web` file imports a heavy-family name
 * from the bare `@vyra/ui` specifier. A named import list is inspected
 * per `import { ... } from '@vyra/ui';` statement (including multi-line
 * ones), so a name legitimately re-exported by two families never produces
 * a false positive from string containment alone.
 */
export function checkScreenBoundary(root, webSrcRelative = 'apps/web/src') {
  const violations = [];
  const importStatement = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s+'@vyra\/ui'/g;

  for (const file of walk(join(root, webSrcRelative))) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(importStatement)) {
      const names = match[1]
        .split(',')
        .map((n) => n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim())
        .filter(Boolean);
      for (const [family, { names: heavyNames, subpath }] of Object.entries(HEAVY_FAMILIES)) {
        for (const name of names) {
          if (heavyNames.includes(name)) {
            violations.push({
              file: file.slice(root.length + 1),
              name,
              family,
              message: `${file.slice(root.length + 1)} imports '${name}' (${family} family) from the bare '@vyra/ui' — use '${subpath}' instead`,
            });
          }
        }
      }
    }
  }
  return violations;
}

export function checkBundleBoundary(root) {
  return [...checkBarrelBoundary(root), ...checkScreenBoundary(root)];
}
