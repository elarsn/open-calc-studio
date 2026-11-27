// Carbon cells in the grid (UI-SPEC-KLIMAT.md sections 1, 2 and 7): content
// per row state, subscriptions, zero cost with the feature off, one
// calculation per change, and the keyboard/click entry to the carbon card.
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { CarbonCellContent } from '@/components/carbon/CarbonCellContent';
import { useCarbonUiStore } from '@/components/carbon/carbonUiStore';
import { calculateCarbon } from '@/services/carbon/carbonCalculation';
import { getGridCellDisplayValue } from '@/services/clipboard/excelClipboard';
import { summarizeCellSelection } from '@/services/grid/cellValue';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';
import type { CarbonAssignment } from '@/types/carbonModel';
import i18next from '@/i18n/config';

vi.mock('@/services/carbon/carbonCalculation', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/services/carbon/carbonCalculation')>();
  return { ...mod, calculateCarbon: vi.fn(mod.calculateCarbon) };
});
const calc = vi.mocked(calculateCarbon);

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'st', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'regel', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

const carbon = (factor: number, declaredUnit: CarbonAssignment['declaredUnit'], conversion?: CarbonAssignment['conversion']): CarbonAssignment => ({
  factors: { 'A1-A3': factor }, declaredUnit, conversion, dataType: 'own', source: '', sourceVersion: '', sourceDate: null,
});

/**
 * h1 complete: p1 (r1 covered 14 m³ × 2400 kg/m³ × 0.12 = 4032; r0 explicit factor 0)
 * h2 partial:  p2 partial (r2 covered 20, r3 missing, r4 unit error),
 *              p3 bare post (own price, no rows), p4 nothing covered (r5 missing),
 *              p5 only errors (r6 unit error), p6 not applicable (r7 labour)
 */
function fixture(): CostItem[] {
  let order = 0;
  const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
  return [
    row({ id: 'h1', rowType: 'chapter', description: 'Chapter one' }),
    row({ id: 'p1', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Post complete' }),
    row({ id: 'r1', parentId: 'p1', depth: 2, description: 'Concrete', unit: 'm³', quantity: 14, resourceType: 'materiaal', carbon: carbon(0.12, 'kg', { fromUnit: 'm³', factor: 2400 }) }),
    row({ id: 'r0', parentId: 'p1', depth: 2, description: 'Reused', unit: 'kg', quantity: 5, resourceType: 'materiaal', carbon: carbon(0, 'kg') }),
    row({ id: 'h2', rowType: 'chapter', description: 'Chapter two' }),
    row({ id: 'p2', parentId: 'h2', depth: 1, rowType: 'begrotingspost', description: 'Post partial' }),
    row({ id: 'r2', parentId: 'p2', depth: 2, description: 'Steel', unit: 'kg', quantity: 10, resourceType: 'materiaal', carbon: carbon(2, 'kg') }),
    row({ id: 'r3', parentId: 'p2', depth: 2, description: 'No factor', unit: 'kg', quantity: 3, resourceType: 'materiaal' }),
    row({ id: 'r4', parentId: 'p2', depth: 2, description: 'Unit error', unit: 'm²', quantity: 2, resourceType: 'materiaal', carbon: carbon(5, 'kg') }),
    row({ id: 'p3', parentId: 'h2', depth: 1, rowType: 'begrotingspost', description: 'Bare post', quantity: 1, normUnitPrice: 100 }),
    row({ id: 'p4', parentId: 'h2', depth: 1, rowType: 'begrotingspost', description: 'Post missing' }),
    row({ id: 'r5', parentId: 'p4', depth: 2, description: 'Missing', unit: 'kg', quantity: 4, resourceType: 'materiaal' }),
    row({ id: 'p5', parentId: 'h2', depth: 1, rowType: 'begrotingspost', description: 'Post errors' }),
    row({ id: 'r6', parentId: 'p5', depth: 2, description: 'Error', unit: 'm²', quantity: 1, resourceType: 'materiaal', carbon: carbon(1, 'kg') }),
    row({ id: 'p6', parentId: 'h2', depth: 1, rowType: 'begrotingspost', description: 'Post labour' }),
    row({ id: 'r7', parentId: 'p6', depth: 2, description: 'Labour', unit: 'uur', quantity: 8, resourceType: 'arbeid' }),
  ];
}

let node: HTMLDivElement, root: Root;
const s = () => useAppStore.getState();
const columns = () => getColumnsForView('st', false, true);
const colIndex = (key: string) => columns().findIndex((c) => c.key === key);
const rowIndex = (id: string) => s().getGridRows().findIndex((r) => r.id === id);

function cell(id: string, key: string): HTMLElement {
  const row = node.querySelector<HTMLElement>(`[data-row-index="${rowIndex(id)}"]`);
  if (!row) throw new Error(`row ${id} not rendered`);
  // Column wrappers are the class-less divs; the drag handle and add button have classes.
  const wrappers = [...row.children].filter((el) => el.tagName === 'DIV' && !el.className) as HTMLElement[];
  return wrappers[colIndex(key)];
}
const text = (el: Element) => (el.textContent ?? '').replace(/[  ]/g, ' ');
const tagOf = (el: Element) => el.querySelector<HTMLButtonElement>('button[data-carbon-tag]');

async function renderGrid(enabled: boolean, items: CostItem[] = fixture()) {
  useAppStore.setState({
    gridView: 'st', viewportHeight: 800, scrollTop: 0, showHoeveelheid: true, hiddenColumns: {}, columnWidths: {},
    isEditing: false,
    schedule: { ...s().schedule, branchesEnabled: false, activeBranchId: null, carbon: enabled ? { enabled: true } : undefined, projectProperties: [] },
    items,
  } as never);
  await act(async () => root.render(<CostGrid />));
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useCarbonUiStore.setState({ cardFocusRequest: null, reportOpen: false });
  calc.mockClear();
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});

afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  document.body.innerHTML = '';
});

