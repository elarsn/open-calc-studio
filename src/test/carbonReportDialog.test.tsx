// Carbon estimate dialog and ribbon button (UI-SPEC-KLIMAT.md section 5,
// package C): report language, no work while closed, one model build per
// input change, monetary and cache invariance with real variants, scope text
// first, sections, "Copy table", Esc, and nothing at all with the feature off.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { calculateCarbon } from '@/services/carbon/carbonCalculation';
import { recalculateItems } from '@/services/calculation/calculator';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { printHtmlInPage } from '@/services/print/browserPrint';
import { buildCarbonReportModel, computeCarbonVariants } from '@/components/carbon/carbonReportModel';
import { CarbonReportDialog } from '@/components/carbon/CarbonReportDialog';
import { CarbonReportRibbonButton } from '@/components/carbon/CarbonReportRibbonButton';
import { useCarbonUiStore } from '@/components/carbon/carbonUiStore';
import RapportageTab from '@/components/ribbon/RapportageTab';
import type { CostItem } from '@/types/costModel';
import type { CarbonAssignment } from '@/types/carbonModel';

// A gate in front of loadLocale, so a test can hold a language "not yet loaded".
const gate = vi.hoisted(() => ({ promise: Promise.resolve() as Promise<void> }));
vi.mock('@/i18n/config', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/i18n/config')>();
  return { ...mod, loadLocale: vi.fn((lng: string) => gate.promise.then(() => mod.loadLocale(lng))) };
});
vi.mock('@/services/carbon/carbonCalculation', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/services/carbon/carbonCalculation')>();
  return { ...mod, calculateCarbon: vi.fn(mod.calculateCarbon) };
});
vi.mock('@/components/carbon/carbonReportModel', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/components/carbon/carbonReportModel')>();
  return { ...mod, computeCarbonVariants: vi.fn(mod.computeCarbonVariants), buildCarbonReportModel: vi.fn(mod.buildCarbonReportModel) };
});
vi.mock('@/services/print/browserPrint', () => ({ printFontCss: () => '', printHtmlInPage: vi.fn(async () => {}) }));

const calc = vi.mocked(calculateCarbon);
const variantsSpy = vi.mocked(computeCarbonVariants);
const buildSpy = vi.mocked(buildCarbonReportModel);
const printSpy = vi.mocked(printHtmlInPage);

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

const carbon = (factor: number, extra: Partial<CarbonAssignment> = {}): CarbonAssignment => ({
  factors: { 'A1-A3': factor }, declaredUnit: 'kg', dataType: 'generic', source: '', sourceVersion: '', sourceDate: null, ...extra,
});

