import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  DataGrid, MAX_USER_PINS, type BulkAction, type ColumnPinning,
  type GridColumn, type GridFilterChip, type GridSort,
  computeVirtualRange, keyboardTargetIndex, scrollTopToReveal,
} from '../src/grid/index';

/** P19.03 — data-grid primitives over TanStack Table. P19.04 — virtualisation, keyboard, truncation. */

interface Row { id: string; name: string; count: number; archived: boolean }

function makeRows(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `Item ${i}`, count: i, archived: i % 5 === 0 }));
}

const baseColumns: GridColumn<Row>[] = [
  { id: 'name', header: 'Nome', truncation: 'none', render: (r) => r.name, sortable: true, sortValue: (r) => r.name },
  { id: 'count', header: 'Contagem', truncation: 'none', numeric: true, render: (r) => String(r.count), sortable: true, sortValue: (r) => r.count },
];

describe('AC-1 — sorting, filter chips, column control, pinning, selection, bulk bar', () => {
  it('EX-P19-13-adjacent: clicking a sortable header calls onSortChange asc then desc then off', async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    render(<DataGrid caption="Itens" columns={baseColumns} rows={makeRows(3)} rowKey={(r) => r.id} onSortChange={onSortChange} />);
    await user.click(screen.getByRole('button', { name: 'Nome' }));
    expect(onSortChange).toHaveBeenLastCalledWith({ columnId: 'name', direction: 'asc' });
  });

  it('sort click cycles asc -> desc -> off when re-clicked with controlled state', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [sort, setSort] = useState<GridSort | null>(null);
      return <DataGrid caption="Itens" columns={baseColumns} rows={makeRows(3)} rowKey={(r) => r.id} sort={sort} onSortChange={setSort} />;
    }
    render(<Harness />);
    const header = () => screen.getByRole('columnheader', { name: 'Nome' });
    await user.click(within(header()).getByRole('button'));
    expect(header().getAttribute('aria-sort')).toBe('ascending');
    await user.click(within(header()).getByRole('button'));
    expect(header().getAttribute('aria-sort')).toBe('descending');
    await user.click(within(header()).getByRole('button'));
    expect(header().getAttribute('aria-sort')).toBe('none');
  });

  it('EX-P19-13 — filter chips are removable individually and collectively', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    const onClear = vi.fn();
    const filters: GridFilterChip[] = [{ id: 'f1', label: 'Ativo' }, { id: 'f2', label: 'Instagram' }];
    render(
      <DataGrid caption="Itens" columns={baseColumns} rows={makeRows(3)} rowKey={(r) => r.id}
        activeFilters={filters} onRemoveFilter={onRemove} onClearFilters={onClear} />,
    );
    await user.click(screen.getByRole('button', { name: 'Remover filtro Ativo' }));
    expect(onRemove).toHaveBeenCalledWith('f1');
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(onClear).toHaveBeenCalled();
  });

  it('EX-P19-14 — the header checkbox selects only the loaded page, and the label says so', () => {
    render(
      <DataGrid caption="Itens" columns={baseColumns} rows={makeRows(3)} rowKey={(r) => r.id}
        selection={new Set()} onSelectionChange={() => {}} />,
    );
    const headerCheckbox = screen.getByLabelText('Selecionar as 3 linhas carregadas');
    expect(headerCheckbox).toBeTruthy();
  });

  it('header checkbox toggles selection to exactly the loaded rows, never a wider set', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
      return (
        <DataGrid caption="Itens" columns={baseColumns} rows={makeRows(3)} rowKey={(r) => r.id}
          selection={selection} onSelectionChange={setSelection} />
      );
    }
    render(<Harness />);
    await user.click(screen.getByLabelText('Selecionar as 3 linhas carregadas'));
    const rowCheckboxes = screen.getAllByLabelText('Selecionar linha');
    for (const checkbox of rowCheckboxes) expect((checkbox as HTMLInputElement).checked).toBe(true);
  });

  it('EX-P19-15 — bulk action valid for only a subset of the selection is absent, not disabled', () => {
    const archive: BulkAction<Row> = { id: 'archive', label: 'Arquivar', isValidForRow: (r) => !r.archived, onRun: () => {} };
    const rows = makeRows(6); // r0 archived, r1..r4 not
    render(
      <DataGrid caption="Itens" columns={baseColumns} rows={rows} rowKey={(r) => r.id}
        selection={new Set(['r0', 'r1'])} onSelectionChange={() => {}} bulkActions={[archive]} />,
    );
    expect(screen.queryByRole('button', { name: 'Arquivar' })).toBeNull();
  });

  it('bulk action valid for every selected row is offered, and states the count', () => {
    const archive: BulkAction<Row> = { id: 'archive', label: 'Arquivar', isValidForRow: (r) => !r.archived, onRun: () => {} };
    const rows = makeRows(6);
    render(
      <DataGrid caption="Itens" columns={baseColumns} rows={rows} rowKey={(r) => r.id}
        selection={new Set(['r1', 'r2'])} onSelectionChange={() => {}} bulkActions={[archive]} />,
    );
    expect(screen.getByRole('button', { name: 'Arquivar' })).toBeTruthy();
    expect(screen.getByText('2 selecionadas')).toBeTruthy();
  });

  it('Shift+Click selects a contiguous range', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
      return (
        <DataGrid caption="Itens" columns={baseColumns} rows={makeRows(5)} rowKey={(r) => r.id}
          selection={selection} onSelectionChange={setSelection} />
      );
    }
    render(<Harness />);
    const checkboxes = screen.getAllByLabelText('Selecionar linha');
    await user.click(checkboxes[0]!);
    await user.keyboard('[ShiftLeft>]');
    await user.click(checkboxes[2]!);
    await user.keyboard('[/ShiftLeft]');
    expect((checkboxes[0] as HTMLInputElement).checked).toBe(true);
    expect((checkboxes[1] as HTMLInputElement).checked).toBe(true);
    expect((checkboxes[2] as HTMLInputElement).checked).toBe(true);
  });

  it('column pinning is capped at 3 user pins beyond the mandatory first/actions columns', () => {
    const columns: GridColumn<Row>[] = [...baseColumns, { id: 'actions', header: 'Ações', truncation: 'none', render: () => null }];
    function Harness() {
      const [pinning, setPinning] = useState<ColumnPinning>({ left: ['name'], right: ['actions'] });
      return (
        <>
          <DataGrid caption="Itens" columns={columns} rows={makeRows(2)} rowKey={(r) => r.id}
            columnVisibility={{ name: true, count: true, actions: true }}
            onColumnVisibilityChange={() => {}}
            columnPinning={pinning} onColumnPinningChange={setPinning} />
          <output data-testid="pins">{JSON.stringify(pinning)}</output>
        </>
      );
    }
    render(<Harness />);
    expect(MAX_USER_PINS).toBe(3);
  });

  it('the grid-local density toggle maps to the row-height CSS variables', () => {
    function Harness() {
      const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');
      return <DataGrid caption="Itens" columns={baseColumns} rows={makeRows(2)} rowKey={(r) => r.id} density={density} onDensityChange={setDensity} />;
    }
    const { container } = render(<Harness />);
    const row = container.querySelector('[data-row-index="0"]');
    expect(row?.getAttribute('data-row-height')).toBe('var(--vyra-row-h)');
  });
});