describe('carbon cell content (feature on)', () => {
  beforeEach(async () => { await renderGrid(true); });

  it('resource row with a factor: factor with "/kg" (declared unit differs), total with formula tooltip', () => {
    expect(text(cell('r1', 'carbonFactor'))).toBe('0.12 /kg');
    expect(text(cell('r1', 'carbonTotal'))).toBe('4,032');
    expect(tagOf(cell('r1', 'carbonTotal'))).toBeNull();
    const title = cell('r1', 'carbonTotal').querySelector('.carbon-cell')!.getAttribute('title')!.replace(/[  ]/g, ' ');
    expect(title).toBe('14.00 m³ × 2,400 kg/m³ × 0.12 kg CO₂e/kg = 4,032 kg CO₂e');
  });

  it('explicit factor 0 prints "0" in both columns, no "/unit" when the units are the same', () => {
    expect(text(cell('r0', 'carbonFactor'))).toBe('0');
    expect(text(cell('r0', 'carbonTotal'))).toBe('0');
    expect(tagOf(cell('r0', 'carbonTotal'))).toBeNull();
  });

  it('resource row without a factor: empty factor, a "missing" tag button, no number', () => {
    expect(text(cell('r3', 'carbonFactor'))).toBe('');
    const tag = tagOf(cell('r3', 'carbonTotal'))!;
    expect(tag).not.toBeNull();
    expect(tag.tagName).toBe('BUTTON');
    expect(tag.textContent).toBe('missing');
    expect(tag.getAttribute('aria-label')).toBe('This row has no CO₂e factor. It is left out of the sum, and not counted as zero. Open carbon data');
    expect(text(cell('r3', 'carbonTotal'))).toBe('missing');
    expect(text(cell('r3', 'carbonTotal'))).not.toMatch(/\d/);
  });

  it('unit error: the factor as stored, an "error" tag with the unit sentence', () => {
    expect(text(cell('r4', 'carbonFactor'))).toBe('5 /kg');
    const tag = tagOf(cell('r4', 'carbonTotal'))!;
    expect(tag.textContent).toBe('error');
    expect(tag.getAttribute('aria-label')).toContain('The row is in m² but the factor is per kg.');
    expect(text(cell('r4', 'carbonTotal'))).not.toMatch(/\d/);
  });

  it('bare post (cost, no resource rows): "missing" with the bare-post sentence', () => {
    expect(text(cell('p3', 'carbonFactor'))).toBe('');
    const tag = tagOf(cell('p3', 'carbonTotal'))!;
    expect(tag.textContent).toBe('missing');
    expect(tag.getAttribute('aria-label')).toContain('This post has a cost but no resource rows.');
  });

  it('complete parent: the sum, no tag, empty factor', () => {
    expect(text(cell('p1', 'carbonTotal'))).toBe('4,032');
    expect(tagOf(cell('p1', 'carbonTotal'))).toBeNull();
    expect(text(cell('p1', 'carbonFactor'))).toBe('');
    expect(text(cell('h1', 'carbonTotal'))).toBe('4,032');
  });

  it('partial parent: the "partial" tag before the partial sum, never a bare number', () => {
    const c = cell('p2', 'carbonTotal');
    const tag = tagOf(c)!;
    expect(tag.textContent).toBe('partial');
    expect(tag.getAttribute('aria-label')).toBe('Incomplete sum: 1 of 3 rows have a factor. 1 without a factor, 1 with an error. Open carbon data');
    expect(text(c)).toBe('partial20');
    // The tag comes before the number in the DOM.
    const content = c.querySelector('.carbon-cell')!;
    expect(content.firstElementChild).toBe(tag);
    // Chapter two is partial as well (covered 20 of 6 applicable rows).
    expect(tagOf(cell('h2', 'carbonTotal'))!.textContent).toBe('partial');
    expect(text(cell('h2', 'carbonTotal'))).toBe('partial20');
  });

  it('parent where no applicable row has a factor: "missing"', () => {
    const tag = tagOf(cell('p4', 'carbonTotal'))!;
    expect(tag.textContent).toBe('missing');
    expect(text(cell('p4', 'carbonTotal'))).not.toMatch(/\d/);
  });

  it('parent whose applicable rows are all in error: "error", not "missing"', () => {
    const tag = tagOf(cell('p5', 'carbonTotal'))!;
    expect(tag.textContent).toBe('error');
    expect(tag.getAttribute('aria-label')).toContain('0 without a factor, 1 with an error.');
  });

  it('not applicable (labour row, labour-only post): empty', () => {
    expect(text(cell('r7', 'carbonTotal'))).toBe('');
    expect(text(cell('r7', 'carbonFactor'))).toBe('');
    expect(text(cell('p6', 'carbonTotal'))).toBe('');
  });

  it('total row: the estimate sum with the partial tag, bold', () => {
    const totalRow = node.querySelector('.grid-total-row')!;
    const totalCells = [...totalRow.querySelectorAll('.grid-total-cell')];
    const c = totalCells[colIndex('carbonTotal')];
    expect(tagOf(c)!.textContent).toBe('partial');
    expect(text(c)).toBe('partial4,052');
    expect(c.querySelector('.carbon-total')).not.toBeNull();
    expect(text(totalCells[colIndex('carbonFactor')])).toBe('');
  });

  it('the header shows both carbon columns last', () => {
    const headers = [...node.querySelectorAll('.grid-header-cell')].map((h) => text(h.querySelector('.grid-header-label')!));
    expect(headers.slice(-3)).toEqual(['Amount', 'CO₂e factor', 'kg CO₂e']);
  });
});

