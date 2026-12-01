// Carbon cells in the grid (UI-SPEC-KLIMAT.md sections 1, 2 and 7): content
// per row state, subscriptions, zero cost with the feature off, one
// calculation per change, and the keyboard/click entry to the carbon card.
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { CarbonCellContent } from '@/components/carbon/CarbonCellContent';
import { CarbonTotalCell } from '@/components/carbon/CarbonTotalCell';
import { useCarbon } from '@/hooks/useCarbon';
import type { CarbonResult } from '@/services/carbon/carbonCalculation';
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
const text = (el: Element) => (el.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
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
    const title = cell('r1', 'carbonTotal').querySelector('.carbon-cell')!.getAttribute('title')!.replace(/[\u00a0\u202f]/g, ' ');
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
    // Narrower than the minimum is clamped to minWidth (76).
    await act(async () => s().setColumnWidth(columns()[colIndex('carbonTotal')], 10));
    expect(s().columnWidths['st:carbonTotal']).toBe(76);
  });
});

// ── Round 2 ──────────────────────────────────────────────────────────────

/** Put items and carbon-relevant schedule fields in the store (no grid). */
function setStore(items: CostItem[], schedule: Record<string, unknown> = {}) {
  useAppStore.setState({
    gridView: 'st', hiddenColumns: {},
    schedule: { ...s().schedule, branchesEnabled: false, activeBranchId: null, branches: [], carbon: { enabled: true }, projectProperties: [], ...schedule },
    items,
  } as never);
}

/** Both carbon cells of one item, in a parent that never re-renders. */
async function renderCells(item: CostItem) {
  const Frozen = React.memo(() => (
    <>
      <div data-col="carbonFactor"><CarbonCellContent columnKey="carbonFactor" item={item} /></div>
      <div data-col="carbonTotal"><CarbonCellContent columnKey="carbonTotal" item={item} /></div>
    </>
  ), () => true);
  await act(async () => root.render(<Frozen />));
}
const col = (key: string) => node.querySelector<HTMLElement>(`[data-col="${key}"]`)!;

let probeRenders = 0;
let probeResult: CarbonResult | null = null;
const Probe = React.memo(() => { probeRenders++; probeResult = useCarbon(); return null; }, () => true);
async function renderProbe() {
  probeRenders = 0; probeResult = null;
  await act(async () => root.render(<Probe />));
}

describe('a. the shared result follows its inputs, and only its inputs', () => {
  const variantItemsFixture = () => [
    mkItem({ id: 'P', rowType: 'begrotingspost', description: 'Post', sortOrder: 0 }),
    mkItem({ id: 'm', parentId: 'P', depth: 1, unit: 'kg', quantity: 10, resourceType: 'materiaal', carbon: carbon(1, 'kg'), sortOrder: 0 }),
    mkItem({ id: 'a', parentId: 'P', depth: 1, unit: 'kg', quantity: 3, resourceType: 'materiaal', carbon: carbon(2, 'kg'), branchId: 'b1', sortOrder: 1 }),
    mkItem({ id: 'b', parentId: 'P', depth: 1, unit: 'kg', quantity: 4, resourceType: 'materiaal', carbon: carbon(5, 'kg'), branchId: 'b2', sortOrder: 2 }),
  ];
  const branches = [{ id: 'b1', name: 'Option A', parentId: null }, { id: 'b2', name: 'Option B', parentId: null }];

  it('switching the active variant gives the sum of that variant, one calculation per switch', async () => {
    setStore(variantItemsFixture(), { branchesEnabled: true, branches, activeBranchId: 'b1' });
    const post = s().items[0];
    await renderCells(post);
    expect(text(col('carbonTotal'))).toBe('16'); // 10 + 3 × 2
    calc.mockClear();
    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, activeBranchId: 'b2' } }));
    expect(text(col('carbonTotal'))).toBe('30'); // 10 + 4 × 5
    expect(calc).toHaveBeenCalledTimes(1);
    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, activeBranchId: undefined } }));
    expect(text(col('carbonTotal'))).toBe('36'); // "(all)": every row
    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, activeBranchId: 'b1', branchesEnabled: false } }));
    expect(text(col('carbonTotal'))).toBe('36'); // variants off: no filter
    expect(calc).toHaveBeenCalledTimes(3);
  });

  it('carbon settings and project properties give a new result; the same inputs do not recalculate', async () => {
    const bvo = { id: 'pp', name: 'BVO', unit: 'm²', value: 100 };
    setStore(variantItemsFixture(), { projectProperties: [bvo] });
    await renderProbe();
    const first = probeResult!;
    expect(first.referenceArea?.area).toBe(100);
    expect(first.perArea).toEqual({ status: 'complete', kgCO2ePerM2: 0.36, area: first.referenceArea });

    calc.mockClear();
    // A new schedule object with the same inputs (e.g. a renamed project): same result, no calculation.
    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, name: 'Renamed' } as never }));
    await act(async () => useAppStore.setState({ activeRow: 3 } as never));
    await act(async () => root.render(<><Probe /><Probe /></>));
    expect(calc).not.toHaveBeenCalled();
    expect(probeResult).toBe(first);

    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, projectProperties: [{ ...bvo, value: 200 }] } as never }));
    expect(calc).toHaveBeenCalledTimes(1);
    expect(probeResult).not.toBe(first);
    expect(probeResult!.referenceArea?.area).toBe(200);

    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, carbon: { enabled: true, areaPropertyId: null } } }));
    expect(calc).toHaveBeenCalledTimes(2);
    expect(probeResult!.referenceArea).toBeNull();
    expect(probeResult!.perArea).toBeNull();
  });
});