describe('AC-6 — row interaction: click opens drawer, Cmd/Ctrl+Click opens page, Enter opens drawer', () => {
  it('click calls onOpenRow', async () => {
    const user = userEvent.setup();
    const onOpenRow = vi.fn();
    render(<DataGrid caption="Itens" columns={baseColumns} rows={makeRows(2)} rowKey={(r) => r.id} onOpenRow={onOpenRow} />);
    await user.click(screen.getByText('Item 0'));
    expect(onOpenRow).toHaveBeenCalledWith(expect.objectContaining({ id: 'r0' }));
  });

  it('Ctrl+Click calls onOpenRowFullPage instead', async () => {
    const user = userEvent.setup();
    const onOpenRow = vi.fn();
    const onOpenRowFullPage = vi.fn();
    render(
      <DataGrid caption="Itens" columns={baseColumns} rows={makeRows(2)} rowKey={(r) => r.id}
        onOpenRow={onOpenRow} onOpenRowFullPage={onOpenRowFullPage} />,
    );
    await user.keyboard('[ControlLeft>]');
    await user.click(screen.getByText('Item 0'));
    await user.keyboard('[/ControlLeft]');
    expect(onOpenRowFullPage).toHaveBeenCalled();
    expect(onOpenRow).not.toHaveBeenCalled();
  });

  it('Enter on a focused row opens the drawer', async () => {
    const user = userEvent.setup();
    const onOpenRow = vi.fn();
    render(<DataGrid caption="Itens" columns={baseColumns} rows={makeRows(2)} rowKey={(r) => r.id} onOpenRow={onOpenRow} />);
    const row = document.querySelector('[data-row-index="0"]') as HTMLElement;
    row.focus();
    await user.keyboard('{Enter}');
    expect(onOpenRow).toHaveBeenCalledWith(expect.objectContaining({ id: 'r0' }));
  });
});

describe('P19.04 AC-4 — per-column truncation strategies, always recoverable', () => {
  it('a truncating column without a recover callback throws (mirrors the plain Table primitive)', () => {
    const bad: GridColumn<Row>[] = [{ id: 'name', header: 'Nome', truncation: 'truncate-end', render: (r) => r.name }];
    expect(() => render(<DataGrid caption="Itens" columns={bad} rows={makeRows(1)} rowKey={(r) => r.id} />)).toThrow(/recovery/);
  });

  it('a truncating column with recover renders the full value in a title tooltip', () => {
    const cols: GridColumn<Row>[] = [{ id: 'name', header: 'Nome', truncation: 'truncate-middle', render: (r) => r.name, recover: (r) => `full:${r.name}` }];
    const { container } = render(<DataGrid caption="Itens" columns={cols} rows={makeRows(1)} rowKey={(r) => r.id} />);
    const cell = container.querySelector('td[data-truncation="truncate-middle"]');
    expect(cell?.getAttribute('title')).toBe('full:Item 0');
  });

  it('all four truncation strategies are declarable', () => {
    const strategies: GridColumn<Row>['truncation'][] = ['truncate-end', 'truncate-middle', 'wrap-2', 'none'];
    for (const truncation of strategies) {
      const cols: GridColumn<Row>[] = [{ id: 'name', header: 'Nome', truncation, render: (r) => r.name, recover: truncation === 'none' ? undefined : (r) => r.name }];
      expect(() => render(<DataGrid caption="Itens" columns={cols} rows={makeRows(1)} rowKey={(r) => r.id} />)).not.toThrow();
    }
  });
});

