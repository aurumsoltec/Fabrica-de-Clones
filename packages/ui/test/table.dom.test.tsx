import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  Column, CursorPagination, EmptyState, Table, TRUNCATION,
} from '../src/index';
import { seriousAxeViolations } from './support/axe';

/** P18.15 — table primitive and cursor pagination (§14). */

interface Item { id: string; name: string; minutes: number }

const ROWS: Item[] = [
  { id: 'itm_a1', name: 'Campanha Verão', minutes: 12 },
  { id: 'itm_b2', name: 'Lançamento', minutes: 7 },
  { id: 'itm_c3', name: 'Institucional', minutes: 21 },
];

const COLUMNS: ReadonlyArray<Column<Item>> = [
  { key: 'id', header: 'ID', truncation: 'truncate-middle', identifier: true,
    render: (r) => r.id, recover: (r) => r.id },
  { key: 'name', header: 'Nome', truncation: 'truncate-end', sortable: true,
    render: (r) => r.name, recover: (r) => r.name },
  { key: 'minutes', header: 'Minutos', truncation: 'none', numeric: true,
    render: (r) => r.minutes },
];

const renderTable = (props: Partial<Parameters<typeof Table<Item>>[0]> = {}) =>
  render(
    <Table<Item> caption="Itens" columns={COLUMNS} rows={ROWS} rowKey={(r) => r.id} {...props} />,
  );