describe('UI-2 (wpcalc): chapter sum on the footer row', () => {
  it('the chapter row is empty, the footer row carries the sum with its tag', async () => {
    await renderGrid(true);
    await act(async () => useAppStore.setState({ gridView: 'wpcalc' }));
    const wcols = getColumnsForView('wpcalc', false, true);
    const wcell = (id: string, key: string) => {
      const row = node.querySelector<HTMLElement>(`[data-row-index="${rowIndex(id)}"]`)!;
      const wrappers = [...row.children].filter((el) => el.tagName === 'DIV' && !el.className) as HTMLElement[];
      return wrappers[wcols.findIndex((c) => c.key === key)];
    };
    expect(s().getGridRows().some((r) => r.id === 'footer:h2')).toBe(true);
    expect(text(wcell('h2', 'carbonTotal'))).toBe('');
    expect(tagOf(wcell('footer:h2', 'carbonTotal'))!.textContent).toBe('partial');
    expect(text(wcell('footer:h2', 'carbonTotal'))).toBe('partial20');
    expect(text(wcell('footer:h1', 'carbonTotal'))).toBe('4,032');
    expect(text(wcell('footer:h1', 'carbonFactor'))).toBe('');
    // Posts keep their own sums in UI-2.
    expect(text(wcell('p1', 'carbonTotal'))).toBe('4,032');
    // The footer tag asks for the chapter's card.
    await act(async () => { tagOf(wcell('footer:h2', 'carbonTotal'))!.click(); });
    expect(useCarbonUiStore.getState().cardFocusRequest?.itemId).toBe('h2');
  });
});

