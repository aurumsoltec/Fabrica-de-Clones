'use client';

import {
  useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode,
} from 'react';
import {
  getCoreRowModel, getSortedRowModel, useReactTable,
  type ColumnDef, type SortingState,
} from '@tanstack/react-table';
import { Checkbox, SegmentedControl } from '../primitives/controls';
import { Overlay } from '../overlays/overlay';
import { translate } from '../i18n/strings';
import { TRUNCATION, type Truncation } from '../table/table';
import { DEFAULT_VIRTUALISATION_THRESHOLD, computeVirtualRange, keyboardTargetIndex, scrollTopToReveal } from './virtualizer';
import type { DensityMode } from '../tokens/scales';

/**
 * The data-grid primitive — §14.1-§14.5 (P19.03, P19.04).
 *
 * TanStack Table is headless and lives entirely behind this file: no
 * `ColumnDef`, `SortingState`, `Row` or any other TanStack type is exported.
 * A caller sees `GridColumn`, `GridSort`, `GridSelection` — VYRA shapes only.
 *
 * Filtering and URL round-trip are scoping decisions, not omissions: §14.3
 * puts "filter state is in the URL" and building filter predicates is a
 * screen/data concern (routing, query params) that a primitive with props
 * cannot own without a data fetch (NG1). The grid receives already-filtered
 * `rows` and a purely presentational `activeFilters` chip list; the caller
 * (which owns the route) is what writes sort/columns/filters to the URL from
 * `onSortChange` / `onColumnsChange` / the filter callbacks below.
 */

export { TRUNCATION };
export type { Truncation };

export interface GridColumn<Row> {
  readonly id: string;
  readonly header: string;
  readonly truncation: Truncation;
  readonly numeric?: boolean;
  readonly identifier?: boolean;
  readonly sortable?: boolean;
  readonly render: (row: Row) => ReactNode;
  /** Required when truncation is not `none` (§14.5). */
  readonly recover?: (row: Row) => string;
  /** Sort/compare value; defaults to whatever `render` returns being stringified. */
  readonly sortValue?: (row: Row) => string | number;
  /** §14.3 — the actions column and the first column pin by default and cannot be unpinned. */
  readonly pinnable?: boolean;
}

export interface GridSort {
  readonly columnId: string;
  readonly direction: 'asc' | 'desc';
}

export interface GridFilterChip {
  readonly id: string;
  readonly label: string;
}

export type ColumnVisibility = Readonly<Record<string, boolean>>;
export type ColumnPinning = Readonly<{ left: readonly string[]; right: readonly string[] }>;

/** §14.3 — up to 3 user-added pins, beyond the mandatory first/actions columns. */
export const MAX_USER_PINS = 3;

export interface BulkAction<Row> {
  readonly id: string;
  readonly label: string;
  readonly isValidForRow: (row: Row) => boolean;
  readonly onRun: (rows: readonly Row[]) => void;
}

export interface DataGridProps<Row> {
  caption: string;
  columns: ReadonlyArray<GridColumn<Row>>;
  /** Already filtered by the caller — see the file-level note on filtering scope. */
  rows: readonly Row[];
  rowKey: (row: Row) => string;

  sort?: GridSort | null;
  onSortChange?: (sort: GridSort | null) => void;

  activeFilters?: readonly GridFilterChip[];
  onRemoveFilter?: (id: string) => void;
  onClearFilters?: () => void;

  columnVisibility?: ColumnVisibility;
  onColumnVisibilityChange?: (next: ColumnVisibility) => void;
  columnOrder?: readonly string[];
  onColumnOrderChange?: (next: readonly string[]) => void;
  columnPinning?: ColumnPinning;
  onColumnPinningChange?: (next: ColumnPinning) => void;

  /** §14.3 AC-4 — selection is always scoped to the loaded page; there is no "select all pages". */
  selection?: ReadonlySet<string>;
  onSelectionChange?: (next: ReadonlySet<string>) => void;
  bulkActions?: ReadonlyArray<BulkAction<Row>>;