describe('b. the total row in every state', () => {
  const r = (p: Partial<CostItem> & { id: string }) => mkItem({ unit: 'kg', quantity: 10, resourceType: 'materiaal', ...p });
  const cases: [string, CostItem[], string | null, string][] = [
    ['missing', [r({ id: 'x' })], 'missing', 'missing'],
    ['all rows in error', [r({ id: 'x', unit: 'm²', carbon: carbon(2, 'kg') })], 'error', 'error'],
    ['complete', [r({ id: 'x', carbon: carbon(2, 'kg') }), r({ id: 'y', quantity: 3, carbon: carbon(1, 'kg') })], null, '23'],
    ['explicit zero', [r({ id: 'x', carbon: carbon(0, 'kg') })], null, '0'],
    ['not applicable', [r({ id: 'x', resourceType: 'arbeid', unit: 'uur' })], null, ''],
    ['partial', [r({ id: 'x', carbon: carbon(2, 'kg') }), r({ id: 'y' })], 'partial', 'partial20'],
  ];
  for (const [name, items, tag, expected] of cases) {
    it(name, async () => {
      setStore(items);
      await act(async () => root.render(<CarbonTotalCell />));
      expect(text(node)).toBe(expected);
      const button = tagOf(node);
      if (tag === null) {
        expect(button).toBeNull();
      } else {
        expect(button!.textContent).toBe(tag);
        expect(button!.getAttribute('aria-label')).toMatch(/ Open carbon estimate$/);
        expect(button!.getAttribute('title')).toMatch(/\nOpen carbon estimate$/);
      }
      if (tag === 'missing' || tag === 'error') expect(text(node)).not.toMatch(/\d/);
      if (name === 'not applicable') expect(node.querySelector('.carbon-cell')).toBeNull();
    });
  }
});

describe('c. no digit for rows without a usable result', () => {
  it('an excluded row (parent not in the estimate)', async () => {
    const orphan = mkItem({ id: 'o', parentId: 'ghost', depth: 1, unit: 'kg', quantity: 10, resourceType: 'materiaal', carbon: carbon(2, 'kg') });
    setStore([orphan]);
    await renderCells(orphan);
    expect(text(node)).toBe('');
  });

  it('a row unknown to the result map', async () => {
    setStore([mkItem({ id: 'known', unit: 'kg', quantity: 1, resourceType: 'materiaal', carbon: carbon(2, 'kg') })]);
    await renderCells(mkItem({ id: 'unknown', unit: 'kg', quantity: 10, resourceType: 'materiaal', carbon: carbon(2, 'kg') }));
    expect(text(node)).toBe('');
  });

  it('a leaf whose requested stage has no factor (stage-missing)', async () => {
    const item = mkItem({ id: 'sm', unit: 'kg', quantity: 10, resourceType: 'materiaal', carbon: { ...carbon(2, 'kg'), factors: { A4: 3 } } });
    setStore([item]);
    await renderCells(item);
    expect(text(col('carbonFactor'))).toBe('');
    expect(tagOf(col('carbonTotal'))!.textContent).toBe('missing');
    expect(text(node)).not.toMatch(/\d/);
  });

  it('an invalid assignment', async () => {
    const item = mkItem({ id: 'ia', unit: 'kg', quantity: 10, resourceType: 'materiaal', carbon: { ...carbon(2, 'kg'), declaredUnit: 'furlong' as never } });
    setStore([item]);
    await renderCells(item);
    expect(text(col('carbonFactor'))).toBe('');
    expect(tagOf(col('carbonTotal'))!.textContent).toBe('error');
    expect(text(node)).not.toMatch(/\d/);
  });
});

