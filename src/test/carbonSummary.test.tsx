// Carbon on/off, the area choice, the header block next to the cost total and
// the mobile line (UI-SPEC-KLIMAT.md sections 3, 4 and 7).
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import HomeTab from '@/components/ribbon/HomeTab';
import { WorkspaceHeader } from '@/components/layout/WorkspaceHeader';
import { PropertiesPanel } from '@/components/panels/PropertiesPanel';
import { CarbonRibbonToggle } from '@/components/carbon/CarbonRibbonToggle';
import { CarbonSettingsSection } from '@/components/carbon/CarbonSettingsSection';
import { CarbonHeaderTotal } from '@/components/carbon/CarbonHeaderTotal';
import { CarbonMobileSummary } from '@/components/carbon/CarbonMobileSummary';
import { useCarbonUiStore } from '@/components/carbon/carbonUiStore';
import { useAppStore } from '@/state/appStore';
import { createDefaultSchedule } from '@/data/defaultBudget';
import type { CostItem, CostSchedule, ProjectProperty } from '@/types/costModel';
import type { CarbonAssignment } from '@/types/carbonModel';
import { changeLanguage } from '@/i18n/config';

vi.mock('@/hooks/useFileOperations', () => ({ useFileOperations: () => ({ saveFile: vi.fn() }) }));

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
const carbon = (factor: number): CarbonAssignment => ({ factors: { 'A1-A3': factor }, declaredUnit: 'kg', dataType: 'own', source: 's', sourceVersion: '', sourceDate: null });

/** Two resource rows in kg: `a` and `b` kg with factor 1 each (`b` null = no factor). */
function items(a: number, b: number | null, bQty = 10): CostItem[] {
  return [
    mkItem({ id: 'h', rowType: 'chapter', verrekenbaar: 'V' }),
    mkItem({ id: 'p', parentId: 'h', depth: 1, rowType: 'begrotingspost', sortOrder: 1 }),
    mkItem({ id: 'ra', parentId: 'p', depth: 2, unit: 'kg', quantity: a, normUnitPrice: 2, resourceType: 'materiaal', sortOrder: 2, carbon: carbon(1) }),
    mkItem({ id: 'rb', parentId: 'p', depth: 2, unit: 'kg', quantity: bQty, normUnitPrice: 3, resourceType: 'materiaal', sortOrder: 3, ...(b !== null ? { carbon: carbon(b) } : {}) }),
  ];
}
const bvo = (value: number | null, id = 'bvo', name = 'BVO'): ProjectProperty => ({ id, name, value, unit: 'm²' } as ProjectProperty);

let node: HTMLDivElement, root: Root;
const s = () => useAppStore.getState();
const norm = (x: string | null | undefined) => (x ?? '').replace(/[  ]/g, ' ');

function load(list: CostItem[], schedule: Partial<CostSchedule> = {}) {
  useAppStore.setState({ documents: [], activeDocumentId: '' } as never);
  s().addDocument({ id: 'doc', fileName: 'Test', items: list, schedule: { ...createDefaultSchedule(), projectProperties: [], ...schedule } });
  s().updateDocument('doc', { isModified: false });
}
const modified = () => s().documents.find((d) => d.id === 'doc')!.isModified;
async function render(el: React.ReactElement) { await act(async () => root.render(el)); }

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  useCarbonUiStore.setState({ cardFocusRequest: null, reportOpen: false });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  document.body.innerHTML = '';
});

describe('ribbon toggle', () => {
  it('first on creates { enabled: true }; off keeps the row data and the area choice; document marked modified', async () => {
    load(items(5, null));
    await render(<CarbonRibbonToggle />);
    const btn = node.querySelector('button')!;
    expect(norm(btn.textContent)).toBe('Carbon');
    expect(btn.classList.contains('active')).toBe(false);
    expect(norm(btn.getAttribute('title'))).toBe('Turn on carbon (kg CO₂e, A1–A3) next to cost in this estimate');

    await act(async () => btn.click());
    expect(s().schedule.carbon).toEqual({ enabled: true });
    expect(modified()).toBe(true);
    expect(btn.classList.contains('active')).toBe(true);
    expect(btn.getAttribute('title')).toContain('Carbon is on for this estimate.');

    useAppStore.setState({ schedule: { ...s().schedule, carbon: { enabled: true, areaPropertyId: 'x' } } });
    const rows = s().items;
    s().updateDocument('doc', { isModified: false });
    await act(async () => btn.click());
    expect(s().schedule.carbon).toEqual({ enabled: false, areaPropertyId: 'x' });
    expect(s().items).toBe(rows);
    expect(s().items.find((i) => i.id === 'ra')!.carbon).toEqual(carbon(1));
    expect(modified()).toBe(true);
  });

  it('sits in the Project group of the Home tab next to Variants', async () => {
    load(items(5, null));
    await render(<HomeTab />);
    const labels = [...node.querySelectorAll('.ribbon-btn-label')].map((l) => l.textContent);
    const variants = labels.findIndex((l) => l === 'Variants' || l === 'Varianten');
    expect(labels.indexOf('Carbon')).toBe(variants + 1);
  });
});