  onOpenRow?: (row: Row) => void;
  onOpenRowFullPage?: (row: Row) => void;

  density?: DensityMode;
  onDensityChange?: (next: DensityMode) => void;

  /** AC-1 — engages above this many rows; default 200 (§14.4). */
  virtualisationThreshold?: number;
  rowHeightPx?: number;
  viewportHeightPx?: number;

  status?: 'ready' | 'loading' | 'empty' | 'filtered-empty' | 'error';
  statusSlot?: ReactNode;
}

function defaultPinning(columns: readonly { id: string; pinnable?: boolean }[]): ColumnPinning {
  const first = columns[0];
  const actions = columns.find((c) => c.id === 'actions');
  return {
    left: first ? [first.id] : [],
    right: actions ? [actions.id] : [],
  };
}

export function DataGrid<Row>({
  caption, columns, rows, rowKey,
  sort = null, onSortChange,
  activeFilters = [], onRemoveFilter, onClearFilters,
  columnVisibility, onColumnVisibilityChange,
  columnOrder, onColumnOrderChange,
  columnPinning, onColumnPinningChange,
  selection, onSelectionChange, bulkActions = [],
  onOpenRow, onOpenRowFullPage,
  density = 'comfortable', onDensityChange,
  virtualisationThreshold = DEFAULT_VIRTUALISATION_THRESHOLD,
  rowHeightPx = 44, viewportHeightPx = 480,
  status = 'ready', statusSlot,
}: DataGridProps<Row>) {
  const resolvedVisibility = columnVisibility ?? Object.fromEntries(columns.map((c) => [c.id, true]));
  const resolvedOrder = columnOrder ?? columns.map((c) => c.id);
  const resolvedPinning = columnPinning ?? defaultPinning(columns);
  const resolvedSelection = selection ?? new Set<string>();

  for (const column of columns) {
    if (column.truncation !== 'none' && !column.recover) {
      throw new Error(
        `§14.5: grid column "${column.id}" truncates but declares no recovery. ` +
          `A truncated cell must be recoverable through a tooltip, drawer or copy action.`,
      );
    }
  }

  // ── TanStack Table, entirely internal ─────────────────────────────────────
  const tanColumns = useMemo<ColumnDef<Row, unknown>[]>(
    () =>
      columns.map((column) => ({
        id: column.id,
        accessorFn: (row: Row) => (column.sortValue ? column.sortValue(row) : String(column.render(row))),
        header: column.header,
        enableSorting: column.sortable ?? false,
      })),
    [columns],
  );

  const tanSorting: SortingState = sort ? [{ id: sort.columnId, desc: sort.direction === 'desc' }] : [];

  const table = useReactTable({
    data: rows as Row[],
    columns: tanColumns,
    state: { sorting: tanSorting },
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(tanSorting) : updater;
      const first = next[0];
      onSortChange?.(first ? { columnId: first.id, direction: first.desc ? 'desc' : 'asc' } : null);
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (row) => rowKey(row),
    manualSorting: false,
  });

  const orderedVisibleColumns = resolvedOrder
    .filter((id) => resolvedVisibility[id] !== false)
    .map((id) => columns.find((c) => c.id === id))
    .filter((c): c is GridColumn<Row> => c !== undefined);

  const tableRows = table.getRowModel().rows;
  const rowCount = tableRows.length;

  // ── Virtualisation (P19.04 AC-1..AC-3) ────────────────────────────────────
  const virtualised = rowCount > virtualisationThreshold;
  const [scrollTop, setScrollTop] = useState(0);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const [announcement, setAnnouncement] = useState('');

  const range = virtualised
    ? computeVirtualRange(rowCount, rowHeightPx, scrollTop, viewportHeightPx)
    : { startIndex: 0, endIndex: rowCount - 1, paddingTopPx: 0, paddingBottomPx: 0 };

  const focusRow = useCallback((index: number) => {
    if (index < 0 || index >= rowCount) return;
    setFocusedIndex(index);
    if (virtualised && scrollRef.current) {
      const next = scrollTopToReveal(index, rowHeightPx, viewportHeightPx, scrollRef.current.scrollTop);
      if (next !== scrollRef.current.scrollTop) {
        scrollRef.current.scrollTop = next;
        setScrollTop(next);
      }
    }
    setAnnouncement(translate('grid.rowPosition', undefined, { index: index + 1, count: rowCount }));
  }, [rowCount, rowHeightPx, viewportHeightPx, virtualised]);

  // AC-3 — the row must be rendered before focus moves. An effect (not an
  // imperative rAF) is what guarantees that: it runs after the range state
  // above has committed and the target row exists in the DOM. Skipped on
  // mount: a grid must never steal page focus just by appearing.
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    bodyRef.current?.querySelector<HTMLElement>(`[data-row-index="${focusedIndex}"]`)?.focus();
    // range is derived fresh each render (not memoised), so it is deliberately
    // omitted from the dependency array — only its two index values matter.
  }, [focusedIndex, range.startIndex, range.endIndex]);

  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const pageSize = Math.max(1, Math.floor(viewportHeightPx / rowHeightPx));
    const target = keyboardTargetIndex(event.key, focusedIndex, rowCount, pageSize);
    if (target !== undefined) {
      event.preventDefault();
      focusRow(target);
      return;
    }
    if (event.key === 'Enter' && onOpenRow && tableRows[focusedIndex]) {
      event.preventDefault();
      onOpenRow(tableRows[focusedIndex]!.original);
    }
  };

  // ── Selection (AC-4, AC-5) ─────────────────────────────────────────────────
  const lastShiftAnchor = useRef<number | null>(null);
  const toggleRow = (index: number, shiftKey: boolean) => {
    if (!onSelectionChange) return;
    const key = tableRows[index]!.id;
    const next = new Set(resolvedSelection);
    if (shiftKey && lastShiftAnchor.current !== null) {
      const lo = Math.min(lastShiftAnchor.current, index);
      const hi = Math.max(lastShiftAnchor.current, index);
      for (let i = lo; i <= hi; i += 1) next.add(tableRows[i]!.id);
    } else if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    lastShiftAnchor.current = index;
    onSelectionChange(next);
  };

  const allLoadedSelected = rowCount > 0 && tableRows.every((r) => resolvedSelection.has(r.id));
  const toggleAllLoaded = () => {
    if (!onSelectionChange) return;
    onSelectionChange(allLoadedSelected ? new Set() : new Set(tableRows.map((r) => r.id)));
  };

  const selectedRows = tableRows.filter((r) => resolvedSelection.has(r.id)).map((r) => r.original);
  const availableBulkActions = bulkActions.filter(
    (action) => selectedRows.length > 0 && selectedRows.every((row) => action.isValidForRow(row)),
  );

  // ── Column pinning (§14.3 — up to 3 user pins) ────────────────────────────
  const userPinCount = resolvedPinning.left.length + resolvedPinning.right.length
    - (columns[0] ? 1 : 0) - (columns.find((c) => c.id === 'actions') ? 1 : 0);

  const pinColumn = (id: string, side: 'left' | 'right') => {
    if (!onColumnPinningChange) return;
    const isDefaultPin = id === columns[0]?.id || id === 'actions';
    if (isDefaultPin) return;
    const already = resolvedPinning.left.includes(id) || resolvedPinning.right.includes(id);
    if (!already && userPinCount >= MAX_USER_PINS) return;
    const left = resolvedPinning.left.filter((c) => c !== id);
    const right = resolvedPinning.right.filter((c) => c !== id);
    if (already) {
      onColumnPinningChange({ left, right });
    } else if (side === 'left') {
      onColumnPinningChange({ left: [...left, id], right });
    } else {
      onColumnPinningChange({ left, right: [...right, id] });
    }
  };

  const moveColumn = (id: string, delta: number) => {
    if (!onColumnOrderChange) return;
    const order = [...resolvedOrder];
    const index = order.indexOf(id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    onColumnOrderChange(order);
  };

  const [columnPanelOpen, setColumnPanelOpen] = useState(false);

  return (
    <div className="vyra-data-grid" data-status={status} data-density={density} data-virtualised={virtualised}>
      {(activeFilters.length > 0 || onColumnVisibilityChange || onDensityChange) && (
        <div className="vyra-grid-toolbar">
          {activeFilters.length > 0 && (
            <div className="vyra-grid-filters">
              {activeFilters.map((chip) => (
                <button
                  key={chip.id} type="button" className="vyra-filter-chip"
                  onClick={() => onRemoveFilter?.(chip.id)}
                  aria-label={translate('grid.removeFilter', undefined, { label: chip.label })}
                >
                  {chip.label}
                </button>
              ))}
              {onClearFilters && (
                <button type="button" className="vyra-button vyra-button-ghost" onClick={onClearFilters}>
                  {translate('grid.clearFilters')}
                </button>
              )}
            </div>
          )}
          {onColumnVisibilityChange && (
            <>
              <button type="button" className="vyra-button vyra-button-secondary" onClick={() => setColumnPanelOpen(true)}>
                {translate('grid.columns')}
              </button>
              <Overlay kind="popover" open={columnPanelOpen} onClose={() => setColumnPanelOpen(false)} title={translate('grid.columns')}>
                <ul className="vyra-column-panel">
                  {resolvedOrder.map((id, index) => {
                    const column = columns.find((c) => c.id === id);
                    if (!column) return null;
                    return (
                      <li key={id} className="vyra-column-panel-row">
                        <Checkbox
                          label={column.header}
                          checked={resolvedVisibility[id] !== false}
                          onChange={(event) =>
                            onColumnVisibilityChange({ ...resolvedVisibility, [id]: event.target.checked })
                          }
                        />
                        {onColumnOrderChange && (
                          <>
                            <button type="button" aria-label={translate('grid.moveUp')} disabled={index === 0}
                              onClick={() => moveColumn(id, -1)}>↑</button>
                            <button type="button" aria-label={translate('grid.moveDown')} disabled={index === resolvedOrder.length - 1}
                              onClick={() => moveColumn(id, 1)}>↓</button>
                          </>
                        )}
                        {onColumnPinningChange && column.pinnable !== false && id !== columns[0]?.id && id !== 'actions' && (
                          <button type="button" onClick={() => pinColumn(id, 'left')}>
                            {resolvedPinning.left.includes(id) || resolvedPinning.right.includes(id)
                              ? translate('grid.unpin') : translate('grid.pin')}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Overlay>
            </>
          )}
          {onDensityChange && (
            <SegmentedControl
              label={translate('grid.density')}
              value={density}
              onChange={(v) => onDensityChange(v as DensityMode)}
              options={[
                { value: 'comfortable', label: translate('grid.densityComfortable') },
                { value: 'compact', label: translate('grid.densityCompact') },
              ]}
            />
          )}
        </div>
      )}

      {availableBulkActions.length > 0 && (
        <div className="vyra-grid-bulk-bar" role="toolbar" aria-label={translate('grid.bulkActions')}>
          <span className="vyra-type-body-sm">{translate('grid.selectedCount', undefined, { count: selectedRows.length })}</span>
          {availableBulkActions.map((action) => (
            <button key={action.id} type="button" className="vyra-button vyra-button-secondary"
              onClick={() => action.onRun(selectedRows)}>
              {action.label}
            </button>
          ))}
        </div>
      )}

      <div
        ref={scrollRef}
        className="vyra-grid-scroll"
        style={virtualised ? { maxHeight: viewportHeightPx, overflowY: 'auto' } : undefined}
        onScroll={virtualised ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
      >
        <table className="vyra-data-grid-table" aria-rowcount={rowCount + 1}>
          <caption className="vyra-table-caption">{caption}</caption>
          <thead className="vyra-table-head" data-sticky="true">
            <tr aria-rowindex={1}>
              {onSelectionChange && (
                <th scope="col">
                  <Checkbox
                    label={translate('grid.selectAllLoaded', undefined, { count: rowCount })}
                    checked={allLoadedSelected}
                    onChange={toggleAllLoaded}
                  />
                </th>
              )}
              {orderedVisibleColumns.map((column) => (
                <th
                  key={column.id} scope="col"
                  data-align={column.numeric ? 'end' : 'start'}
                  data-pinned={resolvedPinning.left.includes(column.id) ? 'left' : resolvedPinning.right.includes(column.id) ? 'right' : undefined}
                  aria-sort={
                    sort?.columnId === column.id ? (sort.direction === 'asc' ? 'ascending' : 'descending')
                      : column.sortable ? 'none' : undefined
                  }
                >
                  {column.sortable ? (
                    <button
                      type="button" className="vyra-table-sort"
                      onClick={() => onSortChange?.(
                        sort?.columnId === column.id
                          ? sort.direction === 'asc' ? { columnId: column.id, direction: 'desc' } : null
                          : { columnId: column.id, direction: 'asc' },
                      )}
                    >
                      {column.header}
                    </button>
                  ) : column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={bodyRef} onKeyDown={onKeyDown}>
            {status !== 'ready' ? (
              <tr data-status-row="true">
                <td colSpan={orderedVisibleColumns.length + (onSelectionChange ? 1 : 0)}>{statusSlot}</td>
              </tr>
            ) : (
              <>
                {range.paddingTopPx > 0 && (
                  <tr aria-hidden="true" style={{ height: range.paddingTopPx }}><td colSpan={orderedVisibleColumns.length + 1} /></tr>
                )}
                {tableRows.slice(range.startIndex, range.endIndex + 1).map((row, offset) => {
                  const index = range.startIndex + offset;
                  return (
                    <tr
                      key={row.id}
                      data-row-index={index}
                      aria-rowindex={index + 2}
                      tabIndex={index === focusedIndex ? 0 : -1}
                      data-row-height={density === 'compact' ? 'var(--vyra-row-h-compact)' : 'var(--vyra-row-h)'}
                      onFocus={() => setFocusedIndex(index)}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey) onOpenRowFullPage?.(row.original);
                        else onOpenRow?.(row.original);
                      }}
                    >
                      {onSelectionChange && (
                        <td>
                          <Checkbox
                            label={translate('grid.selectRow')}
                            checked={resolvedSelection.has(row.id)}
                            // AC-1 — `Shift+Click` range selection: the modifier lives on the
                            // click event, not the synthetic change event a checkbox fires.
                            onClick={(event) => toggleRow(index, event.shiftKey)}
                            onChange={() => {}}
                          />
                        </td>
                      )}
                      {orderedVisibleColumns.map((column) => (
                        <td
                          key={column.id}
                          data-align={column.numeric ? 'end' : 'start'}
                          data-tabular={column.numeric || undefined}
                          data-mono={column.identifier || undefined}
                          data-truncation={column.truncation}
                          data-pinned={resolvedPinning.left.includes(column.id) ? 'left' : resolvedPinning.right.includes(column.id) ? 'right' : undefined}
                          title={column.recover ? column.recover(row.original) : undefined}
                        >
                          {column.render(row.original)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {range.paddingBottomPx > 0 && (
                  <tr aria-hidden="true" style={{ height: range.paddingBottomPx }}><td colSpan={orderedVisibleColumns.length + 1} /></tr>
                )}
              </>
            )}
          </tbody>
        </table>
      </div>
      <div aria-live="polite" className="vyra-grid-live-region" data-visually-hidden="true">
        {announcement}
      </div>
    </div>
  );
}