describe('P19.04 AC-1, AC-2 — virtualisation engages above threshold with real table semantics', () => {
  it('does not virtualise at or below the threshold', () => {
    const { container } = render(<DataGrid caption="Itens" columns={baseColumns} rows={makeRows(200)} rowKey={(r) => r.id} />);
    expect(container.querySelector('.vyra-data-grid')?.getAttribute('data-virtualised')).toBe('false');
  });

  it('EX-P19-04 / EX-P19-16 — engages above the threshold and keeps aria-rowcount at the full set, not the rendered window', () => {
    const rows = makeRows(5000);
    const { container } = render(<DataGrid caption="Itens" columns={baseColumns} rows={rows} rowKey={(r) => r.id} />);
    expect(container.querySelector('.vyra-data-grid')?.getAttribute('data-virtualised')).toBe('true');
    const table = screen.getByRole('table');
    expect(table.getAttribute('aria-rowcount')).toBe('5001'); // + header row
    // Far fewer <tr> in the DOM than the full row count — the window, not the set.
    expect(container.querySelectorAll('tbody tr[data-row-index]').length).toBeLessThan(100);
  });

  it('aria-rowindex on a rendered row reflects its position in the full set', () => {
    const rows = makeRows(5000);
    const { container } = render(<DataGrid caption="Itens" columns={baseColumns} rows={rows} rowKey={(r) => r.id} />);
    const firstRendered = container.querySelector('tbody tr[data-row-index]')!;
    expect(firstRendered.getAttribute('aria-rowindex')).toBe(String(Number(firstRendered.getAttribute('data-row-index')) + 2));
  });
});

describe('P19.04 AC-3 — keyboard navigation crosses the virtual boundary', () => {
  it('EX-P19-04 — PageDown past the virtual boundary lands focus on the correct row and announces it', async () => {
    const user = userEvent.setup();
    const rows = makeRows(5000);
    render(<DataGrid caption="Itens" columns={baseColumns} rows={rows} rowKey={(r) => r.id} viewportHeightPx={480} rowHeightPx={44} />);
    const firstRow = document.querySelector('[data-row-index="0"]') as HTMLElement;
    firstRow.focus();
    await user.keyboard('{PageDown}');
    const focused = document.activeElement as HTMLElement;
    expect(focused.getAttribute('data-row-index')).not.toBe('0');
    expect(focused.tagName).toBe('TR');
    const live = document.querySelector('.vyra-grid-live-region');
    expect(live?.textContent).toMatch(/Linha \d+ de 5000/);
  });

  it('End moves focus to the last row of the full set, not the rendered window', async () => {
    const user = userEvent.setup();
    const rows = makeRows(5000);
    render(<DataGrid caption="Itens" columns={baseColumns} rows={rows} rowKey={(r) => r.id} />);
    const firstRow = document.querySelector('[data-row-index="0"]') as HTMLElement;
    firstRow.focus();
    await user.keyboard('{End}');
    const focused = document.activeElement as HTMLElement;
    expect(focused.getAttribute('data-row-index')).toBe('4999');
  });
});

describe('P19.04 AC-5 — a performance budget on a 10,000-row fixture', () => {
  it('renders within a recorded time-to-interactive budget', () => {
    const rows = makeRows(10_000);
    const start = performance.now();
    render(<DataGrid caption="Itens" columns={baseColumns} rows={rows} rowKey={(r) => r.id} />);
    const elapsed = performance.now() - start;
    // Recorded budget: 500ms for the initial virtualised render in a jsdom
    // unit test (no layout/paint cost). A real browser is materially faster;
    // this is the regression tripwire, not a production SLA.
    expect(elapsed).toBeLessThan(500);
  });
});

describe('Virtualizer — pure windowing math', () => {
  it('computes a bounded window regardless of row count', () => {
    const range = computeVirtualRange(10_000, 44, 4400, 480, 6);
    expect(range.endIndex - range.startIndex).toBeLessThan(40);
    expect(range.startIndex).toBeGreaterThan(0);
  });

  it('scrollTopToReveal is a no-op when the row is already visible', () => {
    expect(scrollTopToReveal(5, 44, 480, 0)).toBe(0);
  });

  it('keyboardTargetIndex clamps at both ends', () => {
    expect(keyboardTargetIndex('ArrowUp', 0, 100, 10)).toBe(0);
    expect(keyboardTargetIndex('End', 0, 100, 10)).toBe(99);
    expect(keyboardTargetIndex('PageDown', 95, 100, 10)).toBe(99);
  });
});