describe('settings box in Project details', () => {
  it('the switch turns the feature on and off', async () => {
    load(items(5, null));
    await render(<CarbonSettingsSection />);
    const box = node.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.checked).toBe(false);
    await act(async () => box.click());
    expect(s().schedule.carbon).toEqual({ enabled: true });
    expect(box.checked).toBe(true);
    await act(async () => box.click());
    expect(s().schedule.carbon).toEqual({ enabled: false });
  });

  it('area selector: automatic (unset), m² properties with a value, none = null', async () => {
    load(items(5, null), {
      carbon: { enabled: true },
      projectProperties: [bvo(145), bvo(null, 'empty', 'BTA'), { id: 'len', name: 'Length', value: 20, unit: 'm' } as ProjectProperty, bvo(90, 'loa', 'LOA')],
    });
    await render(<CarbonSettingsSection />);
    const select = () => node.querySelector<HTMLSelectElement>('select')!;
    expect([...select().options].map((o) => norm(o.textContent))).toEqual(['Automatic (BVO)', 'BVO – 145 m²', 'LOA – 90 m²', 'None (do not show per m²)']);
    // Unset: "Automatic", nothing is stored.
    expect(select().value).toBe('__auto');
    expect('areaPropertyId' in s().schedule.carbon!).toBe(false);

    await act(async () => { select().value = 'loa'; select().dispatchEvent(new Event('change', { bubbles: true })); });
    expect(s().schedule.carbon).toEqual({ enabled: true, areaPropertyId: 'loa' });
    expect(modified()).toBe(true);

    await act(async () => { select().value = '__none'; select().dispatchEvent(new Event('change', { bubbles: true })); });
    expect(s().schedule.carbon).toEqual({ enabled: true, areaPropertyId: null });
    expect(select().value).toBe('__none');

    // Back to automatic: the key goes, nothing else changes.
    s().updateDocument('doc', { isModified: false });
    await act(async () => { select().value = '__auto'; select().dispatchEvent(new Event('change', { bubbles: true })); });
    expect(s().schedule.carbon).toEqual({ enabled: true });
    expect('areaPropertyId' in s().schedule.carbon!).toBe(false);
    expect(select().value).toBe('__auto');
    expect(modified()).toBe(true);
  });

  it('automatic from an explicit property removes only the key; Swedish label', async () => {
    await changeLanguage('sv');
    load(items(5, null), { carbon: { enabled: false, areaPropertyId: 'loa' }, projectProperties: [bvo(145), bvo(90, 'loa', 'LOA')] });
    await render(<CarbonSettingsSection />);
    const select = node.querySelector<HTMLSelectElement>('select')!;
    expect(select.value).toBe('loa');
    expect(norm(select.options[0].textContent)).toBe('Automatisk (BVO)');
    // Disabled while off, so switch on first; enabled must stay as it is otherwise.
    await act(async () => { useAppStore.setState({ schedule: { ...s().schedule, carbon: { enabled: true, areaPropertyId: 'loa' } } }); });
    await act(async () => { select.value = '__auto'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(s().schedule.carbon).toEqual({ enabled: true });
  });

  it('no usable area: the hint text', async () => {
    load(items(5, null), { carbon: { enabled: true } });
    await render(<CarbonSettingsSection />);
    expect(node.querySelector('select')).toBeNull();
    expect(norm(node.textContent)).toContain('There is no key figure in m² with a value.');
  });

  it('the area cannot be chosen while the feature is off (no carbon key is created)', async () => {
    load(items(5, null), { projectProperties: [bvo(145)] });
    await render(<CarbonSettingsSection />);
    expect(node.querySelector('select')!.disabled).toBe(true);
    expect('carbon' in s().schedule).toBe(false);
  });
});

describe('header block next to the cost total', () => {
  const block = () => node.querySelector<HTMLButtonElement>('.carbon-header-total')!;
  const number = () => norm(block().querySelector('strong')!.textContent);
  const detail = () => norm(block().querySelector('.carbon-header-detail')!.textContent);

  it('complete, in kg below 10 000 kg, with per m² and the property name', async () => {
    load(items(9000, 1, 870), { carbon: { enabled: true }, projectProperties: [bvo(145)] });
    await render(<CarbonHeaderTotal />);
    expect(block().tagName).toBe('BUTTON');
    expect(block().classList.contains('workspace-total')).toBe(true);
    expect(norm(block().querySelector('.oa-mono-label')!.textContent)).toBe('Carbon · A1–A3');
    expect(number()).toBe('9,870 kg CO₂e');
    expect(block().querySelector('.carbon-tag')).toBeNull();
    expect(detail()).toBe('2 of 2 rows · 68.1 kg CO₂e/m² BVO');
    expect(norm(block().getAttribute('aria-label'))).toBe('Carbon A1–A3: 9,870 kg CO₂e. 2 of 2 rows have a factor. Open the carbon estimate.');
    expect(block().getAttribute('title')).toBe('Carbon estimate for early design stages, A1–A3 only. Not a certified LCA and not a climate declaration.');
    expect(detail()).not.toContain('%');
  });

  it('tonnes from 10 000 kg', async () => {
    load(items(12000, 1, 500), { carbon: { enabled: true } });
    await render(<CarbonHeaderTotal />);
    expect(number()).toBe('12.5 t CO₂e');
    expect(detail()).toBe('2 of 2 rows');
  });

  it('partial: the tag is attached to the number, the partial figure, counts not percentages', async () => {
    load(items(12500, null), { carbon: { enabled: true }, projectProperties: [bvo(145)] });
    await render(<CarbonHeaderTotal />);
    const strong = block().querySelector('strong')!;
    expect(strong.firstElementChild!.textContent).toBe('partial');
    expect(strong.firstElementChild!.classList.contains('carbon-tag')).toBe(true);
    expect(number()).toBe('partial12.5 t CO₂e');
    expect(detail()).toBe('1 of 2 rows · 86.2 kg CO₂e/m² BVO');
    expect(norm(block().getAttribute('aria-label'))).toBe('Carbon A1–A3: incomplete sum, 12.5 t CO₂e. 1 of 2 rows have a factor. Open the carbon estimate.');
  });

  it('no data: the missing tag instead of a number, and the empty sentence', async () => {
    const list = items(5, null).map((i) => (i.id === 'ra' ? (({ carbon: _c, ...rest }) => rest)(i) as CostItem : i));
    load(list, { carbon: { enabled: true }, projectProperties: [bvo(145)] });
    await render(<CarbonHeaderTotal />);
    expect(number()).toBe('missing');
    expect(number()).not.toMatch(/\d/);
    expect(detail()).toBe('No rows with carbon data yet');
  });

  it('opens the carbon report', async () => {
    load(items(5, 1), { carbon: { enabled: true } });
    await render(<CarbonHeaderTotal />);
    await act(async () => block().click());
    expect(useCarbonUiStore.getState().reportOpen).toBe(true);
  });

  it('stands left of the cost total in the workspace header', async () => {
    load(items(5, 1), { carbon: { enabled: true } });
    await render(<WorkspaceHeader />);
    const totals = [...node.querySelectorAll('.workspace-total')];
    expect(totals).toHaveLength(2);
    expect(totals[0].classList.contains('carbon-header-total')).toBe(true);
  });
});

describe('mobile line', () => {
  it('read-only line with the tag on a partial sum', async () => {
    load(items(12500, null), { carbon: { enabled: true } });
    await render(<CarbonMobileSummary />);
    const line = node.querySelector('.mobile-summary')!;
    expect(norm(line.querySelector('span')!.textContent)).toBe('Carbon A1–A3');
    expect(norm(line.querySelector('strong')!.textContent)).toBe('partial12.5 t CO₂e');
    expect(line.querySelector('button, input, select')).toBeNull();
  });
});

describe('feature off', () => {
  it('nothing renders except the toggle and the settings box; the schedule gets no carbon key', async () => {
    load(items(5, 1));
    useAppStore.setState({ activeItemId: 'ra', showPropertiesPanel: true } as never);
    await render(<><CarbonHeaderTotal /><CarbonMobileSummary /></>);
    expect(node.innerHTML).toBe('');
    await render(<><WorkspaceHeader /><PropertiesPanel /><HomeTab /><CarbonSettingsSection /></>);
    expect(node.querySelectorAll('.workspace-total')).toHaveLength(1);
    expect(node.querySelector('.carbon-header-total, .carbon-card, .carbon-mobile-summary, .carbon-tag')).toBeNull();
    expect([...node.querySelectorAll('.ribbon-btn-label')].map((l) => l.textContent)).toContain('Carbon');
    expect(node.querySelector('.carbon-settings')).not.toBeNull();
    expect('carbon' in s().schedule).toBe(false);
    expect(modified()).toBe(false);
  });
});

// ── Round 2 ─────────────────────────────────────────────────────────────────

describe('round 2: header states, all variants, area unset vs none', () => {
  const block = () => node.querySelector<HTMLButtonElement>('.carbon-header-total')!;

  it('"all variants" is in the label, the accessible name and the mobile line', async () => {
    load(items(12500, null), { carbon: { enabled: true }, branchesEnabled: true, activeBranchId: undefined, branches: [{ id: 'main', name: 'main', parentId: null }] } as Partial<CostSchedule>);
    await render(<><CarbonHeaderTotal /><CarbonMobileSummary /></>);
    expect(norm(block().querySelector('.oa-mono-label')!.textContent)).toBe('Carbon · A1–A3 · all variants');
    expect(norm(block().getAttribute('aria-label'))).toBe('Carbon A1–A3: incomplete sum, 12.5 t CO₂e, all variants. 1 of 2 rows have a factor. Open the carbon estimate.');
    const line = node.querySelector('.carbon-mobile-summary')!;
    expect(norm(line.querySelector('span')!.textContent)).toBe('Carbon A1–A3 · all variants');
    expect(norm(line.getAttribute('aria-label'))).toContain('all variants');
  });

  it('a variant active: no "all variants"', async () => {
    load(items(5, 1), { carbon: { enabled: true }, branchesEnabled: true, activeBranchId: 'main', branches: [{ id: 'main', name: 'main', parentId: null }] } as Partial<CostSchedule>);
    await render(<CarbonHeaderTotal />);
    expect(norm(block().textContent)).not.toContain('all variants');
    expect(norm(block().getAttribute('aria-label'))).not.toContain('all variants');
  });

  it('every applicable row in error: the error tag, coverage counts, no number', async () => {
    const list = items(5, null).filter((i) => i.id !== 'rb').map((i) => (i.id === 'ra' ? { ...i, unit: 'm²' } as CostItem : i));
    load(list, { carbon: { enabled: true } });
    await render(<CarbonHeaderTotal />);
    const strong = block().querySelector('strong')!;
    expect(norm(strong.textContent)).toBe('error');
    expect(strong.querySelector('.carbon-tag--error')).not.toBeNull();
    expect(norm(block().querySelector('.carbon-header-detail')!.textContent)).toBe('0 of 1 rows');
    expect(norm(block().getAttribute('aria-label'))).toBe('Carbon A1–A3: error. 0 of 1 rows have a factor. Open the carbon estimate.');
  });

  it('not applicable (only labour): the missing tag and the empty sentence', async () => {
    const list: CostItem[] = [
      mkItem({ id: 'h', rowType: 'chapter', verrekenbaar: 'V' }),
      mkItem({ id: 'p', parentId: 'h', depth: 1, rowType: 'begrotingspost', sortOrder: 1 }),
      mkItem({ id: 'l', parentId: 'p', depth: 2, unit: 'uur', quantity: 8, laborPrice: 50, resourceType: 'arbeid', sortOrder: 2 }),
    ];
    load(list, { carbon: { enabled: true } });
    await render(<CarbonHeaderTotal />);
    expect(norm(block().querySelector('strong')!.textContent)).toBe('missing');
    expect(norm(block().querySelector('.carbon-header-detail')!.textContent)).toBe('No rows with carbon data yet');
  });

  it('unset area with no BVO: "Automatic (no BVO found)", and the explicit "none" can be chosen', async () => {
    load(items(5, null), { carbon: { enabled: true }, projectProperties: [bvo(90, 'loa', 'LOA')] });
    await render(<CarbonSettingsSection />);
    const select = node.querySelector<HTMLSelectElement>('select')!;
    expect(select.value).toBe('__auto');
    expect(norm(select.options[0].textContent)).toBe('Automatic (no BVO found)');
    expect([...select.options].some((o) => o.value === '')).toBe(false);
    await act(async () => { select.value = '__none'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(s().schedule.carbon).toEqual({ enabled: true, areaPropertyId: null });
  });
});