function fixture(): CostItem[] {
  let order = 0;
  const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
  return recalculateItems([
    row({ id: 'h1', code: '1', rowType: 'chapter', description: 'Chapter' }),
    row({ id: 'p1', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Post', quantity: 1 }),
    row({ id: 'r1', parentId: 'p1', depth: 2, code: '1.1', description: 'Steel', unit: 'kg', quantity: 10, normUnitPrice: 3, resourceType: 'materiaal', carbon: carbon(2, { source: 'EPD', note: '=1+1' }) }),
    row({ id: 'r2', parentId: 'p1', depth: 2, code: '1.2', description: 'Sealant', unit: 'kg', quantity: 3, normUnitPrice: 2, resourceType: 'materiaal' }),
  ]);
}

/** Rows in main, in A and in B, so every variant recalculates. */
function variantFixture(): CostItem[] {
  let order = 0;
  const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
  return recalculateItems([
    row({ id: 'h', code: '1', rowType: 'chapter', description: 'Chapter' }),
    row({ id: 'p', parentId: 'h', depth: 1, rowType: 'begrotingspost', description: 'Post', quantity: 2 }),
    row({ id: 'rm', parentId: 'p', depth: 2, description: 'Base', unit: 'kg', quantity: 10, normUnitPrice: 1, resourceType: 'materiaal', carbon: carbon(1, { source: 'S' }) }),
    row({ id: 'ra', parentId: 'p', depth: 2, description: 'Option A', unit: 'kg', quantity: 10, normUnitPrice: 5, resourceType: 'materiaal', branchId: 'A', carbon: carbon(2, { source: 'S' }) }),
    row({ id: 'rb', parentId: 'p', depth: 2, description: 'Option B', unit: 'kg', quantity: 10, normUnitPrice: 7, resourceType: 'materiaal', branchId: 'B' }),
  ]);
}
const branches = [{ id: 'main', name: 'main', parentId: null }, { id: 'A', name: 'Option A', parentId: 'main' }, { id: 'B', name: 'Option B', parentId: 'main' }];

/** E: only an error row (plus a covered row in variant A); N: only labour; M: only a missing row. */
function gFixture(): CostItem[] {
  let order = 0;
  const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
  return recalculateItems([
    row({ id: 'hE', code: 'E', rowType: 'chapter', description: 'Errors only' }),
    row({ id: 'pE', parentId: 'hE', depth: 1, rowType: 'begrotingspost', description: 'Post E', quantity: 1 }),
    row({ id: 'rE', parentId: 'pE', depth: 2, description: 'Panel', unit: 'm²', quantity: 2, normUnitPrice: 3, resourceType: 'materiaal', carbon: carbon(5) }),
    row({ id: 'rA', parentId: 'pE', depth: 2, description: 'Option row', unit: 'kg', quantity: 5, normUnitPrice: 1, resourceType: 'materiaal', branchId: 'A', carbon: carbon(1, { source: 'S' }) }),
    row({ id: 'hN', code: 'N', rowType: 'chapter', description: 'Nothing applicable' }),
    row({ id: 'pN', parentId: 'hN', depth: 1, rowType: 'begrotingspost', description: 'Post N', quantity: 1 }),
    row({ id: 'rL', parentId: 'pN', depth: 2, description: 'Labour', unit: 'uur', quantity: 4, laborPrice: 50, resourceType: 'arbeid' }),
    row({ id: 'hM', code: 'M', rowType: 'chapter', description: 'Missing only' }),
    row({ id: 'pM', parentId: 'hM', depth: 1, rowType: 'begrotingspost', description: 'Post M', quantity: 1 }),
    row({ id: 'rM', parentId: 'pM', depth: 2, description: 'Sealant', unit: 'kg', quantity: 1, normUnitPrice: 2, resourceType: 'materiaal' }),
  ]);
}

let node: HTMLDivElement, root: Root;
const s = () => useAppStore.getState();
const writeText = vi.fn(async (_: string) => {});

function setStore(enabled: boolean, extra: Record<string, unknown> = {}, items: CostItem[] = fixture(), reportLocale = 'en') {
  useAppStore.setState({
    schedule: { ...s().schedule, projectName: 'Demo', projectNumber: 'EX-1', branchesEnabled: false, activeBranchId: undefined, branches: [], carbon: enabled ? { enabled: true } : undefined, projectProperties: [], ...extra },
    items,
    settings: { ...s().settings, reportLocale },
  } as never);
}

const dialog = () => document.querySelector<HTMLElement>('.carbon-report-dialog');
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/[  ]/g, ' ');
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 50)); });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  gate.promise = Promise.resolve();
  await i18next.changeLanguage('en');
  useCarbonUiStore.setState({ cardFocusRequest: null, reportOpen: false });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  writeText.mockClear();
  calc.mockClear(); variantsSpy.mockClear(); buildSpy.mockClear(); printSpy.mockClear();
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});

afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  document.body.innerHTML = '';
});

async function openDialog() {
  await act(async () => root.render(<CarbonReportDialog />));
  await act(async () => { useCarbonUiStore.getState().openReport(); });
  // Modal shows itself over two animation frames.
  await flush();
}

// First in the file: Swedish must not have been loaded by an earlier test.
describe('report language', () => {
  it('UI in English, report in Swedish not yet loaded: no English report is shown or printed; once loaded the report is Swedish', async () => {
    expect(i18next.hasResourceBundle('sv', 'carbon')).toBe(false);
    let release!: () => void;
    gate.promise = new Promise<void>((r) => { release = r; });
    setStore(true, {}, fixture(), 'sv');
    await openDialog();
    const d = dialog()!;
    expect(d.querySelector('[data-carbon-report="loading"]')).not.toBeNull();
    for (const english of ['Summary', 'This is a carbon estimate', 'Factors and sources', 'By chapter']) expect(text(d)).not.toContain(english);
    expect(d.querySelector('[data-carbon-action="print"]')).toBeNull();
    expect(d.querySelector('[data-carbon-action="copy"]')).toBeNull();
    expect(buildSpy).not.toHaveBeenCalled();

    await act(async () => { release(); });
    await vi.waitFor(() => expect(dialog()!.querySelector('[data-carbon-report="scope"]')).not.toBeNull());
    const loaded = dialog()!;
    expect(text(loaded.querySelector('[data-carbon-report="summary"] h3'))).toBe('1 Sammanfattning');
    expect(text(loaded.querySelector('[data-carbon-report="scope"] p'))).toMatch(/^Det här är en klimatkalkyl för tidiga skeden\./);
    expect(text(loaded)).not.toContain('Summary');
    await act(async () => loaded.querySelector<HTMLButtonElement>('[data-carbon-action="print"]')!.click());
    expect(printSpy).toHaveBeenCalledOnce();
    const html = printSpy.mock.calls[0][0];
    expect(html).toContain('<html lang="sv">');
    expect(html).toContain('Sammanfattning');
    expect(html).not.toContain('Summary');
  });
});

