// Carbon card in the properties panel (UI-SPEC-KLIMAT.md section 2): creating
// an assignment, one undo step per field, the hand-edit rule, conversions and
// their errors, notices, removal, "next row without a factor", read-only
// variants, focus requests, and monetary invariance.
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CarbonCard } from '@/components/carbon/CarbonCard';
import { PropertiesPanel } from '@/components/panels/PropertiesPanel';
import { requestCarbonCardFocus, useCarbonUiStore } from '@/components/carbon/carbonUiStore';
import { useAppStore } from '@/state/appStore';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import type { CostItem } from '@/types/costModel';
import type { CarbonAssignment } from '@/types/carbonModel';
import { changeLanguage } from '@/i18n/config';
import { parseCarbonNumber, parseCarbonNumberDetailed, UNSERVED_REQUEST_MS } from '@/components/carbon/carbonActions';
import { setNumberFormatPreference } from '@/utils/formatting';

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

const deepFreeze = <T,>(o: T): T => {
  if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); }
  return o;
};

/** A library-style assignment (frozen, generic, with a source). */
const libraryCarbon = (): CarbonAssignment => deepFreeze({
  factors: { 'A1-A3': 2 }, declaredUnit: 'kg', dataType: 'generic', source: 'Generic database', sourceVersion: '1.0',
  sourceDate: '2025-01-15', indicator: 'GWP-GHG', libraryItemId: 'lib-1', appliedAt: '2026-11-01T10:00:00.000Z',
});

/**
 * h1 chapter
 *   p1 post: r1 m³ no carbon · r2 kg library carbon (frozen) · r3 '%' no carbon · r4 labour · t1 text row
 *            r5 m³ with a conversion entered for m² (stale) · r6 ton with factor per kg (built-in)
 *   p2 bare post (own price, no rows)
 *   p3 post: r7 kg no carbon
 */