describe('d. feature off: no re-render on edits, no calculation', () => {
  it('a component using useCarbon renders once and stays null while items are edited', async () => {
    setStore(fixture(), { carbon: undefined });
    await renderProbe();
    expect(probeRenders).toBe(1);
    expect(probeResult).toBeNull();
    for (let i = 0; i < 3; i++) {
      await act(async () => useAppStore.setState({ items: s().items.map((it) => (it.id === 'r3' ? { ...it, quantity: 20 + i } : it)) }));
    }
    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, activeBranchId: 'x', projectProperties: [] } }));
    expect(probeRenders).toBe(1);
    expect(calc).not.toHaveBeenCalled();
    // Control: turning the feature on does reach the probe.
    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, carbon: { enabled: true } } }));
    expect(probeRenders).toBe(2);
    expect(probeResult).not.toBeNull();
  });
});

describe('e. keyboard on a focused tag', () => {
  beforeEach(async () => { await renderGrid(true); });
  const request = () => useCarbonUiStore.getState().cardFocusRequest;

  for (const key of ['Enter', ' ']) {
    it(`${key === ' ' ? 'Space' : key} requests the card for the tag's row, no editor, active cell unchanged`, async () => {
      // The active cell is an editable description on ANOTHER row.
      await act(async () => s().setActiveCell(rowIndex('r1'), colIndex('description'), 'r1'));
      const tag = tagOf(cell('p2', 'carbonTotal'))!;
      tag.focus();
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      await act(async () => { tag.dispatchEvent(event); });
      expect(request()?.itemId).toBe('p2');
      expect(event.defaultPrevented).toBe(true);
      expect(s().isEditing).toBe(false);
      expect(s().activeRow).toBe(rowIndex('r1'));
      expect(s().activeCol).toBe(colIndex('description'));
    });
  }

  it('control: the same key on the grid itself does open the editor of the active cell', async () => {
    await act(async () => s().setActiveCell(rowIndex('r1'), colIndex('description'), 'r1'));
    await act(async () => { node.querySelector('.cost-grid')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    expect(s().isEditing).toBe(true);
  });
});

describe('f. round-2 rules', () => {
  it('1+2: the cell shows the short factor, the tooltip the full one', async () => {
    const a = mkItem({ id: 'fa', unit: 'kg', quantity: 10, resourceType: 'materiaal', carbon: carbon(0.123456, 'kg') });
    setStore([a]);
    await renderCells(a);
    expect(text(col('carbonFactor'))).toBe('0.123');
    expect(text(col('carbonTotal'))).toBe('1');
    expect(col('carbonTotal').querySelector('.carbon-cell')!.getAttribute('title')).toBe('10.00\u00a0kg × 0.123456\u00a0kg\u00a0CO₂e/kg = 1\u00a0kg\u00a0CO₂e');
  });

  it('1: a factor from 1 000 keeps its integer digits', async () => {
    const a = mkItem({ id: 'fb', unit: 'kg', quantity: 2, resourceType: 'materiaal', carbon: carbon(1234.6, 'kg') });
    setStore([a]);
    await renderCells(a);
    expect(text(col('carbonFactor'))).toBe('1,235');
    expect(col('carbonTotal').querySelector('.carbon-cell')!.getAttribute('title')).toBe('2.00\u00a0kg × 1,234.6\u00a0kg\u00a0CO₂e/kg = 2,469\u00a0kg\u00a0CO₂e');
  });

  it('5: "m2" and "m²" are the same unit for the calculation: no suffix, no conversion in the formula', async () => {
    const a = mkItem({ id: 'u1', unit: 'm2' as never, quantity: 3, resourceType: 'materiaal', carbon: carbon(1, 'm²') });
    setStore([a]);
    await renderCells(a);
    expect(text(col('carbonFactor'))).toBe('1');
    const title = col('carbonTotal').querySelector('.carbon-cell')!.getAttribute('title')!;
    expect(title).toBe('3.00\u00a0m2 × 1\u00a0kg\u00a0CO₂e/m² = 3\u00a0kg\u00a0CO₂e');
  });

  it('5: a built-in conversion (ton → kg) shows the suffix and the conversion', async () => {
    const a = mkItem({ id: 'u2', unit: 'ton', quantity: 2, resourceType: 'materiaal', carbon: carbon(0.5, 'kg') });
    setStore([a]);
    await renderCells(a);
    expect(text(col('carbonFactor'))).toBe('0.5 /kg');
    expect(col('carbonTotal').querySelector('.carbon-cell')!.getAttribute('title'))
      .toBe('2.00\u00a0ton × 1,000\u00a0kg/ton × 0.5\u00a0kg\u00a0CO₂e/kg = 1,000\u00a0kg\u00a0CO₂e');
  });

  it('6: no card request for a text row or a staart row', async () => {
    const tekst = mkItem({ id: 't1', rowType: 'tekstregel', description: 'Note', sortOrder: 99 });
    const staart = mkItem({ id: 'st1', rowType: 'staart_ak' as never, description: 'AK', sortOrder: 100 });
    await renderGrid(true, [...fixture(), tekst, staart]);
    await act(async () => s().setActiveCell(rowIndex('t1'), colIndex('carbonTotal'), 't1'));
    await act(async () => { node.querySelector('.cost-grid')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    await act(async () => { cell('t1', 'carbonFactor').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    useCarbonUiStore.getState().requestCardFocus('st1');
    useCarbonUiStore.getState().requestCardFocus('no-such-row');
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
    // A resource row, a post, a chapter and a UI-2 footer id do get one.
    for (const [id, expected] of [['r1', 'r1'], ['p1', 'p1'], ['h1', 'h1'], ['footer:h2', 'h2']]) {
      useCarbonUiStore.getState().requestCardFocus(id);
      expect(useCarbonUiStore.getState().cardFocusRequest?.itemId).toBe(expected);
    }
  });

  it('6: no card request from a hidden carbon column (Enter, F2, double click)', async () => {
    await renderGrid(true);
    await act(async () => s().setColumnHidden('st', 'carbonTotal', true));
    await act(async () => s().setActiveCell(rowIndex('r3'), colIndex('carbonTotal'), 'r3'));
    for (const key of ['Enter', 'F2']) {
      await act(async () => { node.querySelector('.cost-grid')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
    }
    await act(async () => { cell('r3', 'carbonTotal').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
    expect(s().isEditing).toBe(false);
    // The visible factor column next to it still works.
    await act(async () => { cell('r3', 'carbonFactor').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(useCarbonUiStore.getState().cardFocusRequest?.itemId).toBe('r3');
  });

  it('7: a hidden carbon column keeps no tags (rows and total row)', async () => {
    await renderGrid(true);
    const ids = ['r3', 'r4', 'p2', 'p3', 'p4', 'p5', 'h2'];
    expect(ids.every((id) => tagOf(cell(id, 'carbonTotal')))).toBe(true);
    await act(async () => s().setColumnHidden('st', 'carbonTotal', true));
    for (const id of ids) expect(cell(id, 'carbonTotal').querySelector('button, .carbon-cell')).toBeNull();
    const totalCells = [...node.querySelectorAll('.grid-total-row .grid-total-cell')];
    expect(totalCells[colIndex('carbonTotal')].querySelector('button, .carbon-cell')).toBeNull();
    expect(node.querySelectorAll('button[data-carbon-tag]').length).toBe(0);
  });
});

// ── Round 3 ──────────────────────────────────────────────────────────────

describe('mouse and pointer-less clicks on a tag', () => {
  beforeEach(async () => { await renderGrid(true); });
  const request = () => useCarbonUiStore.getState().cardFocusRequest;

  it('a mouse click (detail 1) requests the card AND selects the tag\'s cell', async () => {
    await act(async () => s().setActiveCell(rowIndex('r1'), colIndex('description'), 'r1'));
    const tag = tagOf(cell('p2', 'carbonTotal'))!;
    await act(async () => { tag.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); });
    expect(request()?.itemId).toBe('p2');
    expect(s().activeRow).toBe(rowIndex('p2'));
    expect(s().activeCol).toBe(colIndex('carbonTotal'));
  });

  it('a click without a pointer (detail 0) requests the card and leaves the active cell alone', async () => {
    await act(async () => s().setActiveCell(rowIndex('r1'), colIndex('description'), 'r1'));
    const tag = tagOf(cell('p2', 'carbonTotal'))!;
    await act(async () => { tag.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })); });
    expect(request()?.itemId).toBe('p2');
    expect(s().activeRow).toBe(rowIndex('r1'));
    expect(s().activeCol).toBe(colIndex('description'));
  });
});

describe('cache key: branchesEnabled and the branch tree on their own', () => {
  const items = () => [
    mkItem({ id: 'P', rowType: 'begrotingspost', description: 'Post', sortOrder: 0 }),
    mkItem({ id: 'm', parentId: 'P', depth: 1, unit: 'kg', quantity: 10, resourceType: 'materiaal', carbon: carbon(1, 'kg'), sortOrder: 0 }),
    mkItem({ id: 'a', parentId: 'P', depth: 1, unit: 'kg', quantity: 3, resourceType: 'materiaal', carbon: carbon(2, 'kg'), branchId: 'b1', sortOrder: 1 }),
    mkItem({ id: 'b', parentId: 'P', depth: 1, unit: 'kg', quantity: 4, resourceType: 'materiaal', carbon: carbon(5, 'kg'), branchId: 'b2', sortOrder: 2 }),
  ];

  it('toggling branchesEnabled alone (active variant fixed) gives a new, correct result', async () => {
    setStore(items(), { branchesEnabled: true, activeBranchId: 'b1', branches: [{ id: 'b1', name: 'A', parentId: null }, { id: 'b2', name: 'B', parentId: null }] });
    await renderCells(s().items[0]);
    expect(text(col('carbonTotal'))).toBe('16');
    calc.mockClear();
    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, branchesEnabled: false } }));
    expect(text(col('carbonTotal'))).toBe('36');
    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, branchesEnabled: true } }));
    expect(text(col('carbonTotal'))).toBe('16');
    expect(calc).toHaveBeenCalledTimes(2);
  });

  it('re-parenting a branch alone (same active variant) gives a new, correct result', async () => {
    setStore(items(), { branchesEnabled: true, activeBranchId: 'b2', branches: [{ id: 'b1', name: 'A', parentId: null }, { id: 'b2', name: 'B', parentId: null }] });
    await renderCells(s().items[0]);
    expect(text(col('carbonTotal'))).toBe('30'); // main 10 + b2 20
    calc.mockClear();
    // b2 now derives from b1, so b1's rows are in the selection too.
    await act(async () => useAppStore.setState({ schedule: { ...s().schedule, branches: [{ id: 'b1', name: 'A', parentId: null }, { id: 'b2', name: 'B', parentId: 'b1' }] } }));
    expect(text(col('carbonTotal'))).toBe('36'); // 10 + 6 + 20
    expect(calc).toHaveBeenCalledTimes(1);
  });
});