describe('carbon report dialog (feature on)', () => {
  beforeEach(() => setStore(true));

  it('no variants and no model are calculated while closed, also after an items change, and none after closing', async () => {
    setStore(true, { branchesEnabled: true, branches, activeBranchId: 'A' }, variantFixture());
    await act(async () => root.render(<CarbonReportDialog />));
    expect(dialog()).toBeNull();
    await act(async () => { useAppStore.setState({ items: variantFixture() }); });
    expect(variantsSpy).not.toHaveBeenCalled();
    expect(buildSpy).not.toHaveBeenCalled();

    await act(async () => { useCarbonUiStore.getState().openReport(); });
    await flush();
    expect(variantsSpy).toHaveBeenCalledTimes(1);
    expect(buildSpy).toHaveBeenCalledTimes(1);

    await act(async () => { useCarbonUiStore.getState().closeReport(); });
    variantsSpy.mockClear(); buildSpy.mockClear();
    await act(async () => { useAppStore.setState({ items: variantFixture() }); });
    await flush();
    expect(variantsSpy).not.toHaveBeenCalled();
    expect(buildSpy).not.toHaveBeenCalled();
  });

  it('builds the model once per input change: not again for a Copy click and the "Copied" timeout', async () => {
    await openDialog();
    expect(buildSpy).toHaveBeenCalledTimes(1);
    await act(async () => dialog()!.querySelector<HTMLButtonElement>('[data-carbon-action="copy"]')!.click());
    expect(text(dialog()!.querySelector('.carbon-report-status'))).toBe('Copied');
    await act(async () => { await new Promise((r) => setTimeout(r, 2100)); });
    expect(text(dialog()!.querySelector('.carbon-report-status'))).toBe('');
    expect(buildSpy).toHaveBeenCalledTimes(1);
    // A schedule field the model does not read does not rebuild it either.
    await act(async () => { useAppStore.setState({ schedule: { ...s().schedule, reportHeaderHeightMm: 12 } } as never); });
    expect(buildSpy).toHaveBeenCalledTimes(1);
    // An input it does read does.
    await act(async () => { useAppStore.setState({ items: fixture() }); });
    expect(buildSpy).toHaveBeenCalledTimes(2);
  }, 10000);

  it('with real variants: store totals and unit prices unchanged, and the active variant\'s cost cache gives the same numbers', async () => {
    setStore(true, { branchesEnabled: true, branches, activeBranchId: 'A' }, variantFixture());
    const numbers = (rows: CostItem[]) => rows.map((i) => [i.id, i.total, i.unitPrice]);
    const before = numbers(s().items);
    const activeBefore = numbers(variantCalculatedItems(s().items, s().schedule));
    const itemsRef = s().items;
    await openDialog();
    expect(variantsSpy).toHaveBeenCalledTimes(1);
    expect(variantsSpy.mock.results[0].value).toHaveLength(3);
    expect(s().items).toBe(itemsRef);
    expect(numbers(s().items)).toEqual(before);
    expect(numbers(variantCalculatedItems(s().items, s().schedule))).toEqual(activeBefore);
    // The variants really differ, so all three were recalculated.
    expect(new Set(variantsSpy.mock.results[0].value.map((v: { costExclVat: number }) => v.costExclVat)).size).toBe(3);
  });

  it('opens from the store flag with the scope text first, then the sections', async () => {
    await openDialog();
    const d = dialog()!;
    expect(d.getAttribute('role')).toBe('dialog');
    expect(text(d.querySelector('h2'))).toBe('Carbon estimate');
    const sections = [...d.querySelectorAll('[data-carbon-report]')].map((el) => el.getAttribute('data-carbon-report'));
    expect(sections).toEqual(['scope', 'summary', 'chapters', 'factors', 'assumptions', 'gaps', 'not-counted']);
    expect(text(d.querySelector('[data-carbon-report="scope"] p'))).toMatch(/^This is a carbon estimate for early design stages\./);
    expect(d.querySelectorAll('table caption').length).toBe(5);
    expect(text(d.querySelector('.carbon-report-table--summary td'))).toBe('partial 20 kg CO₂e');
    expect(text(d.querySelector('[data-carbon-report="gaps"] tbody'))).toContain('Sealant');
    expect(text(d.querySelector('[data-carbon-report="factors"] tbody'))).toContain('EPD');
    expect(text(d.querySelector('.carbon-report-meta'))).toMatch(/^Demo · EX-1 · \d{4}-\d{2}-\d{2}$/);
    expect(d.querySelector('[data-carbon-report="variants"]')).toBeNull();
  });

  it('"Copy table" writes the tab-separated factors table and confirms', async () => {
    await openDialog();
    const copy = dialog()!.querySelector<HTMLButtonElement>('[data-carbon-action="copy"]')!;
    expect(copy.textContent).toBe('Copy table');
    await act(async () => { copy.click(); });
    expect(writeText).toHaveBeenCalledOnce();
    const lines = writeText.mock.calls[0][0].split('\n');
    expect(lines[0].split('\t')[0]).toBe('No.');
    expect(lines).toHaveLength(2);
    const cells = lines[1].split('\t');
    expect(cells.slice(0, 2)).toEqual(['1.1', 'Steel']);
    expect(cells[10]).toBe("'=1+1");
    expect(text(dialog()!.querySelector('.carbon-report-status'))).toBe('Copied');
  });

  it('error-only chapter, nothing applicable, nothing covered and a partial variant row in the dialog', async () => {
    setStore(true, { branchesEnabled: true, branches: branches.slice(0, 2), activeBranchId: 'main' }, gFixture());
    await openDialog();
    const d = dialog()!;
    const kgCell = (code: string) => [...d.querySelectorAll('[data-carbon-report="chapters"] tbody tr')].find((tr) => tr.firstElementChild!.textContent === code)!.children[3];
    expect(kgCell('E').querySelector('[data-carbon-tag]')!.getAttribute('data-carbon-tag')).toBe('error');
    expect(text(kgCell('E'))).not.toMatch(/\d/);
    expect(kgCell('N').innerHTML).toBe('');
    const total = d.querySelector('.carbon-report-table--summary td')!;
    expect(total.querySelector('[data-carbon-tag]')!.getAttribute('data-carbon-tag')).toBe('missing');
    expect(text(total)).not.toMatch(/\d/);
    const a = d.querySelector('[data-carbon-report="variants"] tr[data-branch-id="A"]')!;
    expect(a.children[2].querySelector('[data-carbon-tag]')!.getAttribute('data-carbon-tag')).toBe('partial');
    expect(text(a.children[2])).toBe('partial 5');
  });

  it('shows the variant table when variants are on, with the active one marked', async () => {
    setStore(true, { branchesEnabled: true, branches: branches.slice(0, 2), activeBranchId: 'A' });
    await openDialog();
    const table = dialog()!.querySelector('[data-carbon-report="variants"]')!;
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(text(table.querySelector('tr[aria-current] strong'))).toBe('Option A (active)');
  });

  it('closes with Esc', async () => {
    await openDialog();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(useCarbonUiStore.getState().reportOpen).toBe(false);
  });

  it('switching carbon off while open closes the report; switching it on again does not reopen it', async () => {
    await openDialog();
    expect(dialog()).not.toBeNull();
    await act(async () => { useAppStore.setState({ schedule: { ...s().schedule, carbon: { enabled: false } } } as never); });
    expect(useCarbonUiStore.getState().reportOpen).toBe(false);
    await act(async () => { useAppStore.setState({ schedule: { ...s().schedule, carbon: { enabled: true } } } as never); });
    await flush();
    expect(useCarbonUiStore.getState().reportOpen).toBe(false);
    expect(dialog()).toBeNull();
  });

  it('the ribbon button is last in the Reporting group and opens the dialog', async () => {
    await act(async () => root.render(<RapportageTab />));
    const buttons = [...node.querySelectorAll<HTMLButtonElement>('.ribbon-groups .ribbon-group:first-child button')];
    const last = buttons[buttons.length - 1];
    expect(text(last.querySelector('.ribbon-btn-label'))).toBe('Carbon');
    expect(last.title).toContain('Not a certified LCA');
    await act(async () => last.click());
    expect(useCarbonUiStore.getState().reportOpen).toBe(true);
  });
});

describe('feature off', () => {
  beforeEach(() => setStore(false));

  it('ribbon button and dialog render nothing, nothing is calculated, and a stale open flag is cleared', async () => {
    useCarbonUiStore.setState({ reportOpen: true });
    await act(async () => root.render(<><CarbonReportRibbonButton /><CarbonReportDialog /></>));
    await flush();
    expect(node.innerHTML).toBe('');
    expect(dialog()).toBeNull();
    expect(calc).not.toHaveBeenCalled();
    expect(variantsSpy).not.toHaveBeenCalled();
    expect(buildSpy).not.toHaveBeenCalled();
    expect(useCarbonUiStore.getState().reportOpen).toBe(false);
  });

  it('the Reporting group keeps exactly its existing buttons', async () => {
    await act(async () => root.render(<RapportageTab />));
    expect(node.querySelectorAll('.ribbon-groups .ribbon-group:first-child button')).toHaveLength(8);
    expect(calc).not.toHaveBeenCalled();
  });
});