describe('subscriptions and calculation count', () => {
  it('a parent cell updates when a child gets a factor, although the parent item is unchanged', async () => {
    useAppStore.setState({
      gridView: 'st',
      schedule: { ...s().schedule, branchesEnabled: false, activeBranchId: null, carbon: { enabled: true } },
      items: fixture(),
    } as never);
    const p4 = s().items.find((i) => i.id === 'p4')!;
    // A memoised parent that never re-renders: only the cell's own subscription can update it.
    const Frozen = React.memo(() => <CarbonCellContent columnKey="carbonTotal" item={p4} />, () => true);
    await act(async () => root.render(<Frozen />));
    expect(tagOf(node)!.textContent).toBe('missing');

    await act(async () => {
      useAppStore.setState({ items: s().items.map((i) => (i.id === 'r5' ? { ...i, carbon: carbon(1.5, 'kg') } : i)) });
    });
    expect(s().items.find((i) => i.id === 'p4')).toBe(p4);
    expect(tagOf(node)).toBeNull();
    expect(text(node)).toBe('6');
  });

  it('several cells, one change of items: calculateCarbon is called once', async () => {
    await renderGrid(true);
    expect(node.querySelectorAll('.carbon-cell').length).toBeGreaterThan(10);
    expect(calc).toHaveBeenCalledTimes(1);
    calc.mockClear();

    await act(async () => {
      useAppStore.setState({ items: s().items.map((i) => (i.id === 'r3' ? { ...i, carbon: carbon(1, 'kg') } : i)) });
    });
    expect(calc).toHaveBeenCalledTimes(1);
    expect(tagOf(cell('p2', 'carbonTotal'))!.textContent).toBe('partial');
    expect(text(cell('r3', 'carbonTotal'))).toBe('3');

    // Moving the cursor does not recalculate.
    calc.mockClear();
    await act(async () => s().setActiveCell(rowIndex('r1'), colIndex('description'), 'r1'));
    expect(calc).not.toHaveBeenCalled();
  });
});

describe('feature off', () => {
  it('no carbon header, no carbon cells, no calculation, same columns as today', async () => {
    await renderGrid(false);
    expect(calc).not.toHaveBeenCalled();
    expect(node.querySelector('.carbon-cell')).toBeNull();
    expect(node.querySelector('[data-carbon-tag]')).toBeNull();
    const headers = [...node.querySelectorAll('.grid-header-cell')].map((h) => text(h.querySelector('.grid-header-label')!));
    expect(headers).toEqual(getColumnsForView('st', false).map((c) => c.label));
    expect(headers).not.toContain('CO₂e factor');
    expect(headers).not.toContain('kg CO₂e');

    // Edits do not calculate either.
    await act(async () => {
      useAppStore.setState({ items: s().items.map((i) => (i.id === 'r3' ? { ...i, quantity: 9 } : i)) });
    });
    expect(calc).not.toHaveBeenCalled();
  });
});