function fixture(): CostItem[] {
  let order = 0;
  const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
  return [
    row({ id: 'h1', rowType: 'chapter', description: 'Chapter', verrekenbaar: 'V' }),
    row({ id: 'p1', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Walls', quantity: 1, unit: 'st' }),
    row({ id: 'r1', parentId: 'p1', depth: 2, description: 'Concrete', unit: 'm³', quantity: 14, normUnitPrice: 110, resourceType: 'materiaal' }),
    row({ id: 'r2', parentId: 'p1', depth: 2, description: 'Steel', unit: 'kg', quantity: 10, normUnitPrice: 2.5, resourceType: 'materiaal', carbon: libraryCarbon() }),
    row({ id: 'r3', parentId: 'p1', depth: 2, description: 'Percent row', unit: '%', quantity: 3, normUnitPrice: 1, resourceType: 'materiaal' }),
    row({ id: 'r4', parentId: 'p1', depth: 2, description: 'Labour', unit: 'uur', quantity: 8, laborPrice: 50, resourceType: 'arbeid' }),
    row({ id: 't1', parentId: 'p1', depth: 2, rowType: 'tekstregel', description: 'A text row' }),
    row({ id: 'r5', parentId: 'p1', depth: 2, description: 'Screed', unit: 'm³', quantity: 2, normUnitPrice: 90, resourceType: 'materiaal',
      carbon: { factors: { 'A1-A3': 0.1 }, declaredUnit: 'kg', conversion: { fromUnit: 'm²', factor: 12, note: 'old basis' }, dataType: 'own', source: 'x', sourceVersion: '', sourceDate: null } }),
    row({ id: 'r6', parentId: 'p1', depth: 2, description: 'Rebar', unit: 'ton', quantity: 1.5, normUnitPrice: 900, resourceType: 'materiaal',
      carbon: { factors: { 'A1-A3': 1.2 }, declaredUnit: 'kg', dataType: 'own', source: 'y', sourceVersion: '', sourceDate: null } }),
    row({ id: 'p2', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Lump sum', quantity: 1, normUnitPrice: 500 }),
    row({ id: 'p3', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Floors', quantity: 1 }),
    row({ id: 'r7', parentId: 'p3', depth: 2, description: 'Tiles', unit: 'kg', quantity: 40, normUnitPrice: 3, resourceType: 'materiaal' }),
  ];
}

let node: HTMLDivElement, root: Root;
const s = () => useAppStore.getState();
const itemOf = (id: string) => s().items.find((i) => i.id === id)!;
const carbonOf = (id: string) => (itemOf(id) as { carbon?: CarbonAssignment }).carbon;
const norm = (x: string | null | undefined) => (x ?? '').replace(/[  ]/g, ' ');

function load(items: CostItem[] = fixture(), enabled = true) {
  useAppStore.setState({ documents: [], activeDocumentId: '' } as never);
  s().addDocument({ id: 'doc', fileName: 'Test', items, schedule: { ...createDefaultSchedule(), carbon: enabled ? { enabled: true } : undefined, projectProperties: [] } });
  useAppStore.setState({ undoStack: [], redoStack: [], showPropertiesPanel: true, gridView: 'st', activeContentTab: 'grid' } as never);
  s().updateDocument('doc', { isModified: false });
}
const modified = () => s().documents.find((d) => d.id === 'doc')!.isModified;

const Harness: React.FC<{ id: string }> = ({ id }) => {
  const item = useAppStore((st) => st.items.find((i) => i.id === id));
  return item ? <CarbonCard key={id} item={item} /> : null;
};
async function renderCard(id: string) {
  await act(async () => root.render(<Harness id={id} />));
}

function field<T extends HTMLElement = HTMLInputElement>(label: string): T {
  const l = [...node.querySelectorAll('label')].find((x) => norm(x.textContent) === label);
  if (!l) throw new Error(`no label ${label}`);
  return document.getElementById(l.htmlFor) as T;
}
function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
async function commit(label: string, value: string, how: 'enter' | 'blur' = 'enter') {
  const el = field<HTMLInputElement>(label);
  await act(async () => { el.focus(); typeInto(el, value); });
  await act(async () => {
    if (how === 'enter') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    else el.blur();
  });
}
async function choose(label: string, value: string) {
  const el = field<HTMLSelectElement>(label);
  await act(async () => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); });
}
const alerts = () => [...node.querySelectorAll('[role="alert"]')].map((e) => norm(e.textContent));
const statuses = () => [...node.querySelectorAll('[role="status"]')].map((e) => norm(e.textContent));
const button = (text: string) => [...node.querySelectorAll('button')].find((b) => norm(b.textContent) === text)!;
async function undo() {
  await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  useCarbonUiStore.setState({ cardFocusRequest: null, reportOpen: false });
  load();
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  document.body.innerHTML = '';
});

describe('creating an assignment from a factor', () => {
  it('stores exactly the minimal assignment with the row unit, as one undo step', async () => {
    await renderCard('r1');
    expect(field<HTMLSelectElement>('kg CO₂e per').value).toBe('m³');
    await commit('CO₂e factor A1–A3', '0.12');
    const c = carbonOf('r1')!;
    expect(c).toEqual({ factors: { 'A1-A3': 0.12 }, declaredUnit: 'm³', dataType: 'own', source: '', sourceVersion: '', sourceDate: null, appliedAt: c.appliedAt });
    expect(Object.keys(c).sort()).toEqual(['appliedAt', 'dataType', 'declaredUnit', 'factors', 'source', 'sourceDate', 'sourceVersion']);
    expect(Number.isNaN(Date.parse(c.appliedAt!))).toBe(false);
    expect(s().undoStack).toHaveLength(1);
    expect(modified()).toBe(true);
    // Card now shows the result and the "source missing" notice.
    expect(norm(node.querySelector('.carbon-card-value')!.textContent)).toBe('2 kg CO₂e');
    expect(statuses()).toContain('No source given. The factor is counted, and the report lists it as “source missing”.');
    await undo();
    expect(carbonOf('r1')).toBeUndefined();
  });

  it('a declared unit chosen before the factor is used', async () => {
    await renderCard('r1');
    await choose('kg CO₂e per', 'kg');
    expect(carbonOf('r1')).toBeUndefined();
    await commit('CO₂e factor A1–A3', '0.12');
    expect(carbonOf('r1')!.declaredUnit).toBe('kg');
  });

  it('negative factors are accepted', async () => {
    await renderCard('r1');
    await commit('CO₂e factor A1–A3', '-5', 'blur');
    expect(carbonOf('r1')!.factors).toEqual({ 'A1-A3': -5 });
  });

  it('an invalid number changes nothing and says so', async () => {
    await renderCard('r1');
    await commit('CO₂e factor A1–A3', '12abc');
    expect(carbonOf('r1')).toBeUndefined();
    expect(s().undoStack).toHaveLength(0);
    expect(alerts()).toEqual(['Enter the factor as a number.']);
    expect(field('CO₂e factor A1–A3').getAttribute('aria-invalid')).toBe('true');

    await act(async () => root.unmount()); root = createRoot(node);
    await renderCard('r2');
    const before = carbonOf('r2');
    await commit('CO₂e factor A1–A3', 'abc');
    expect(carbonOf('r2')).toBe(before);
    expect(alerts()).toEqual(['Enter the factor as a number.']);
  });

  it('a row unit that is not a carbon unit is never used as declared unit', async () => {
    await renderCard('r3');
    expect(field<HTMLSelectElement>('kg CO₂e per').value).toBe('');
    await commit('CO₂e factor A1–A3', '2');
    expect(carbonOf('r3')).toBeUndefined();
    expect(field<HTMLSelectElement>('kg CO₂e per').getAttribute('aria-invalid')).toBe('true');
    expect(alerts()).toHaveLength(1);
    // Choosing the unit creates the assignment with the pending factor.
    await choose('kg CO₂e per', 'kg');
    expect(carbonOf('r3')).toMatchObject({ factors: { 'A1-A3': 2 }, declaredUnit: 'kg', dataType: 'own' });
    expect(s().undoStack).toHaveLength(1);
    // No conversion can start from '%': no conversion field, a generic error.
    expect(node.textContent).not.toContain("Conversion from the row's unit");
    expect(alerts()).toEqual(['The carbon value of this row cannot be calculated. Check unit, conversion and factor.']);
  });
});

describe('editing an existing (frozen, library) assignment', () => {
  it('each field stores its value as one undo step, undo restores the assignment exactly', async () => {
    const original = carbonOf('r2')!;
    const snapshot = JSON.parse(JSON.stringify(original));
    await renderCard('r2');
    const steps: Array<[() => Promise<void>, (c: CarbonAssignment) => void]> = [
      [() => commit('Source', '  Other database '), (c) => expect(c.source).toBe('Other database')],
      [() => commit('Version', '2.1', 'blur'), (c) => expect(c.sourceVersion).toBe('2.1')],
      [() => commit('Date of the data', '2024-06-30', 'blur'), (c) => expect(c.sourceDate).toBe('2024-06-30')],
      [() => commit('Date of the data', '', 'blur'), (c) => expect(c.sourceDate).toBeNull()],
      [() => choose('Data type', 'specific'), (c) => expect(c.dataType).toBe('specific')],
      [() => choose('Indicator', 'GWP-total'), (c) => expect(c.indicator).toBe('GWP-total')],
      [() => choose('Indicator', ''), (c) => expect('indicator' in c).toBe(false)],
      [() => commit('ID in the source', 'EPD-123'), (c) => expect(c.sourceItemId).toBe('EPD-123')],
      [() => commit('Link', 'https://example.org/epd/123'), (c) => expect(c.sourceUrl).toBe('https://example.org/epd/123')],
      [() => commit('Note', 'Average of two EPDs', 'blur'), (c) => expect(c.note).toBe('Average of two EPDs')],
      [() => choose('kg CO₂e per', 'ton'), (c) => expect(c.declaredUnit).toBe('ton')],
    ];
    for (const [step, check] of steps) {
      const before = JSON.parse(JSON.stringify(carbonOf('r2')));
      const depth = s().undoStack.length;
      await step();
      check(carbonOf('r2')!);
      expect(s().undoStack).toHaveLength(depth + 1);
      await undo();
      expect(JSON.parse(JSON.stringify(carbonOf('r2')))).toEqual(before);
      await step();
    }
    // The frozen library object itself was never touched.
    expect(Object.isFrozen(original)).toBe(true);
    expect(JSON.parse(JSON.stringify(original))).toEqual(snapshot);
    expect(carbonOf('r2')).not.toBe(original);
  });

  it('changing the factor by hand on a non-own assignment sets it to own and says so', async () => {
    const original = carbonOf('r2')!;
    await renderCard('r2');
    expect(statuses()).not.toContain('The value was changed by hand, so the data type is now Own value.');
    await commit('CO₂e factor A1–A3', '3');
    expect(carbonOf('r2')!.factors['A1-A3']).toBe(3);
    expect(carbonOf('r2')!.dataType).toBe('own');
    expect(carbonOf('r2')!.source).toBe('Generic database');
    expect(statuses()).toContain('The value was changed by hand, so the data type is now Own value.');
    expect(field<HTMLSelectElement>('Data type').value).toBe('own');
    expect(original.dataType).toBe('generic');
    expect(original.factors['A1-A3']).toBe(2);
  });

  it('committing the unchanged value writes nothing', async () => {
    await renderCard('r2');
    await commit('CO₂e factor A1–A3', '2');
    expect(s().undoStack).toHaveLength(0);
    expect(carbonOf('r2')!.dataType).toBe('generic');
  });

  it('sourceUrl: only http/https is rendered as a link or accepted', async () => {
    await renderCard('r2');
    await commit('Link', 'javascript:alert(1)');
    expect(carbonOf('r2')!.sourceUrl).toBeUndefined();
    expect(field('Link').getAttribute('aria-invalid')).toBe('true');

    // A hostile value from a file is shown as text, never as a link.
    await act(async () => {
      useAppStore.setState({ items: s().items.map((i) => (i.id === 'r2' ? { ...i, carbon: { ...libraryCarbon(), sourceUrl: 'javascript:alert(1)' } } : i)) });
    });
    expect(node.querySelector('a')).toBeNull();
    expect(node.querySelector('.carbon-card-link')!.textContent).toBe('javascript:alert(1)');

    await act(async () => {
      useAppStore.setState({ items: s().items.map((i) => (i.id === 'r2' ? { ...i, carbon: { ...libraryCarbon(), sourceUrl: 'https://example.org/a' } } : i)) });
    });
    const a = node.querySelector('a')!;
    expect(a.getAttribute('href')).toBe('https://example.org/a');
    expect(a.getAttribute('rel')).toContain('noopener');
  });

  it('removing carbon data is one undo step and the row becomes missing', async () => {
    await renderCard('r2');
    const before = JSON.parse(JSON.stringify(carbonOf('r2')));
    await act(async () => button('Remove carbon data').click());
    expect(carbonOf('r2')).toBeUndefined();
    expect(s().undoStack).toHaveLength(1);
    expect(node.querySelector('.oa-chip--warning')!.textContent).toBe('missing');
    await undo();
    expect(JSON.parse(JSON.stringify(carbonOf('r2')))).toEqual(before);
  });

  it('factor 0 without a note gives the notice; a note removes it', async () => {
    await renderCard('r2');
    await commit('CO₂e factor A1–A3', '0');
    expect(carbonOf('r2')!.factors['A1-A3']).toBe(0);
    expect(field('CO₂e factor A1–A3').value).toBe('0');
    const zero = 'The factor is 0. Say why in the note, so it reads as a deliberate assumption.';
    expect(statuses()).toContain(zero);
    await commit('Note', 'Reused material', 'blur');
    expect(statuses()).not.toContain(zero);
  });
});

describe('conversions', () => {
  it('same unit: no conversion field', async () => {
    await renderCard('r1');
    await commit('CO₂e factor A1–A3', '0.12');
    expect(node.textContent).not.toContain("Conversion from the row's unit");
    expect(alerts()).toEqual([]);
  });

  it('unknown combination: the error asks for the conversion; a valid one is stored from the row unit', async () => {
    await renderCard('r1');
    await commit('CO₂e factor A1–A3', '0.12');
    await choose('kg CO₂e per', 'kg');
    expect(alerts()).toEqual(['The row is in m³ but the factor is per kg. Enter how many kg one m³ is. No conversion is assumed.']);
    expect(carbonOf('r1')!.conversion).toBeUndefined();

    await commit("Conversion from the row's unit", '0');
    expect(alerts()).toEqual(['The conversion must be a number greater than 0.']);
    await commit("Conversion from the row's unit", 'abc');
    expect(alerts()).toEqual(['The conversion must be a number greater than 0.']);
    expect(carbonOf('r1')!.conversion).toBeUndefined();

    const depth = s().undoStack.length;
    await commit("Conversion from the row's unit", '2400');
    expect(carbonOf('r1')!.conversion).toEqual({ fromUnit: 'm³', factor: 2400 });
    expect(s().undoStack).toHaveLength(depth + 1);
    expect(alerts()).toEqual([]);
    expect(norm(node.querySelector('.carbon-card-value')!.textContent)).toBe('4,032 kg CO₂e');

    // Note on the conversion.
    const note = node.querySelector<HTMLInputElement>('input[placeholder="Basis for the conversion, e.g. density"]')!;
    await act(async () => { note.focus(); typeInto(note, 'density C30/37'); });
    await act(async () => { note.blur(); });
    expect(carbonOf('r1')!.conversion).toEqual({ fromUnit: 'm³', factor: 2400, note: 'density C30/37' });

    // Back to the row's unit: the stored conversion goes.
    await choose('kg CO₂e per', 'm³');
    expect('conversion' in carbonOf('r1')!).toBe(false);
  });

  it('built-in pair: read-only line, no field', async () => {
    await renderCard('r6');
    expect(norm(node.textContent)).toContain('1 ton = 1,000 kg (built-in conversion)');
    expect([...node.querySelectorAll('label')].some((l) => norm(l.textContent) === "Conversion from the row's unit")).toBe(false);
    expect(alerts()).toEqual([]);
  });

  it('stale conversion (entered for m², row now m³): error with the previous value; a new one replaces it', async () => {
    await renderCard('r5');
    expect(alerts()).toEqual(['The conversion was entered for m², but the row is now in m³. Enter the conversion again.Previous: 1 m² = 12 kg']);
    expect(field("Conversion from the row's unit").value).toBe('');
    await commit("Conversion from the row's unit", '2400');
    expect(carbonOf('r5')!.conversion).toEqual({ fromUnit: 'm³', factor: 2400 });
    expect(alerts()).toEqual([]);
  });
});

describe('read-only variants and rows without a card', () => {
  it('post: coverage, chip and the rows to complete as buttons', async () => {
    await renderCard('p1');
    expect(node.querySelector('input, select, textarea')).toBeNull();
    expect(norm(node.textContent)).toContain('2 of 5 rows have a factor');
    // One "partial" marker only: the tag on the number, no duplicate chip (the stage chip stays).
    expect([...node.querySelectorAll('.oa-chip')].map((c) => c.textContent)).toEqual(['A1–A3']);
    expect(norm(node.querySelector('.carbon-card-value')!.textContent)).toBe('partial1,820 kg CO₂e');
    expect(node.querySelectorAll('.carbon-card-value .carbon-tag')).toHaveLength(1);
    expect((norm(node.querySelector('.carbon-card')!.textContent).match(/partial/g) ?? [])).toHaveLength(1);
    expect(norm(node.querySelector('summary')!.textContent)).toBe('Rows to complete (3)');
    const jumps = [...node.querySelectorAll<HTMLButtonElement>('.carbon-card-jump')].map((b) => norm(b.textContent));
    expect(jumps).toEqual(['missingConcrete', 'missingPercent row', 'errorScreed']);
  });

  it('chapter: read-only summary', async () => {
    await renderCard('h1');
    expect(node.querySelector('input, select, textarea')).toBeNull();
    expect(norm(node.textContent)).toContain('of 7 rows have a factor');
  });

  it('bare post: the bare-post sentence', async () => {
    await renderCard('p2');
    expect(statuses()).toEqual(['This post has a cost but no resource rows. Add a resource row to give it a CO₂e factor.']);
    expect(node.querySelector('input, select, textarea')).toBeNull();
  });

  it('labour: not applicable', async () => {
    await renderCard('r4');
    expect(norm(node.textContent)).toContain('Labour and equipment are outside A1–A3 and are not counted.');
    expect([...node.querySelectorAll('.oa-chip')].map((c) => c.textContent)).toContain('not applicable');
    expect(node.querySelector('input, select, textarea')).toBeNull();
  });

  it('text, blank, markup and staart rows: no card', async () => {
    load([...fixture(),
      mkItem({ id: 'w1', parentId: 'p1', depth: 2, rowType: 'witregel', sortOrder: 50 }),
      mkItem({ id: 'm1', parentId: 'p1', depth: 2, rowType: 'regel', unit: '%', quantity: 5, percentageBase: 'subtotal', sortOrder: 51 }),
      mkItem({ id: 's1', rowType: 'staart_ak', description: 'AK', quantity: 5, sortOrder: 52 }),
    ]);
    for (const id of ['t1', 'w1', 'm1', 's1']) {
      await renderCard(id);
      expect(node.querySelector('.carbon-card')).toBeNull();
    }
  });

  it('feature off: no card at all', async () => {
    load(fixture(), false);
    for (const id of ['r1', 'r2', 'p1', 'p2', 'r4']) {
      await renderCard(id);
      expect(node.innerHTML).toBe('');
    }
  });
});

describe('next row without a factor', () => {
  it('follows missingIds and errorIds in tree order, wraps around, and says when none is left', async () => {
    await act(async () => root.render(<PropertiesPanel />));
    useAppStore.setState({ activeItemId: 'r2' } as never);
    await act(async () => root.render(<PropertiesPanel />));
    // Tree order of rows to complete: r1 (missing), r3 (missing), r5 (error), p2 (bare post), r7 (missing).
    // The chain is walked with the button alone, also across the bare post's read-only card.
    const visit = async () => { await act(async () => button('Next row without a factor').click()); return s().activeItemId; };
    expect(await visit()).toBe('r3');
    expect(await visit()).toBe('r5');
    expect(await visit()).toBe('p2');
    expect(node.querySelector('.carbon-card input')).toBeNull();
    expect(document.activeElement).toBe(button('Next row without a factor'));
    expect(await visit()).toBe('r7');
    expect(await visit()).toBe('r1');
    expect(document.activeElement).toBe(field('CO₂e factor A1–A3'));
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
    expect(await visit()).toBe('r3');
  });

  it('posts and chapters have the control too', async () => {
    useAppStore.setState({ activeItemId: 'h1' } as never);
    await act(async () => root.render(<PropertiesPanel />));
    await act(async () => button('Next row without a factor').click());
    expect(s().activeItemId).toBe('r1');
  });

  it('nothing missing anywhere: the button is disabled and described by the "every row" sentence (P4)', async () => {
    const items = fixture().filter((i) => ['h1', 'p1', 'r2'].includes(i.id));
    load(items);
    for (const id of ['r2', 'p1', 'h1']) {
      useAppStore.setState({ activeItemId: id } as never);
      await act(async () => root.render(<PropertiesPanel />));
      const btn = button('Next row without a factor');
      expect(btn.disabled).toBe(true);
      const description = document.getElementById(btn.getAttribute('aria-describedby')!);
      expect(description!.textContent).toBe('Every row that needs a factor has one.');
    }
    // A focus request on a read-only card with a disabled button lands on the card itself.
    await act(async () => requestCarbonCardFocus('h1'));
    expect(document.activeElement).toBe(node.querySelector('.carbon-card'));
  });

  it('only this row is missing: disabled, without the "every row" sentence', async () => {
    const items = fixture().filter((i) => ['h1', 'p1', 'r1'].includes(i.id));
    load(items);
    useAppStore.setState({ activeItemId: 'r1' } as never);
    await act(async () => root.render(<PropertiesPanel />));
    const btn = button('Next row without a factor');
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-describedby')).toBeNull();
    expect(norm(node.textContent)).not.toContain('Every row that needs a factor has one.');
  });

  it('rows left: enabled', async () => {
    useAppStore.setState({ activeItemId: 'r2' } as never);
    await act(async () => root.render(<PropertiesPanel />));
    expect(button('Next row without a factor').disabled).toBe(false);
  });
});

describe('focus requests from the grid', () => {
  it('is handled once and cleared: factor field focused', async () => {
    useAppStore.setState({ activeItemId: 'r1' } as never);
    await act(async () => root.render(<PropertiesPanel />));
    await act(async () => requestCarbonCardFocus('r1'));
    expect(document.activeElement).toBe(field('CO₂e factor A1–A3'));
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
  });

  it('a row with a unit error focuses the conversion field', async () => {
    useAppStore.setState({ activeItemId: 'r5' } as never);
    await act(async () => root.render(<PropertiesPanel />));
    await act(async () => requestCarbonCardFocus('r5'));
    expect(document.activeElement).toBe(field("Conversion from the row's unit"));
  });

  it('a request for another row selects it first; a chapter from a footer row works', async () => {
    useAppStore.setState({ activeItemId: 'r1' } as never);
    await act(async () => root.render(<PropertiesPanel />));
    await act(async () => requestCarbonCardFocus('footer:h1'));
    expect(s().activeItemId).toBe('h1');
    // A read-only card focuses its "next row without a factor" button.
    expect(document.activeElement).toBe(button('Next row without a factor'));
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
  });

  it('a request for a row without a card is cleared and changes nothing', async () => {
    useAppStore.setState({ activeItemId: 'r1' } as never);
    await act(async () => root.render(<PropertiesPanel />));
    await act(async () => requestCarbonCardFocus('t1'));
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
    expect(s().activeItemId).toBe('r1');
    await act(async () => requestCarbonCardFocus('no-such-row'));
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
  });

  it('Esc drops the draft and gives focus back to the grid', async () => {
    const grid = document.createElement('div'); grid.className = 'cost-grid'; grid.tabIndex = 0; document.body.append(grid);
    await renderCard('r2');
    const input = field('CO₂e factor A1–A3');
    await act(async () => { input.focus(); typeInto(input, '99'); });
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(document.activeElement).toBe(grid);
    expect(carbonOf('r2')!.factors['A1-A3']).toBe(2);
    expect(s().undoStack).toHaveLength(0);
  });
});

describe('monetary invariance', () => {
  it('card edits never change a total, a unit price or the grand total', async () => {
    const money = () => s().items.map((i) => [i.id, i.total, i.unitPrice, i.normUnitPrice, i.materialPrice, i.laborPrice]);
    const grand = () => { const b = getStaartBreakdown(s().items); return [b.aanneemsom, b.aanneemsomExcl, b.aanneemsomAfgerond, b.afronding]; };
    const before = money(), grandBefore = grand();
    await renderCard('r1');
    await commit('CO₂e factor A1–A3', '0.12');
    await choose('kg CO₂e per', 'kg');
    await commit("Conversion from the row's unit", '2400');
    await commit('Source', 'Somewhere');
    await choose('Data type', 'generic');
    await commit('CO₂e factor A1–A3', '0.2');
    await act(async () => root.unmount()); root = createRoot(node);
    await renderCard('r2');
    await commit('Note', 'n', 'blur');
    await act(async () => button('Remove carbon data').click());
    await undo();
    expect(money()).toEqual(before);
    expect(grand()).toEqual(grandBefore);
    expect(grandBefore[0]).toBeGreaterThan(0);
  });
});

// ── Round 2 ─────────────────────────────────────────────────────────────────

describe('properties panel hook: switching rows (feature off and on)', () => {
  for (const enabled of [false, true]) {
    it(`keeps exactly one card of each kind, no duplicate keys (feature ${enabled ? 'on' : 'off'})`, async () => {
      const priceOrigin = { itemId: 'a', catalogueId: 'c', catalogueVersion: '1', source: 's', priceDate: null, currency: 'EUR', unit: 'm³', price: 110, appliedAt: '2026-01-01T00:00:00Z', locked: false };
      load(fixture().map((i) => (i.id === 'r1' ? { ...i, priceOrigin } as CostItem : i)), enabled);
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        for (const id of ['r1', 'r2', 'p1', 'r1', 'p2']) {
          await act(async () => { useAppStore.setState({ activeItemId: id } as never); });
          await act(async () => root.render(<PropertiesPanel />));
          // Quantity origin + price origin share the class with the carbon card; count them apart.
          const originCards = node.querySelectorAll('section.quantity-origin-card:not(.carbon-card)');
          expect(originCards).toHaveLength(id === 'r1' ? 2 : 1);
          expect(node.querySelectorAll('.carbon-card').length).toBe(enabled ? 1 : 0);
        }
        expect(spy.mock.calls.some((c) => c.map(String).join(' ').includes('same key'))).toBe(false);
      } finally {
        spy.mockRestore();
      }
    });
  }
});

describe('item.carbon from a file: what the calculation accepts is editable (N1)', () => {
  const generic = 'The carbon value of this row cannot be calculated. Check unit, conversion and factor.';
  const base = { factors: { 'A1-A3': 2 }, declaredUnit: 'kg', dataType: 'own', source: 's', sourceVersion: '1', sourceDate: '2025-01-15' };
  /** r2 is 10 kg: every shape below calculates to 20 kg. */
  const calculating: Array<[string, unknown]> = [
    ['note null', { ...base, note: null }],
    ['sourceUrl null', { ...base, sourceUrl: null }],
    ['sourceItemId null', { ...base, sourceItemId: null }],
    ['appliedAt null', { ...base, appliedAt: null }],
    ['libraryItemId null', { ...base, libraryItemId: null }],
    ['conversion.note null', { ...base, conversion: { fromUnit: 'm³', factor: 2400, note: null } }],
    ['sourceVersion missing', (({ sourceVersion: _v, ...rest }) => rest)(base)],
    ['dataType missing', (({ dataType: _d, ...rest }) => rest)(base)],
    ['unknown indicator', { ...base, indicator: 'GWP-xyz' }],
    ['indicator null', { ...base, indicator: null }],
    ['date-time sourceDate', { ...base, sourceDate: '2025-01-15T10:00:00Z' }],
    ['sourceDate missing', (({ sourceDate: _d, ...rest }) => rest)(base)],
    ['sourceDate 12', { ...base, sourceDate: 12 }],
    ['source {}', { ...base, source: {} }],
    ['A4 null beside A1-A3', { ...base, factors: { 'A1-A3': 2, A4: null } }],
  ];
  it.each(calculating)('%s: editable, no alert, the header figure shown', async (_label, shape) => {
    await act(async () => { useAppStore.setState({ items: s().items.map((i) => (i.id === 'r2' ? { ...i, carbon: shape } as never : i)) }); });
    await renderCard('r2');
    expect(alerts()).toEqual([]);
    expect(norm(node.querySelector('.carbon-card-value')!.textContent)).toBe('20 kg CO₂e');
    expect(field('CO₂e factor A1–A3').value).toBe('2');
  });

  it('wrong-typed fields show as empty / not set; one edit stores a clean object', async () => {
    const raw = deepFreeze({
      factors: { 'A1-A3': 2, A4: null }, declaredUnit: 'kg', conversion: null, dataType: 'bogus', source: {}, sourceDate: '2025-01-15T10:00:00Z',
      indicator: 'GWP-xyz', note: null, sourceUrl: null, sourceItemId: 7, appliedAt: null, libraryItemId: null, locked: 'yes',
    });
    await act(async () => { useAppStore.setState({ items: s().items.map((i) => (i.id === 'r2' ? { ...i, carbon: raw } as never : i)) }); });
    await renderCard('r2');
    expect(field<HTMLSelectElement>('Data type').value).toBe('');
    expect(field<HTMLSelectElement>('Indicator').value).toBe('');
    expect(field('Source').value).toBe('');
    expect(field('Version').value).toBe('');
    expect(field('Date of the data').value).toBe('2025-01-15');
    await commit('Note', 'Checked', 'blur');
    expect(carbonOf('r2')).toEqual({ factors: { 'A1-A3': 2 }, declaredUnit: 'kg', source: '', sourceVersion: '', sourceDate: '2025-01-15', note: 'Checked' });
    expect(Object.keys(carbonOf('r2')!)).toEqual(['factors', 'declaredUnit', 'source', 'sourceVersion', 'sourceDate', 'note']);
    expect(s().undoStack).toHaveLength(1);
  });

  it('a commit that only changes nothing visible writes nothing (no normalisation-only write)', async () => {
    await act(async () => { useAppStore.setState({ items: s().items.map((i) => (i.id === 'r2' ? { ...i, carbon: { ...base, note: null } } as never : i)) }); });
    await renderCard('r2');
    await commit('CO₂e factor A1–A3', '2.0');
    await choose('kg CO₂e per', 'kg');
    expect(s().undoStack).toHaveLength(0);
    expect(modified()).toBe(false);
  });

  const rejected: unknown[] = [
    'x', [1], { factors: 'x', declaredUnit: 'kg' }, { factors: { 'A1-A3': '2' }, declaredUnit: 'kg' },
    { factors: { 'A1-A3': 2 } }, { ...base, conversion: 5 }, { ...base, declaredUnit: '%' },
    { ...base, conversion: { fromUnit: 'm³', factor: 0 } },
  ];
  it.each(rejected.map((shape) => [JSON.stringify(shape), shape]))('%s (rejected by the calculation): generic error, remove and next only', async (_label, shape) => {
    await act(async () => { useAppStore.setState({ items: s().items.map((i) => (i.id === 'r1' ? { ...i, carbon: shape } as never : i)) }); });
    await renderCard('r1');
    expect(alerts()).toEqual([generic]);
    expect(node.querySelector('input, select, textarea')).toBeNull();
    expect([...node.querySelectorAll('button')].map((b) => norm(b.textContent))).toEqual(['Remove carbon data', 'Next row without a factor']);
    await act(async () => button('Remove carbon data').click());
    expect(carbonOf('r1')).toBeUndefined();
  });
});

describe('writes: no-op guard, frozen input, redo', () => {
  it('typing 2.0 where 2 is shown writes nothing: no undo step, document not modified', async () => {
    await renderCard('r2');
    await commit('CO₂e factor A1–A3', '2.0');
    expect(s().undoStack).toHaveLength(0);
    expect(modified()).toBe(false);
    expect(carbonOf('r2')!.dataType).toBe('generic');
  });

  it('conversion and note edits on a deep-frozen assignment, before and after an undo', async () => {
    const frozen = deepFreeze<CarbonAssignment>({ factors: { 'A1-A3': 0.1 }, declaredUnit: 'kg', conversion: { fromUnit: 'm³', factor: 2400, note: 'a' }, dataType: 'own', source: 's', sourceVersion: '', sourceDate: null });
    await act(async () => { useAppStore.setState({ items: s().items.map((i) => (i.id === 'r1' ? { ...i, carbon: frozen } : i)) }); });
    await renderCard('r1');
    const note = () => node.querySelector<HTMLInputElement>('input[aria-label="Basis for the conversion, e.g. density"]')!;
    await commit("Conversion from the row's unit", '2500');
    expect(carbonOf('r1')!.conversion).toEqual({ fromUnit: 'm³', factor: 2500, note: 'a' });
    await act(async () => { note().focus(); typeInto(note(), 'b'); });
    await act(async () => { note().blur(); });
    expect(carbonOf('r1')!.conversion).toEqual({ fromUnit: 'm³', factor: 2500, note: 'b' });
    expect(frozen.conversion).toEqual({ fromUnit: 'm³', factor: 2400, note: 'a' });
    await undo(); await undo();
    expect(carbonOf('r1')!.conversion).toEqual({ fromUnit: 'm³', factor: 2400, note: 'a' });
    await commit("Conversion from the row's unit", '2600');
    expect(carbonOf('r1')!.conversion).toEqual({ fromUnit: 'm³', factor: 2600, note: 'a' });
    expect(Object.isFrozen(frozen.conversion)).toBe(true);
  });

  it('redo after undo brings the edit back', async () => {
    await renderCard('r2');
    await commit('Source', 'Another');
    await undo();
    expect(carbonOf('r2')!.source).toBe('Generic database');
    await act(async () => { const r = s().redo(); if (r) s().setItems(r); });
    expect(carbonOf('r2')!.source).toBe('Another');
    expect(field('Source').value).toBe('Another');
  });
});

describe('row unit and pending factor', () => {
  it('a row-unit change while the card is open is used for the new assignment (F2)', async () => {
    await renderCard('r1');
    await act(async () => s().updateItem('r1', 'unit', 'kg'));
    expect(field<HTMLSelectElement>('kg CO₂e per').value).toBe('kg');
    await commit('CO₂e factor A1–A3', '0.5');
    expect(carbonOf('r1')!.declaredUnit).toBe('kg');
  });

  it('the placeholder for a non-carbon unit follows a live unit change', async () => {
    await renderCard('r7');
    expect(field<HTMLSelectElement>('kg CO₂e per').value).toBe('kg');
    await act(async () => s().updateItem('r7', 'unit', 'pm'));
    expect(field<HTMLSelectElement>('kg CO₂e per').value).toBe('');
    await commit('CO₂e factor A1–A3', '1');
    expect(carbonOf('r7')).toBeUndefined();
  });

  it('a cleared factor drops the pending value (F3)', async () => {
    await act(async () => s().updateItem('r1', 'unit', 'pm'));
    await renderCard('r1');
    await commit('CO₂e factor A1–A3', '5');
    expect(carbonOf('r1')).toBeUndefined();
    await commit('CO₂e factor A1–A3', '');
    await choose('kg CO₂e per', 'kg');
    expect(carbonOf('r1')).toBeUndefined();
    // A value kept pending is written when the unit is chosen.
    await act(async () => root.unmount()); root = createRoot(node);
    await renderCard('r3');
    await commit('CO₂e factor A1–A3', '5');
    expect(carbonOf('r3')).toBeUndefined();
    await choose('kg CO₂e per', 'm');
    expect(carbonOf('r3')).toMatchObject({ factors: { 'A1-A3': 5 }, declaredUnit: 'm' });
  });
});

describe('D1: declared unit changed by hand', () => {
  it('on a non-own assignment sets own and says so; undo removes the notice (R1)', async () => {
    await renderCard('r2');
    await choose('kg CO₂e per', 'ton');
    expect(carbonOf('r2')).toMatchObject({ declaredUnit: 'ton', dataType: 'own', source: 'Generic database' });
    const notice = 'The value was changed by hand, so the data type is now Own value.';
    expect(statuses()).toContain(notice);
    await undo();
    expect(carbonOf('r2')!.dataType).toBe('generic');
    expect(field<HTMLSelectElement>('Data type').value).toBe('generic');
    expect(statuses()).not.toContain(notice);
  });
});

describe('R1: Esc clears a stale error', () => {
  it('after an invalid entry, Esc removes the alert and aria-invalid', async () => {
    await renderCard('r2');
    await commit('CO₂e factor A1–A3', 'abc');
    expect(alerts()).toHaveLength(1);
    const input = field('CO₂e factor A1–A3');
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(alerts()).toEqual([]);
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.value).toBe('2');
  });
});

describe('S1, S2', () => {
  it('the conversion note has an accessible name', async () => {
    await renderCard('r5');
    expect(node.querySelector('input[aria-label="Basis for the conversion, e.g. density"]')).not.toBeNull();
  });

  it('an error that is not about units shows the generic message', async () => {
    await act(async () => { useAppStore.setState({ items: s().items.map((i) => (i.id === 'r2' ? { ...i, quantity: '10' } as never : i)) }); });
    await renderCard('r2');
    expect([...node.querySelectorAll('.oa-chip')].map((c) => c.textContent)).toContain('error');
    expect(alerts()).toEqual(['The carbon value of this row cannot be calculated. Check unit, conversion and factor.']);
  });
});

describe('D2: number entry', () => {
  const cases: Array<[string, number | null, number | null]> = [
    // text, comma locale, point locale
    ['1.2.3', null, null],
    ['1,2,3', null, null],
    ['1.234', null, 1.234],
    ['1,234', 1.234, null],
    ['2,400', 2.4, null],
    ['2.400', null, 2.4],
    ['12.345', null, 12.345],
    ['0.125', 0.125, 0.125],
    ['0,125', 0.125, 0.125],
    ['00.125', 0.125, 0.125],
    ['12.5', 12.5, 12.5],
    ['12,5', 12.5, 12.5],
    ['1.23456', 1.23456, 1.23456],
    // Four or more ungrouped digits before the other separator cannot be grouping.
    ['1234.567', 1234.567, 1234.567],
    ['1234,567', 1234.567, 1234.567],
    ['1 234.567', null, 1234.567],
    ['1 234,567', 1234.567, null],
    // Space grouping: a head of 1-3 digits, then groups of exactly three.
    ['2 400', 2400, 2400],
    ['12 345 678', 12345678, 12345678],
    ['2\u2009400', 2400, 2400],
    ['2\u00a0400,5', 2400.5, 2400.5],
    ['2\u202f400.5', 2400.5, 2400.5],
    ['10 20', null, null],
    ['12 5', null, null],
    ['0 12', null, null],
    ['1 0000', null, null],
    ['1234 567', null, null],
    // Leading separator, signs, trimming.
    ['.5', 0.5, 0.5],
    [',5', 0.5, 0.5],
    ['.125', 0.125, 0.125],
    ['+5', 5, 5],
    ['\u22125', -5, -5],
    ['-0,5', -0.5, -0.5],
    ['  12,5  ', 12.5, 12.5],
    ['0', 0, 0],
    ['007', 7, 7],
    // A grouped head never starts with 0: a space typed for the decimal sign is rejected whole (P1).
    ['0 125', null, null],
    ['00 125', null, null],
    ['012 345', null, null],
    ['-0 125', null, null],
    ['0 125,5', null, null],
    ['0 125.5', null, null],
    // Rejected whole.
    ['1.234,5', null, null],
    ['1,234.5', null, null],
    ['5.', null, null],
    ['1e3', null, null],
    ['5 kg', null, null],
    ['\u0661\u0662', null, null],
    ['+', null, null],
    ['-', null, null],
    ['', null, null],
    ['  ', null, null],
    ['12abc', null, null],
  ];
  it.each(cases)('%j → comma %s, point %s', (text, comma, point) => {
    expect(parseCarbonNumber(text, ',')).toBe(comma);
    expect(parseCarbonNumber(text, '.')).toBe(point);
  });

  it('in the card, comma locale: ambiguous point form is rejected, unambiguous forms are stored', async () => {
    setNumberFormatPreference('nl-NL');
    try {
      await renderCard('r1');
      await commit('CO₂e factor A1–A3', '1.234');
      expect(carbonOf('r1')).toBeUndefined();
      expect(alerts()).toEqual(['This number can be read in two ways. Write it without a thousands separator and with , as the decimal sign.']);
      await commit('CO₂e factor A1–A3', '0.125');
      expect(carbonOf('r1')!.factors['A1-A3']).toBe(0.125);
      await commit('CO₂e factor A1–A3', '1,234');
      expect(carbonOf('r1')!.factors['A1-A3']).toBe(1.234);
      await choose('kg CO₂e per', 'kg');
      await commit("Conversion from the row's unit", '2 400');
      expect(carbonOf('r1')!.conversion!.factor).toBe(2400);
      await commit("Conversion from the row's unit", '2.400');
      expect(carbonOf('r1')!.conversion!.factor).toBe(2400);
      expect(alerts()).toEqual(['This number can be read in two ways. Write it without a thousands separator and with , as the decimal sign.']);
    } finally {
      setNumberFormatPreference('auto');
    }
  });

  it('in the card, point locale: 1.234 is a decimal number', async () => {
    setNumberFormatPreference('en-US');
    try {
      await renderCard('r1');
      await commit('CO₂e factor A1–A3', '1,234');
      expect(carbonOf('r1')).toBeUndefined();
      await commit('CO₂e factor A1–A3', '1.234');
      expect(carbonOf('r1')!.factors['A1-A3']).toBe(1.234);
    } finally {
      setNumberFormatPreference('auto');
    }
  });
});

describe('focus requests that cannot be served', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('feature off: cleared at once, nothing selected', async () => {
    load(fixture(), false);
    useAppStore.setState({ activeItemId: 'r2' } as never);
    await act(async () => requestCarbonCardFocus('r1'));
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
    expect(s().activeItemId).toBe('r2');
  });

  it('no card mounted: dropped, and a card mounted later does not take focus', async () => {
    useAppStore.setState({ activeItemId: 'r1' } as never);
    await act(async () => requestCarbonCardFocus('r1'));
    expect(useCarbonUiStore.getState().cardFocusRequest).not.toBeNull();
    await act(async () => { await wait(UNSERVED_REQUEST_MS + 50); });
    expect(useCarbonUiStore.getState().cardFocusRequest).toBeNull();
    await act(async () => root.render(<PropertiesPanel />));
    expect(document.activeElement).not.toBe(field('CO₂e factor A1–A3'));
  });
});