describe('AC-1 — real table semantics (§14.2)', () => {
  it('renders a real <table> with a caption and column headers', () => {
    renderTable();
    expect(screen.getByRole('table', { name: 'Itens' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
    expect(screen.getAllByRole('row')).toHaveLength(ROWS.length + 1);
  });

  it('has a sticky header and no zebra striping', () => {
    const { container } = renderTable();
    expect(container.querySelector('thead')).toHaveAttribute('data-sticky', 'true');
    expect(container.querySelector('.vyra-table-frame')).toHaveAttribute('data-zebra', 'false');
  });

  it('row height comes from --vyra-row-h', () => {
    const { container } = renderTable();
    expect(container.querySelector('tbody tr')).toHaveAttribute('data-row-height', 'var(--vyra-row-h)');
  });

  it('numeric columns are right-aligned with tabular figures', () => {
    const { container } = renderTable();
    const cell = container.querySelector('td[data-tabular]')!;
    expect(cell).toHaveAttribute('data-align', 'end');
  });

  it('identifier columns are marked mono', () => {
    const { container } = renderTable();
    expect(container.querySelector('td[data-mono]')).toBeTruthy();
  });
});

describe('AC-2 — cursor pagination only; no page numbers (§14.4)', () => {
  it('load-more form for feeds', async () => {
    const user = userEvent.setup();
    const onLoadMore = vi.fn();
    render(<CursorPagination kind="load-more" hasMore onLoadMore={onLoadMore} />);
    await user.click(screen.getByRole('button'));
    expect(onLoadMore).toHaveBeenCalled();
  });

  it('newer/older form for ledgers', () => {
    render(<CursorPagination kind="newer-older" hasMore onNewer={() => {}} onOlder={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('no page-number control is expressible', () => {
    const source = readFileSync(join(process.cwd(), 'packages/ui/src/table/table.tsx'), 'utf8');
    expect(source).not.toMatch(/pageNumber|currentPage|totalPages|offset/i);
  });

  it('a total count renders only when supplied', () => {
    const { rerender, container } = render(<CursorPagination kind="load-more" hasMore />);
    expect(container.querySelector('[data-total]')).toBeNull();
    rerender(<CursorPagination kind="load-more" hasMore totalCount={128} />);
    expect(container.querySelector('[data-total]')).toHaveAttribute('data-total', '128');
  });

  it('disables advancing when there is no more', () => {
    render(<CursorPagination kind="load-more" hasMore={false} />);
    expect(screen.getByRole('button')).toBeDisabled();
  });
});

describe('AC-3 — truncation is declared and recoverable (§14.5)', () => {
  it('declares the four strategies', () => {
    expect([...TRUNCATION]).toEqual(['truncate-end', 'truncate-middle', 'wrap-2', 'none']);
  });

  it('every column declares one', () => {
    const { container } = renderTable();
    for (const cell of container.querySelectorAll('td')) {
      expect(cell.getAttribute('data-truncation')).toBeTruthy();
    }
  });

  it('a truncating column without a recovery path throws', () => {
    const bad: ReadonlyArray<Column<Item>> = [
      { key: 'name', header: 'Nome', truncation: 'truncate-end', render: (r) => r.name },
    ];
    expect(() =>
      render(<Table<Item> caption="x" columns={bad} rows={ROWS} rowKey={(r) => r.id} />),
    ).toThrow(/must be recoverable/);
  });

  it('a truncated cell exposes the full value', () => {
    const { container } = renderTable();
    expect(container.querySelector('td[data-truncation="truncate-middle"]')).toHaveAttribute(
      'title', 'itm_a1',
    );
  });
});

describe('AC-4 — status renders inside the frame (§14.6)', () => {
  it.each(['loading', 'empty', 'filtered-empty', 'error'] as const)(
    '%s keeps the header visible', (status) => {
      const { container } = renderTable({
        status,
        statusSlot: <EmptyState kind="restricted" title="Sem resultados agora" body="x" />,
      });
      expect(screen.getAllByRole('columnheader')).toHaveLength(3);
      expect(container.querySelector('[data-status-row]')).toBeTruthy();
      expect(container.querySelector('.vyra-table-frame')).toHaveAttribute('data-status', status);
    },
  );
});

describe('AC-5 — keyboard navigation', () => {
  it('arrow keys move the focused row', async () => {
    const user = userEvent.setup();
    const { container } = renderTable();
    const rows = container.querySelectorAll('tbody tr');
    (rows[0] as HTMLElement).focus();

    await user.keyboard('{ArrowDown}');
    expect(rows[1]).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(rows[0]).toHaveFocus();
  });

  it('Home and End jump to the ends', async () => {
    const user = userEvent.setup();
    const { container } = renderTable();
    const rows = container.querySelectorAll('tbody tr');
    (rows[0] as HTMLElement).focus();

    await user.keyboard('{End}');
    expect(rows[ROWS.length - 1]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(rows[0]).toHaveFocus();
  });

  it('PageUp and PageDown clamp to the ends', async () => {
    const user = userEvent.setup();
    const { container } = renderTable();
    const rows = container.querySelectorAll('tbody tr');
    (rows[0] as HTMLElement).focus();
    await user.keyboard('{PageDown}');
    expect(rows[ROWS.length - 1]).toHaveFocus();
  });

  it('Enter opens the focused row', async () => {
    const user = userEvent.setup();
    const onOpenRow = vi.fn();
    const { container } = renderTable({ onOpenRow });
    (container.querySelectorAll('tbody tr')[0] as HTMLElement).focus();
    await user.keyboard('{Enter}');
    expect(onOpenRow).toHaveBeenCalledWith(ROWS[0]);
  });

  it('the header is sortable by keyboard with sort state exposed', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    renderTable({ onSort, sort: { key: 'name', direction: 'asc' } });

    const header = screen.getByRole('columnheader', { name: 'Nome' });
    expect(header).toHaveAttribute('aria-sort', 'ascending');

    await user.click(screen.getByRole('button', { name: 'Nome' }));
    expect(onSort).toHaveBeenCalledWith('name', 'desc');
  });

  it('a single tab stop: only the focused row is tabbable', () => {
    const { container } = renderTable();
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(rows.filter((r) => r.getAttribute('tabindex') === '0')).toHaveLength(1);
  });
});

describe('accessibility', () => {
  it('the table has no serious or critical violation', async () => {
    const { container } = renderTable();
    expect(await seriousAxeViolations(container)).toEqual([]);
  }, 30_000);
});