describe('keyboard and click open the carbon card', () => {
  beforeEach(async () => { await renderGrid(true); });

  const grid = () => node.querySelector<HTMLElement>('.cost-grid')!;
  const press = async (key: string) => {
    await act(async () => { grid().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
  };
  const request = () => useCarbonUiStore.getState().cardFocusRequest;

  it('Enter and F2 on a carbon cell request the card for that row; the editor does not open', async () => {
    await act(async () => s().setActiveCell(rowIndex('r3'), colIndex('carbonTotal'), 'r3'));
    await press('Enter');
    expect(request()?.itemId).toBe('r3');
    expect(s().isEditing).toBe(false);
    const first = request()!.seq;

    await act(async () => s().setActiveCell(rowIndex('p2'), colIndex('carbonFactor'), 'p2'));
    await press('F2');
    expect(request()?.itemId).toBe('p2');
    expect(request()!.seq).toBeGreaterThan(first);
    expect(s().isEditing).toBe(false);
  });

  it('Enter on a non-carbon column does not request the card', async () => {
    await act(async () => s().setActiveCell(rowIndex('r3'), colIndex('description'), 'r3'));
    await press('Enter');
    expect(request()).toBeNull();
  });

  it('a click on a tag requests the card for its row and opens the properties panel', async () => {
    useAppStore.setState({ showPropertiesPanel: false });
    await act(async () => { tagOf(cell('p2', 'carbonTotal'))!.click(); });
    expect(request()?.itemId).toBe('p2');
    expect(s().showPropertiesPanel).toBe(true);
  });

  it('a double click on a carbon cell requests the card, without an editor', async () => {
    await act(async () => { cell('r1', 'carbonFactor').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(request()?.itemId).toBe('r1');
    expect(s().isEditing).toBe(false);
  });

  it('a click on the tag in the total row opens the carbon report', async () => {
    const totalCells = [...node.querySelectorAll('.grid-total-row .grid-total-cell')];
    await act(async () => { tagOf(totalCells[colIndex('carbonTotal')])!.click(); });
    expect(useCarbonUiStore.getState().reportOpen).toBe(true);
  });

  it('a click on a carbon cell does not open the editor', async () => {
    await act(async () => { cell('r1', 'carbonTotal').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
    expect(s().isEditing).toBe(false);
  });
});

describe('read-only columns leave the existing grid behaviour alone', () => {
  beforeEach(async () => { await renderGrid(true); });
  const grid = () => node.querySelector<HTMLElement>('.cost-grid')!;

  it('Delete on a carbon cell changes nothing', async () => {
    await act(async () => s().setActiveCell(rowIndex('r1'), colIndex('carbonTotal'), 'r1'));
    const before = s().items;
    await act(async () => { grid().dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); });
    expect(s().items).toBe(before);
    expect(s().items.find((i) => i.id === 'r1')!.carbon).toBeDefined();
  });

  it('typing on a carbon cell does not open the editor', async () => {
    await act(async () => s().setActiveCell(rowIndex('r1'), colIndex('carbonTotal'), 'r1'));
    await act(async () => { grid().dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true, cancelable: true })); });
    expect(s().isEditing).toBe(false);
  });

  it('arrow keys reach the carbon columns', async () => {
    await act(async () => s().setActiveCell(rowIndex('r1'), colIndex('total'), 'r1'));
    await act(async () => { grid().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); });
    expect(s().activeCol).toBe(colIndex('carbonFactor'));
  });

  it('copy gives empty text for carbon cells; the selection sum ignores them', () => {
    const r1 = s().items.find((i) => i.id === 'r1')!;
    expect(getGridCellDisplayValue(r1, 'carbonFactor')).toBe('');
    expect(getGridCellDisplayValue(r1, 'carbonTotal')).toBe('');
    const rows = s().getGridRows();
    const summary = summarizeCellSelection(rows, columns(), { row: 0, col: colIndex('carbonFactor') }, { row: rows.length - 1, col: colIndex('carbonTotal') });
    expect(summary.count).toBe(0);
  });

  it('hiding and resizing a carbon column use the per-view:key storage', async () => {
    await act(async () => s().setColumnHidden('st', 'carbonTotal', true));
    const header = () => [...node.querySelectorAll<HTMLElement>('.grid-header-cell')][colIndex('carbonTotal')];
    expect(header().style.width).toBe('0px');
    expect(s().hiddenColumns['st:carbonTotal']).toBe(true);
    await act(async () => s().setColumnHidden('st', 'carbonTotal', false));
    await act(async () => s().setColumnWidth(columns()[colIndex('carbonTotal')], 150));
    expect(s().columnWidths['st:carbonTotal']).toBe(150);
    expect(header().style.width).toBe('150px');
    // Narrower than the minimum is clamped to minWidth (70).
    await act(async () => s().setColumnWidth(columns()[colIndex('carbonTotal')], 10));
    expect(s().columnWidths['st:carbonTotal']).toBe(70);
  });
});