describe('rows with and without a card', () => {
  it('a bewakingspost gets a card request', () => {
    setStore([mkItem({ id: 'bw', rowType: 'bewakingspost', description: 'Monitored post' })]);
    useCarbonUiStore.getState().requestCardFocus('bw');
    expect(useCarbonUiStore.getState().cardFocusRequest?.itemId).toBe('bw');
  });

  it('a rolled-up root text row shows a plain framed word: no button, not focusable, no "open" in its name', async () => {
    const tekst = mkItem({ id: 'T', rowType: 'tekstregel', description: 'Heading', sortOrder: 0 });
    const child = mkItem({ id: 'c', parentId: 'T', depth: 1, unit: 'kg', quantity: 4, resourceType: 'materiaal', sortOrder: 0 });
    setStore([tekst, child]);
    await renderCells(tekst);
    const word = col('carbonTotal').querySelector<HTMLElement>('[data-carbon-tag]')!;
    expect(word).not.toBeNull();
    expect(word.tagName).toBe('SPAN');
    expect(word.textContent).toBe('missing');
    expect(word.getAttribute('role')).toBe('note');
    expect(word.tabIndex).toBe(-1);
    expect(word.getAttribute('aria-label')).toBe('0 of 1 rows have a factor. 1 without a factor, 0 with an error.');
    expect(word.getAttribute('aria-label')).not.toContain('Open');
    expect(node.querySelector('button')).toBeNull();
    await act(async () => { word.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); });
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
    // Control: the resource row below it does get a real button.
    await renderCells(child);
    expect(tagOf(col('carbonTotal'))!.getAttribute('aria-label')).toMatch(/ Open carbon data$/);
  });
});