// ── Round 3 ─────────────────────────────────────────────────────────────────

describe('round 3', () => {
  it('N3: the chain continues through a row the calculation rejects', async () => {
    await act(async () => { useAppStore.setState({ items: s().items.map((i) => (i.id === 'r3' ? { ...i, carbon: 'x' } as never : i)) }); });
    useAppStore.setState({ activeItemId: 'r2' } as never);
    await act(async () => root.render(<PropertiesPanel />));
    await act(async () => button('Next row without a factor').click());
    expect(s().activeItemId).toBe('r3');
    expect(alerts()).toEqual(['The carbon value of this row cannot be calculated. Check unit, conversion and factor.']);
    expect(document.activeElement).toBe(button('Next row without a factor'));
    await act(async () => button('Next row without a factor').click());
    expect(s().activeItemId).toBe('r5');
  });

  it('N4: a non-unit error on a row with a valid stored conversion shows the generic text', async () => {
    await act(async () => {
      useAppStore.setState({ items: s().items.map((i) => (i.id === 'r1'
        ? { ...i, quantity: '14', carbon: { factors: { 'A1-A3': 0.1 }, declaredUnit: 'kg', conversion: { fromUnit: 'm³', factor: 2400 }, dataType: 'own', source: 's', sourceVersion: '', sourceDate: null } } as never
        : i)) });
    });
    await renderCard('r1');
    expect([...node.querySelectorAll('.oa-chip')].map((c) => c.textContent)).toContain('error');
    expect(alerts()).toEqual(['The carbon value of this row cannot be calculated. Check unit, conversion and factor.']);
  });

  it('N5: "Remove carbon data" resets the chosen declared unit to the row default', async () => {
    await renderCard('r1');
    await choose('kg CO₂e per', 'kg');
    await commit('CO₂e factor A1–A3', '1');
    expect(carbonOf('r1')!.declaredUnit).toBe('kg');
    await act(async () => button('Remove carbon data').click());
    expect(carbonOf('r1')).toBeUndefined();
    expect(field<HTMLSelectElement>('kg CO₂e per').value).toBe('m³');
    await commit('CO₂e factor A1–A3', '2');
    expect(carbonOf('r1')!.declaredUnit).toBe('m³');
  });

  it('selecting the same declared unit creates no undo step and does not mark the document', async () => {
    await renderCard('r2');
    await choose('kg CO₂e per', 'kg');
    expect(s().undoStack).toHaveLength(0);
    expect(modified()).toBe(false);
    expect(carbonOf('r2')!.dataType).toBe('generic');
  });
});


