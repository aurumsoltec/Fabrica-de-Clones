'use client';

import { useCallback, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { translate } from '../i18n/strings';

/**
 * Table primitive and cursor pagination — §14 (P18.15).
 *
 * The two structural decisions here are that it is a real `<table>` — so screen
 * readers get row and column relationships for free — and that page numbers are
 * not expressible, because the API is cursor-paginated (ADR-0032) and offering
 * a control the backend cannot serve is a promise the UI cannot keep.
 */

/** §14.5 — one truncation strategy per column. */
export const TRUNCATION = ['truncate-end', 'truncate-middle', 'wrap-2', 'none'] as const;
export type Truncation = (typeof TRUNCATION)[number];

export type ColumnAlign = 'start' | 'end';

export interface Column<Row> {
  key: string;
  header: string;
  /** §14.5 — declared per column, never inferred. */
  truncation: Truncation;
  /** Numeric columns are right-aligned with tabular figures (§14.2). */
  numeric?: boolean;
  /** Identifier columns render mono-md (§14.2). */
  identifier?: boolean;
  sortable?: boolean;
  render: (row: Row) => ReactNode;
  /** Required when truncation is not `none`: how the full value is recovered. */
  recover?: (row: Row) => string;
}

export type TableStatus = 'ready' | 'loading' | 'empty' | 'filtered-empty' | 'error';

export interface TableProps<Row> {
  caption: string;
  columns: ReadonlyArray<Column<Row>>;
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  status?: TableStatus;
  onOpenRow?: (row: Row) => void;
  onSort?: (key: string, direction: 'asc' | 'desc') => void;
  sort?: { key: string; direction: 'asc' | 'desc' };
  /** Rendered inside the frame when status is not `ready` (§14.6). */
  statusSlot?: ReactNode;
}

export function Table<Row>({
  caption, columns, rows, rowKey, status = 'ready',
  onOpenRow, onSort, sort, statusSlot,
}: TableProps<Row>) {
  const [focusedIndex, setFocusedIndex] = useState(0);
  const bodyRef = useRef<HTMLTableSectionElement>(null);

  // §14.5 — a truncated cell must be recoverable.
  for (const column of columns) {
    if (column.truncation !== 'none' && !column.recover) {
      throw new Error(
        `§14.5: column "${column.key}" truncates but declares no recovery. ` +
          `A truncated cell must be recoverable through a tooltip, drawer or copy action.`,
      );
    }
  }

  const focusRow = useCallback((index: number) => {
    const clamped = Math.max(0, Math.min(rows.length - 1, index));
    setFocusedIndex(clamped);
    bodyRef.current?.querySelectorAll('tr')[clamped]?.focus();
  }, [rows.length]);

  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const map: Record<string, number | undefined> = {
      ArrowDown: focusedIndex + 1,
      ArrowUp: focusedIndex - 1,
      Home: 0,
      End: rows.length - 1,
      PageDown: focusedIndex + 10,
      PageUp: focusedIndex - 10,
    };
    const next = map[event.key];
    if (next !== undefined) {
      event.preventDefault();
      focusRow(next);
      return;
    }
    if (event.key === 'Enter' && onOpenRow && rows[focusedIndex]) {
      event.preventDefault();
      onOpenRow(rows[focusedIndex]!);
    }
  };

  const headerSort = (column: Column<Row>) => {
    if (!column.sortable || !onSort) return;
    const direction = sort?.key === column.key && sort.direction === 'asc' ? 'desc' : 'asc';
    onSort(column.key, direction);
  };

  return (
    <div className="vyra-table-frame" data-status={status} data-zebra="false">
      <table className="vyra-table">
        <caption className="vyra-table-caption">{caption}</caption>
        <thead className="vyra-table-head" data-sticky="true">
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                aria-sort={
                  sort?.key === column.key
                    ? sort.direction === 'asc' ? 'ascending' : 'descending'
                    : column.sortable ? 'none' : undefined
                }
                data-align={column.numeric ? 'end' : 'start'}
                data-truncation={column.truncation}
              >
                {column.sortable ? (
                  <button
                    type="button"
                    className="vyra-table-sort"
                    onClick={() => headerSort(column)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        headerSort(column);
                      }
                    }}
                  >
                    {column.header}
                  </button>
                ) : (
                  column.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={bodyRef} onKeyDown={onKeyDown}>
          {status === 'ready'
            ? rows.map((row, index) => (
                <tr
                  key={rowKey(row)}
                  tabIndex={index === focusedIndex ? 0 : -1}
                  data-row-height="var(--vyra-row-h)"
                  onFocus={() => setFocusedIndex(index)}
                  onClick={() => onOpenRow?.(row)}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      data-align={column.numeric ? 'end' : 'start'}
                      data-tabular={column.numeric || undefined}
                      data-mono={column.identifier || undefined}
                      data-truncation={column.truncation}
                      title={column.recover ? column.recover(row) : undefined}
                    >
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            : (
              // §14.6 — status renders INSIDE the frame, header still visible,
              // so column and filter context is never lost.
              <tr data-status-row="true">
                <td colSpan={columns.length}>{statusSlot}</td>
              </tr>
            )}
        </tbody>
      </table>
    </div>
  );
}

/** §14.4 — the two sanctioned pagination shapes. There is no page number. */
export type PaginationKind = 'load-more' | 'newer-older';

export interface PaginationProps {
  kind: PaginationKind;
  hasMore: boolean;
  onLoadMore?: () => void;
  onNewer?: () => void;
  onOlder?: () => void;
  /** Rendered only when the API returns one (AC-2). */
  totalCount?: number;
}

export function CursorPagination({
  kind, hasMore, onLoadMore, onNewer, onOlder, totalCount,
}: PaginationProps) {
  return (
    <div className="vyra-pagination" data-kind={kind}>
      {kind === 'load-more' ? (
        <button type="button" disabled={!hasMore} onClick={onLoadMore}>
          {translate('table.loadMore')}
        </button>
      ) : (
        <>
          <button type="button" onClick={onNewer}>{translate('table.previous')}</button>
          <button type="button" disabled={!hasMore} onClick={onOlder}>
            {translate('table.next')}
          </button>
        </>
      )}
      {totalCount !== undefined && (
        <span className="vyra-type-body-sm" data-total={totalCount}>
          {totalCount}
        </span>
      )}
    </div>
  );
}