// ── Strings round ───────────────────────────────────────────────────────────

describe('wired strings', () => {
  const ALERT = (texts: Record<'en' | 'sv', string>, lang: 'en' | 'sv') => texts[lang];

  it('parser reasons: ambiguous versus invalid', () => {
    expect(parseCarbonNumberDetailed('1.234', ',').reason).toBe('ambiguous');
    expect(parseCarbonNumberDetailed('2,400', '.').reason).toBe('ambiguous');
    expect(parseCarbonNumberDetailed('1.234,5', ',').reason).toBe('ambiguous');
    expect(parseCarbonNumberDetailed('1,234.5', '.').reason).toBe('ambiguous');
    expect(parseCarbonNumberDetailed('1.234.567', '.').reason).toBe('ambiguous');
    expect(parseCarbonNumberDetailed('0 125', ',').reason).toBe('invalid');
    expect(parseCarbonNumberDetailed('1.2.3', ',').reason).toBe('invalid');
    expect(parseCarbonNumberDetailed('abc', ',').reason).toBe('invalid');
    expect(parseCarbonNumberDetailed('', ',').reason).toBe('empty');
    expect(parseCarbonNumberDetailed('1,234', ',')).toEqual({ value: 1.234, reason: null });
  });

  for (const lang of ['en', 'sv'] as const) {
    it(`ambiguous number in factor and conversion (${lang}, comma notation)`, async () => {
      await changeLanguage(lang);
      setNumberFormatPreference('nl-NL');
      try {
        const text = ALERT({
          en: 'This number can be read in two ways. Write it without a thousands separator and with , as the decimal sign.',
          sv: 'Talet kan läsas på två sätt. Skriv det utan tusentalsavgränsare och med , som decimaltecken.',
        }, lang);
        await renderCard('r1');
        const factorLabel = lang === 'en' ? 'CO₂e factor A1–A3' : 'Klimatfaktor A1–A3';
        await commit(factorLabel, '1.234');
        expect(carbonOf('r1')).toBeUndefined();
        expect(alerts()).toEqual([text]);
        const input = field(factorLabel);
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe(text);
        expect(s().undoStack).toHaveLength(0);
        // Other invalid input keeps the existing text.
        await commit(factorLabel, '0 125');
        expect(alerts()).toEqual([lang === 'en' ? 'Enter the factor as a number.' : 'Ange faktorn som ett tal.']);
        expect(carbonOf('r1')).toBeUndefined();

        await commit(factorLabel, '0,5');
        await choose(lang === 'en' ? 'kg CO₂e per' : 'kg CO₂e per', 'kg');
        const convLabel = lang === 'en' ? "Conversion from the row's unit" : 'Omräkning från radens enhet';
        await commit(convLabel, '2.400');
        expect(carbonOf('r1')!.conversion).toBeUndefined();
        expect(alerts()).toEqual([text]);
        expect(field(convLabel).getAttribute('aria-invalid')).toBe('true');
      } finally {
        setNumberFormatPreference('auto');
      }
    });

    it(`invalid link, invalid date and "choose a unit" (${lang})`, async () => {
      await changeLanguage(lang);
      const link = ALERT({ en: 'Enter a web address that starts with http:// or https://.', sv: 'Ange en webbadress som börjar med http:// eller https://.' }, lang);
      const date = ALERT({ en: 'Enter the date as YYYY-MM-DD.', sv: 'Ange datumet som ÅÅÅÅ-MM-DD.' }, lang);
      const unit = ALERT({ en: "Choose the unit the factor is declared per. The row's unit cannot be used.", sv: 'Välj vilken enhet faktorn gäller per. Radens enhet går inte att använda.' }, lang);
      await renderCard('r2');
      const before = JSON.parse(JSON.stringify(carbonOf('r2')));
      const linkLabel = lang === 'en' ? 'Link' : 'Länk';
      await commit(linkLabel, 'javascript:alert(1)');
      expect(alerts()).toEqual([link]);
      expect(field(linkLabel).getAttribute('aria-invalid')).toBe('true');
      expect(document.getElementById(field(linkLabel).getAttribute('aria-describedby')!)!.textContent).toBe(link);

      const dateLabel = lang === 'en' ? 'Date of the data' : 'Datum för uppgiften';
      // jsdom (like a browser) empties an invalid value in a date input; where the input falls back
      // to text (no date picker), the raw text reaches the card. Simulate that fallback.
      field(dateLabel).type = 'text';
      await commit(dateLabel, '2025-02-30', 'blur');
      expect(alerts()).toEqual([date]);
      expect(document.getElementById(field(dateLabel).getAttribute('aria-describedby')!)!.textContent).toBe(date);
      expect(JSON.parse(JSON.stringify(carbonOf('r2')))).toEqual(before);
      expect(s().undoStack).toHaveLength(0);

      await act(async () => root.unmount()); root = createRoot(node);
      await renderCard('r3');
      const factorLabel = lang === 'en' ? 'CO₂e factor A1–A3' : 'Klimatfaktor A1–A3';
      await commit(factorLabel, '2');
      expect(alerts()).toEqual([unit]);
      expect(carbonOf('r3')).toBeUndefined();
      const select = field<HTMLSelectElement>('kg CO₂e per');
      expect(select.getAttribute('aria-invalid')).toBe('true');
      expect(document.getElementById(select.getAttribute('aria-describedby')!)!.textContent).toBe(unit);
    });

    it(`undo label for carbon edits (${lang})`, async () => {
      await changeLanguage(lang);
      await renderCard('r1');
      await commit(lang === 'en' ? 'CO₂e factor A1–A3' : 'Klimatfaktor A1–A3', '1');
      expect(s().undoStack[s().undoStack.length - 1].description).toBe(lang === 'en' ? 'Change carbon data' : 'Ändra klimatdata');
    });
  }
});


// ── Design review ───────────────────────────────────────────────────────────

describe('design review: classes the card relies on', () => {
  it('field labels use the panel label style, never the uppercase mono label (M4)', async () => {
    await renderCard('r5');
    await act(async () => { node.querySelector<HTMLElement>('details.carbon-card-more summary')!.click(); });
    const labels = [...node.querySelectorAll('.carbon-card label[for]')];
    expect(labels.length).toBeGreaterThanOrEqual(10);
    for (const l of labels) {
      expect(l.classList.contains('oa-mono-label')).toBe(false);
    }
    expect(labels.filter((l) => l.classList.contains('prop-label')).map((l) => norm(l.textContent))).toEqual(expect.arrayContaining([
      'CO₂e factor A1–A3', "Conversion from the row's unit", 'Data type', 'Source', 'Version', 'Date of the data', 'Indicator', 'ID in the source', 'Link', 'Note',
    ]));
    expect(node.querySelector('.carbon-card .oa-mono-label')).toBeNull();
  });

  it('single-line inputs and selects use the compact field; the note textarea does not (P3)', async () => {
    await renderCard('r2');
    const fields = [...node.querySelectorAll<HTMLElement>('.carbon-card input.oa-field, .carbon-card select.oa-field')];
    expect(fields.length).toBeGreaterThan(5);
    for (const f of fields) expect(f.classList.contains('oa-field--compact')).toBe(true);
    expect(node.querySelector('textarea')!.classList.contains('oa-field--compact')).toBe(false);
  });
});
