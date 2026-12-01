// WP2 embodied carbon calculation: summing from resource rows upward over the
// same rows as the cost total, with coverage. Made-up data only.
import { describe, it, expect } from 'vitest';
import { recalculateItems } from '@/services/calculation/calculator';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { createDefaultItems } from '@/data/defaultBudget';
import { parseLibraryJson } from '@/services/pricing/libraryJson';
import {
  calculateCarbon, calculateCarbonForBranch,
  type CarbonContainerResult, type CarbonCoverage, type CarbonItemResult, type CarbonLeafResult, type CarbonResult,
} from '@/services/carbon/carbonCalculation';
import { resourceQuantity } from '@/services/carbon/carbonQuantity';
import { isCarbonEnabled, resolveReferenceArea } from '@/services/carbon/carbonSettings';
import type { CarbonAssignment, CarbonStage } from '@/types/carbonModel';
import type { Branch, CostItem, CostSchedule, CostUnit, ProjectProperty } from '@/types/costModel';

// ── Helpers ─────────────────────────────────────────────────────────────────

let seq = 0;
function makeItem(overrides: Partial<CostItem> = {}): CostItem {
  seq += 1;
  return {
    id: `row-${seq}`,
    parentId: null,
    sortOrder: 0,
    code: '',
    description: '',
    unit: 'st',
    quantity: null,
    materialPrice: null,
    laborPrice: null,
    unitPrice: 0,
    total: 0,
    isCollapsed: false,
    depth: 0,
    notes: '',
    ifcGuid: 'test',
    rowType: 'begrotingspost',
    staartPercentage: null,
    nr: '',
    normQuantity: null,
    normFactor: null,
    normDivisor: null,
    normUnitPrice: null,
    resourceType: null,
    resourceLibraryId: null,
    verrekenbaar: null,
    tariefGroep: null,
    ...overrides,
  };
}

const chapter = (id: string, parentId: string | null = null, o: Partial<CostItem> = {}) =>
  makeItem({ id, parentId, rowType: 'chapter', ...o });
const post = (id: string, parentId: string | null, o: Partial<CostItem> = {}) =>
  makeItem({ id, parentId, rowType: 'begrotingspost', quantity: 1, ...o });
const watch = (id: string, parentId: string | null, o: Partial<CostItem> = {}) =>
  makeItem({ id, parentId, rowType: 'bewakingspost', quantity: 1, ...o });
const text = (id: string, parentId: string | null) => makeItem({ id, parentId, rowType: 'tekstregel' });

/** A material resource row with a direct price of 10 per unit (norm 0). */
function regel(id: string, parentId: string | null, unit: CostUnit, quantity: number, carbon?: unknown, o: Partial<CostItem> = {}): CostItem {
  return makeItem({
    id, parentId, rowType: 'regel', unit, quantity, normUnitPrice: 10, resourceType: 'materiaal',
    ...(carbon !== undefined ? { carbon: carbon as CarbonAssignment } : {}),
    ...o,
  });
}

function factor(value: number, declaredUnit: CostUnit, extra: Partial<CarbonAssignment> = {}): CarbonAssignment {
  return { factors: { 'A1-A3': value }, declaredUnit, dataType: 'generic', source: 'Test dataset', sourceVersion: '1', sourceDate: null, ...extra };
}

function makeSchedule(o: Partial<CostSchedule> = {}): CostSchedule {
  return {
    id: 'schedule', name: 'Test', description: '', status: 'DRAFT', predefinedType: 'ESTIMATE', currency: 'EUR',
    projectName: '', projectNumber: '', client: '', author: '', ifcGuid: 'test',
    uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0,
    ...o,
  };
}

/** Rows as the store holds them: recalculated. */
function store(items: CostItem[], schedule: CostSchedule = makeSchedule()): CostItem[] {
  return recalculateItems(items, undefined, schedule.priceRounding);
}

function calc(items: CostItem[], schedule: CostSchedule = makeSchedule(), stages?: CarbonStage[]): CarbonResult {
  return calculateCarbon(store(items, schedule), schedule, stages ? { stages } : undefined);
}

/** Direct cost total as the app shows it: sum of the root rows, staart excluded. */
const rootCost = (items: CostItem[]) =>
  items.filter(i => i.parentId === null && !i.rowType.startsWith('staart_')).reduce((s, i) => s + i.total, 0);

function get(result: CarbonResult, id: string): CarbonItemResult {
  const r = result.items.get(id);
  if (!r) throw Error(`no result for ${id}`);
  return r;
}
function leaf(result: CarbonResult, id: string): CarbonLeafResult {
  const r = get(result, id);
  if (r.kind !== 'leaf') throw Error(`${id} is not a leaf`);
  return r;
}
function container(result: CarbonResult, id: string): CarbonContainerResult {
  const r = get(result, id);
  if (r.kind !== 'container') throw Error(`${id} is not a container`);
  return r;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

/** A missing/error row must never show up as a number, anywhere. */
function expectNoNumber(r: CarbonItemResult) {
  expect(r.kgCO2e).toBeNull();
  expect(r.perStage).toBeNull();
}

const cov = (applicable: number, covered: number, missing: number, errors: number): CarbonCoverage => ({ applicable, covered, missing, errors });

const branches: Branch[] = [
  { id: 'main', name: 'Main', parentId: null },
  { id: 'A', name: 'A', parentId: 'main' },
  { id: 'B', name: 'B', parentId: 'main' },
  { id: 'A1', name: 'A1', parentId: 'A' },
];

/** Small seeded pseudo-random generator (mulberry32), deterministic. */
function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('carbon calculation', () => {
  it('1. 10 m³ at 100 kg CO2e/m³ is exactly 1000 kg, covered and complete', () => {
    const items = [chapter('c'), post('p', 'c'), regel('r', 'p', 'm³', 10, factor(100, 'm³'))];
    const res = calc(items);
    const r = leaf(res, 'r');
    expect(r.status).toBe('covered');
    expect(r.kgCO2e).toBe(1000);
    expect(r.perStage).toEqual({ 'A1-A3': 1000 });
    expect(container(res, 'p').status).toBe('complete');
    expect(container(res, 'c').status).toBe('complete');
    expect(res.total).toEqual({ status: 'complete', kgCO2e: 1000, perStage: { 'A1-A3': 1000 }, partialKgCO2e: null, partialPerStage: null, coverage: cov(1, 1, 0, 0) });
  });

  it('2. a resource row without a factor is missing (null), and nothing above it is complete', () => {
    const items = [chapter('c'), post('p', 'c'), regel('a', 'p', 'm³', 10, factor(100, 'm³')), regel('b', 'p', 'kg', 5)];
    const res = calc(items);
    const b = leaf(res, 'b');
    expect(b.status).toBe('missing');
    if (b.status === 'missing') expect(b.reason).toBe('no-factor');
    expectNoNumber(b);
    for (const agg of [container(res, 'p'), container(res, 'c'), res.total]) {
      expect(agg.status).toBe('partial');
      expect(agg.kgCO2e).toBeNull();
      expect(agg.perStage).toBeNull();
      expect(agg.partialKgCO2e).toBe(1000);
      expect(agg.partialPerStage).toEqual({ 'A1-A3': 1000 });
      expect(agg.coverage).toEqual(cov(2, 1, 1, 0));
    }
    const only = calc([chapter('c'), post('p', 'c'), regel('b', 'p', 'kg', 5)]);
    expectNoNumber(leaf(only, 'b'));
    for (const agg of [container(only, 'p'), container(only, 'c'), only.total]) {
      expect(agg).toMatchObject({ status: 'missing', kgCO2e: null, perStage: null, partialKgCO2e: null, partialPerStage: null });
    }
    expect(only.missingIds).toEqual(['b']);
  });

  it('3. leaves every total and unit price untouched and accepts deep-frozen inputs, with and without a variant filter', () => {
    const rows = () => [
      chapter('c'), post('p', 'c'), watch('w', 'p'),
      regel('a', 'w', 'm³', 10, factor(100, 'm³', { conversion: { fromUnit: 'm³', factor: 2 } })),
      regel('b', 'p', 'kg', 5),
      regel('x', 'p', 'kg', 5, 'garbage'),
      regel('inB', 'p', 'kg', 5, factor(1, 'kg'), { branchId: 'B' }),
      post('pB', 'c', { branchId: 'B' }), regel('underB', 'pB', 'kg', 2, factor(1, 'kg')),
      ...createDefaultItems(),
    ];
    for (const activeBranchId of [undefined, 'A']) {
      const schedule = makeSchedule({ carbon: { enabled: true }, projectProperties: [{ id: 'bvo', name: 'BVO', value: 100, unit: 'm²' }], branches, branchesEnabled: true, activeBranchId });
      const items = store(rows(), schedule);
      const before = structuredClone(items.map(i => ({ id: i.id, total: i.total, unitPrice: i.unitPrice })));
      const snapshot = structuredClone(items);
      const scheduleSnapshot = structuredClone(schedule);
      deepFreeze(items);
      deepFreeze(schedule);
      let res: CarbonResult | undefined;
      expect(() => { res = calculateCarbon(items, schedule); }).not.toThrow();
      expect(() => calculateCarbonForBranch(items, schedule, 'B')).not.toThrow();
      expect(res!.variantFilterApplied).toBe(activeBranchId !== undefined);
      if (activeBranchId) expect(get(res!, 'underB').status).toBe('excluded'); // the filtered path really ran
      expect(items.map(i => ({ id: i.id, total: i.total, unitPrice: i.unitPrice }))).toEqual(before);
      expect(items).toEqual(snapshot);
      expect(schedule).toEqual(scheduleSnapshot);
    }
  });

  it('4. sums only leaf results: absurd container totals, unit prices and quantities change nothing', () => {
    const items = store([
      chapter('c1'), chapter('c2', 'c1'),
      post('p1', 'c2', { quantity: 3 }), watch('w1', 'p1', { quantity: 4 }),
      regel('r1', 'w1', 'm³', 2, factor(100, 'm³')),
      regel('r2', 'w1', 'kg', 50, factor(2, 'kg')),
      regel('r3', 'p1', 'm', 7, factor(3, 'm')),
      post('p2', 'c1', { quantity: 5 }), regel('r4', 'p2', 'st', 4, factor(25, 'st')),
    ]);
    const res = calculateCarbon(items, makeSchedule());
    expect(container(res, 'w1').kgCO2e).toBe(300);
    expect(container(res, 'p1').kgCO2e).toBe(321);
    expect(container(res, 'c2').kgCO2e).toBe(321);
    expect(container(res, 'p2').kgCO2e).toBe(100);
    expect(res.total.kgCO2e).toBe(421);
    const tampered = items.map(i => i.rowType === 'regel' ? i : { ...i, total: 1e9, unitPrice: 7, quantity: 7 });
    expect(calculateCarbon(tampered, makeSchedule())).toEqual(res);
  });

  const variantRows = () => [
    chapter('c'), post('p', 'c'),
    regel('m1', 'p', 'kg', 1, factor(1, 'kg')),
    regel('m2', 'p', 'kg', 2, factor(1, 'kg'), { branchId: 'main' }),
    regel('a1', 'p', 'kg', 10, factor(1, 'kg'), { branchId: 'A' }),
    regel('aa1', 'p', 'kg', 100, factor(1, 'kg'), { branchId: 'A1' }),
    regel('b1', 'p', 'kg', 1000, factor(1, 'kg'), { branchId: 'B' }),
    post('pA', 'c', { branchId: 'A' }), regel('a2', 'pA', 'kg', 20, factor(1, 'kg'), { branchId: 'A' }),
  ];

  it('5. follows the active variant exactly like the cost side', () => {
    const items = store(variantRows());
    const base = makeSchedule({ branches, branchesEnabled: true });
    const at = (activeBranchId?: string) => calculateCarbon(items, { ...base, activeBranchId });
    const expected: Record<string, number> = { main: 3, A: 33, A1: 133, B: 1003 };
    for (const [branch, kg] of Object.entries(expected)) {
      const r = at(branch);
      expect(r.total.kgCO2e).toBe(kg);
      expect(r.total.status).toBe('complete');
      expect(r.variantFilterApplied).toBe(true);
      expect(r.activeBranchId).toBe(branch);
      expect(calculateCarbonForBranch(items, base, branch)).toEqual(r);
    }
    const sequence = ['A', 'B', 'A1', 'main', 'A', 'B', 'A1'].map(b => at(b).total.kgCO2e);
    expect(sequence).toEqual([33, 1003, 133, 3, 33, 1003, 133]);
    const all = at(undefined);
    expect(all.total.kgCO2e).toBe(1133);
    expect(all.variantFilterApplied).toBe(false);
    expect(all.activeBranchId).toBeNull();
  });

  it('5b. variantFilterApplied is false when variants are off, even with an active id', () => {
    const items = store(variantRows());
    const off = calculateCarbon(items, makeSchedule({ branches, branchesEnabled: false, activeBranchId: 'B' }));
    expect(off.variantFilterApplied).toBe(false);
    expect(off.activeBranchId).toBeNull();
    expect(off.total.kgCO2e).toBe(1133);
    const on = calculateCarbon(items, makeSchedule({ branches, branchesEnabled: true, activeBranchId: 'B' }));
    expect(on.variantFilterApplied).toBe(true);
    expect(on.total.kgCO2e).toBe(1003);
    expect(calculateCarbonForBranch(items, makeSchedule({ branches, branchesEnabled: false }), 'B').variantFilterApplied).toBe(false);
  });

  it('6. with factor = price per unit, carbon equals the direct cost total of each variant', () => {
    const rows = [
      chapter('c'), post('p', 'c', { quantity: 2 }), watch('w', 'p', { quantity: 3 }),
      makeItem({ id: 'n1', parentId: 'w', rowType: 'regel', resourceType: 'materiaal', unit: 'm²', quantity: 3, normQuantity: 2, normFactor: 4, normUnitPrice: 13.7 }),
      makeItem({ id: 'n2', parentId: 'p', rowType: 'regel', resourceType: 'materiaal', unit: 'kg', quantity: 7.3, normQuantity: 1.1, normFactor: null, normUnitPrice: 0.37, branchId: 'A' }),
      makeItem({ id: 'd1', parentId: 'p', rowType: 'regel', resourceType: 'materiaal', unit: 'm³', quantity: 4.25, normQuantity: 0, normUnitPrice: 101.3 }),
      makeItem({ id: 'd2', parentId: 'w', rowType: 'regel', resourceType: 'materiaal', unit: 'st', quantity: 11, normQuantity: null, normUnitPrice: 2.9, branchId: 'B' }),
      makeItem({ id: 'd3', parentId: 'c', rowType: 'regel', resourceType: 'materiaal', unit: 'm', quantity: 0.7, normUnitPrice: 19.99, branchId: 'A1' }),
      post('pA', 'c', { branchId: 'A' }),
      makeItem({ id: 'n3', parentId: 'pA', rowType: 'regel', resourceType: 'materiaal', unit: 'ton', quantity: 1.3, normQuantity: 2.5, normFactor: 3, normUnitPrice: 77.7, branchId: 'A' }),
      makeItem({ id: 'top', parentId: null, rowType: 'regel', resourceType: 'materiaal', unit: 'kg', quantity: 5, normUnitPrice: 1.23 }),
    ].map(i => i.rowType === 'regel' ? { ...i, carbon: factor(i.normUnitPrice ?? 0, i.unit) } : i);
    const items = store([...rows, ...createDefaultItems()]);
    const branchFields = { branches, branchesEnabled: true };
    for (const activeBranchId of [undefined, 'main', 'A', 'A1', 'B']) {
      const cost = rootCost(variantCalculatedItems(items, { ...branchFields, activeBranchId, priceRounding: null }));
      const res = calculateCarbon(items, makeSchedule({ ...branchFields, activeBranchId }));
      expect(res.total.status).toBe('complete');
      expect(cost).toBeGreaterThan(0);
      expect(Math.abs((res.total.kgCO2e ?? NaN) - cost)).toBeLessThan(1e-9);
    }
  });

  it('6b. randomised: factor = price gives carbon = cost for 200 seeded trees in every variant', () => {
    const rand = seededRandom(20261127);
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(rand() * a.length)];
    const num = () => Math.round(rand() * 10000) / 100; // 0.00 .. 100.00
    const units: CostUnit[] = ['st', 'm', 'm²', 'm³', 'kg', 'ton'];
    const branchOf = () => (rand() < 0.5 ? undefined : pick(['main', 'A', 'B', 'A1']));
    let checked = 0;
    for (let tree = 0; tree < 200; tree++) {
      const rows: CostItem[] = [];
      let n = 0;
      const nextId = () => `t${tree}-${n++}`;
      const addRegel = (parentId: string | null) => {
        const normBased = rand() < 0.5;
        const unit = pick(units);
        const nup = num();
        rows.push(makeItem({
          id: nextId(), parentId, rowType: 'regel', resourceType: 'materiaal', unit, quantity: num(),
          normQuantity: normBased ? num() : pick([0, null]), normFactor: normBased ? pick([null, 0, 1, 2.5, 4]) : null,
          normUnitPrice: nup, branchId: branchOf(), carbon: factor(nup, unit),
        }));
      };
      const addContainer = (parentId: string | null, depth: number) => {
        const rowType = pick(depth === 0 ? ['chapter', 'begrotingspost'] as const : ['chapter', 'begrotingspost', 'bewakingspost'] as const);
        const id = nextId();
        rows.push(makeItem({ id, parentId, rowType, quantity: rowType === 'chapter' ? null : num(), branchId: branchOf() }));
        const kids = 1 + Math.floor(rand() * 4);
        for (let k = 0; k < kids; k++) {
          if (depth < 3 && rand() < 0.35) addContainer(id, depth + 1); else addRegel(id);
        }
      };
      const rootCount = 1 + Math.floor(rand() * 3);
      for (let r = 0; r < rootCount; r++) { if (rand() < 0.2) addRegel(null); else addContainer(null, 0); }

      const items = store(rows);
      for (const activeBranchId of [undefined, 'main', 'A', 'A1', 'B']) {
        const cost = rootCost(variantCalculatedItems(items, { branches, branchesEnabled: true, activeBranchId, priceRounding: null }));
        const res = calculateCarbon(items, makeSchedule({ branches, branchesEnabled: true, activeBranchId }));
        expect(['complete', 'not-applicable']).toContain(res.total.status);
        const kg = res.total.kgCO2e ?? 0;
        expect(Math.abs(kg - cost)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(cost)));
        checked++;
      }
    }
    expect(checked).toBe(1000);
  });

  it('7. excludes a row whose parent is filtered out, like the cost grand total', () => {
    const items = store([
      chapter('c'), post('pB', 'c', { branchId: 'B' }),
      regel('orphan', 'pB', 'kg', 10, factor(1, 'kg'), { branchId: 'main' }),
      post('p', 'c'), regel('kept', 'p', 'kg', 3, factor(1, 'kg')),
    ]);
    const res = calculateCarbon(items, makeSchedule({ branches, branchesEnabled: true, activeBranchId: 'A' }));
    expect(res.total.kgCO2e).toBe(3);
    expect(get(res, 'orphan').status).toBe('excluded');
    expectNoNumber(get(res, 'orphan'));
    expect(res.leafRowIds).toEqual(['kept']);
    expect(rootCost(variantCalculatedItems(items, { branches, branchesEnabled: true, activeBranchId: 'A', priceRounding: null }))).toBe(30);
  });

  it('8. staart rows carry no carbon and price rounding changes nothing', () => {
    const defaults = createDefaultItems();
    expect(defaults.length).toBeGreaterThan(0);
    expect(defaults.every(i => i.rowType.startsWith('staart_') && i.carbon === undefined)).toBe(true);
    const rows = () => [chapter('c'), post('p', 'c'), regel('a', 'p', 'm³', 10, factor(100, 'm³')), regel('b', 'p', 'kg', 3.333, factor(1.5, 'kg')), ...createDefaultItems()];
    const plain = calc(rows());
    expect(plain.total.kgCO2e).toBe(1000 + 3.333 * 1.5);
    const staart = [...plain.items.values()].filter(r => r.rowType.startsWith('staart_'));
    expect(staart.length).toBeGreaterThan(0);
    for (const r of staart) {
      expect(r.status).toBe('not-applicable');
      expectNoNumber(r);
      expect(r.coverage).toEqual(cov(0, 0, 0, 0));
    }
    expect(plain.rows.map(r => r.id)).toEqual(['c', 'p', 'a', 'b']);
    const rule = { line: 0, unitPrice: 0, total: 0 };
    const postTotal = (rounding: typeof rule | null) => recalculateItems(rows(), undefined, rounding).find(i => i.id === 'p')!.total;
    expect(postTotal(rule)).not.toBe(postTotal(null)); // the rule really changes the money
    expect(calc(rows(), makeSchedule({ priceRounding: rule })).total).toEqual(plain.total);
  });

  it('9. converts units only by the same unit, the exact built-in pairs or an explicit conversion', () => {
    const res = calc([
      post('p', null),
      regel('same', 'p', 'kg', 10, factor(2, 'kg')),
      regel('kgToTon', 'p', 'kg', 5000, factor(100, 'ton')),
      regel('tonToKg', 'p', 'ton', 2, factor(0.5, 'kg')),
      regel('mToKm', 'p', 'm', 2500, factor(40, 'km')),
      regel('kmToM', 'p', 'km', 3, factor(0.01, 'm')),
      regel('explicit', 'p', 'm³', 10, factor(0.12, 'kg', { conversion: { fromUnit: 'm³', factor: 2400 } })),
      regel('mismatch', 'p', 'm³', 10, factor(0.12, 'kg')),
      regel('stale', 'p', 'm³', 10, factor(0.12, 'kg', { conversion: { fromUnit: 'm²', factor: 50 } })),
      regel('staleSame', 'p', 'kg', 10, factor(3, 'kg', { conversion: { fromUnit: 'm²', factor: 50 } })),
      regel('builtInWins', 'p', 'kg', 2000, factor(10, 'ton', { conversion: { fromUnit: 'kg', factor: 5 } })),
      regel('hours', 'p', 'uur', 8, factor(1, 'dgn')),
    ]);
    const kg = (id: string) => leaf(res, id).kgCO2e;
    expect(kg('same')).toBe(20);
    expect(leaf(res, 'same').trace.conversion?.route).toBe('none');
    expect(kg('kgToTon')).toBe(500);
    expect(leaf(res, 'kgToTon').trace).toMatchObject({ declaredQuantity: 5, conversion: { route: 'built-in', fromUnit: 'kg', toUnit: 'ton', factor: 0.001 } });
    expect(kg('tonToKg')).toBe(1000);
    expect(kg('mToKm')).toBe(100);
    expect(kg('kmToM')).toBeCloseTo(30, 9);
    expect(kg('explicit')).toBeCloseTo(2880, 9);
    expect(leaf(res, 'explicit').trace).toMatchObject({ quantity: 10, rowUnit: 'm³', declaredUnit: 'kg', declaredQuantity: 24000, conversion: { route: 'explicit', factor: 2400 }, factors: { 'A1-A3': 0.12 } });
    expect(kg('staleSame')).toBe(30);
    expect(leaf(res, 'staleSame').trace.conversion?.route).toBe('none');
    expect(kg('builtInWins')).toBe(20);
    expect(leaf(res, 'builtInWins').trace.conversion).toMatchObject({ route: 'built-in', factor: 0.001 });
    for (const [id, code] of [['mismatch', 'unit-mismatch'], ['stale', 'stale-conversion'], ['hours', 'unit-mismatch']] as const) {
      const r = leaf(res, id);
      expect(r).toMatchObject({ status: 'error', error: code });
      expectNoNumber(r);
      expect(r.trace.declaredQuantity).toBeNull();
    }
    expect(res.errorIds).toEqual(['mismatch', 'stale', 'hours']);
    expect(res.total.status).toBe('partial');
  });

  it('9b. an unrecognised row unit is an error even with a conversion; spellings m3/m³ are the same unit', () => {
    const conv = { conversion: { fromUnit: 'm³' as CostUnit, factor: 2400 } };
    const res = calc([
      post('p', null),
      regel('zak', 'p', 'zak' as CostUnit, 10, factor(1, 'kg', conv)),
      regel('pct', 'p', '%', 10, factor(1, 'kg', conv)),
      regel('num', 'p', 5 as unknown as CostUnit, 10, factor(1, 'kg', conv)),
      regel('zakNoConv', 'p', 'zak' as CostUnit, 10, factor(1, 'kg')),
      regel('zakSame', 'p', 'zak' as CostUnit, 10, { ...factor(1, 'kg'), declaredUnit: 'zak' }),
      regel('m3row', 'p', 'm3' as CostUnit, 10, factor(7, 'm³')),
      regel('m3decl', 'p', 'm³', 10, { ...factor(7, 'kg'), declaredUnit: 'm3' }),
      regel('m3from', 'p', 'm³', 10, factor(0.5, 'kg', { conversion: { fromUnit: 'm3' as CostUnit, factor: 2400 } })),
    ]);
    for (const id of ['zak', 'pct', 'num']) expect(leaf(res, id)).toMatchObject({ status: 'error', error: 'stale-conversion', kgCO2e: null });
    expect(leaf(res, 'zakNoConv')).toMatchObject({ status: 'error', error: 'unit-mismatch', kgCO2e: null });
    expect(leaf(res, 'zakSame')).toMatchObject({ status: 'error', error: 'invalid-assignment', kgCO2e: null });
    expect(leaf(res, 'm3row')).toMatchObject({ status: 'covered', kgCO2e: 70, trace: { conversion: { route: 'none' } } });
    expect(leaf(res, 'm3decl')).toMatchObject({ status: 'covered', kgCO2e: 70, trace: { declaredUnit: 'm³', conversion: { route: 'none' } } });
    expect(leaf(res, 'm3from')).toMatchObject({ status: 'covered', kgCO2e: 12000, trace: { conversion: { route: 'explicit', fromUnit: 'm³', factor: 2400 } } });
  });

  const valid = factor(100, 'kg');
  it.each<[string, unknown]>([
    ['carbon as a string', 'carbon'],
    ['carbon as an array', [valid]],
    ['factors missing', { ...valid, factors: undefined }],
    ['factors as a string', { ...valid, factors: '100' }],
    ['factor as a string', { ...valid, factors: { 'A1-A3': '250' } }],
    ['factor NaN', { ...valid, factors: { 'A1-A3': NaN } }],
    ['factor Infinity', { ...valid, factors: { 'A1-A3': Infinity } }],
    ['factor null', { ...valid, factors: { 'A1-A3': null } }],
    ['declaredUnit unknown', { ...valid, declaredUnit: 'bag' }],
    ['declaredUnit missing', { ...valid, declaredUnit: undefined }],
    ['conversion.factor 0', { ...valid, conversion: { fromUnit: 'm³', factor: 0 } }],
    ['conversion.factor negative', { ...valid, conversion: { fromUnit: 'm³', factor: -2400 } }],
    ['conversion.factor a string', { ...valid, conversion: { fromUnit: 'm³', factor: '2400' } }],
    ['conversion.fromUnit unknown', { ...valid, conversion: { fromUnit: 'bag', factor: 2400 } }],
    ['conversion as a number', { ...valid, conversion: 2400 }],
    ['a throwing getter', Object.defineProperty({ ...valid }, 'factors', { get() { throw Error('boom'); }, enumerable: true })],
    ['factors inheriting the stage', { ...valid, factors: Object.create({ 'A1-A3': 5 }) }],
    ['carbon inheriting all its fields', Object.create(valid)],
    ['a class instance', new (class Fake { factors = { 'A1-A3': 1 }; declaredUnit = 'kg'; source = 'x'; })()],
    ['conversion as a class instance', { ...valid, conversion: new (class Conv { fromUnit = 'm³'; factor = 2400; })() }],
    ['a Date', new Date(0)],
  ])('10. %s is invalid-assignment with null, without throwing', (_label, carbon) => {
    let res: CarbonResult | undefined;
    expect(() => { res = calc([post('p', null), regel('r', 'p', 'kg', 10, carbon)]); }).not.toThrow();
    const r = leaf(res!, 'r');
    expect(r).toMatchObject({ status: 'error', error: 'invalid-assignment' });
    expectNoNumber(r);
    expect(res!.total).toMatchObject({ status: 'missing', kgCO2e: null, coverage: cov(1, 0, 0, 1) });
  });

  it('10b. empty source is covered with the provenance flag; null prototypes, carbon null, inherited stages, unknown indicators', () => {
    const res = calc([
      post('p', null),
      regel('emptySource', 'p', 'kg', 10, factor(2, 'kg', { source: '' })),
      regel('withSource', 'p', 'kg', 1, factor(2, 'kg')),
      regel('nullProto', 'p', 'kg', 3, Object.assign(Object.create(null), { ...factor(2, 'kg'), factors: Object.assign(Object.create(null), { 'A1-A3': 2 }) })),
      regel('carbonNull', 'p', 'kg', 3, null),
      regel('labourNull', 'p', 'uur', 3, null, { resourceType: 'arbeid' }),
    ]);
    expect(leaf(res, 'emptySource')).toMatchObject({ status: 'covered', kgCO2e: 20, trace: { provenanceIncomplete: true } });
    expect(leaf(res, 'withSource').trace.provenanceIncomplete).toBe(false);
    expect(leaf(res, 'nullProto')).toMatchObject({ status: 'covered', kgCO2e: 6 });
    expect(leaf(res, 'carbonNull')).toMatchObject({ status: 'missing', reason: 'no-factor', kgCO2e: null });
    expect(leaf(res, 'labourNull')).toMatchObject({ status: 'not-applicable', reason: 'labour', kgCO2e: null });

    // A stage value that exists only on Object.prototype is not a factor.
    const proto = Object.prototype as Record<string, unknown>;
    proto['A1-A3'] = 5;
    try {
      const polluted = calc([post('p', null), regel('r', 'p', 'kg', 10, { ...factor(1, 'kg'), factors: {} })]);
      expect(leaf(polluted, 'r')).toMatchObject({ status: 'missing', reason: 'stage-missing', kgCO2e: null });
    } finally {
      delete proto['A1-A3'];
    }

    const unknown = calc([post('p', null), regel('u', 'p', 'kg', 1, factor(1, 'kg', { indicator: 'GWP-xyz' as never }))]);
    expect(leaf(unknown, 'u').trace.indicator).toBe('unrecognised');
    expect(unknown.indicators).toEqual(['unrecognised']);
    expect(unknown.mixedIndicators).toBe(true);
    const twoUnknown = calc([post('p', null),
      regel('u1', 'p', 'kg', 1, factor(1, 'kg', { indicator: 'GWP-x' as never })),
      regel('u2', 'p', 'kg', 1, factor(1, 'kg', { indicator: 'GWP-y' as never }))]);
    expect(twoUnknown.indicators).toEqual(['unrecognised']);
    expect(twoUnknown.mixedIndicators).toBe(true);
  });

  it('11. counts only the rows that should carry a factor', () => {
    const res = calc([
      post('p', null, { quantity: 2 }),
      regel('labour', 'p', 'uur', 8, undefined, { resourceType: 'arbeid' }),
      regel('equipment', 'p', 'uur', 4, undefined, { resourceType: 'materieel' }),
      regel('labourF', 'p', 'uur', 8, factor(1.5, 'uur'), { resourceType: 'arbeid' }),
      regel('equipmentF', 'p', 'uur', 4, factor(10, 'uur'), { resourceType: 'materieel' }),
      regel('markup', 'p', 'st', 2, factor(999, 'st'), { percentageBase: 'running', normUnitPrice: 5 }),
      regel('zero', 'p', 'kg', 0),
      regel('zeroF', 'p', 'kg', 0, factor(5, 'kg')),
      regel('explicitZero', 'p', 'kg', 10, factor(0, 'kg')),
      regel('sub', 'p', 'st', 1, undefined, { resourceType: 'onderaannemer' }),
      post('bareCost', null, { quantity: 2, normUnitPrice: 50 }),
      post('bareFree', null, { quantity: 2 }),
    ]);
    const status = (id: string) => get(res, id).status;
    const reason = (id: string) => { const r = leaf(res, id); return r.status === 'not-applicable' || r.status === 'missing' ? r.reason : null; };
    expect([status('labour'), reason('labour')]).toEqual(['not-applicable', 'labour']);
    expect([status('equipment'), reason('equipment')]).toEqual(['not-applicable', 'equipment']);
    expect(leaf(res, 'labourF').kgCO2e).toBe(12);
    expect(leaf(res, 'equipmentF').kgCO2e).toBe(40);
    expect([status('markup'), reason('markup')]).toEqual(['not-applicable', 'percentage-markup']);
    expect([status('zero'), reason('zero')]).toEqual(['not-applicable', 'no-quantity']);
    expect([status('zeroF'), reason('zeroF')]).toEqual(['not-applicable', 'no-quantity']);
    expect(leaf(res, 'explicitZero')).toMatchObject({ status: 'covered', kgCO2e: 0, coverage: cov(1, 1, 0, 0) });
    expect([status('sub'), reason('sub')]).toEqual(['missing', 'no-factor']);
    expect(container(res, 'p')).toMatchObject({ status: 'partial', kgCO2e: null, partialKgCO2e: 52, coverage: cov(4, 3, 1, 0) });
    expect(container(res, 'bareCost')).toMatchObject({ barePost: true, ownPriceInEffect: true, status: 'missing', kgCO2e: null, coverage: cov(1, 0, 1, 0) });
    expect(container(res, 'bareFree')).toMatchObject({ barePost: false, ownPriceInEffect: false, status: 'not-applicable', kgCO2e: null, coverage: cov(0, 0, 0, 0) });
    expect(res.missingIds).toEqual(['sub', 'bareCost']);

    const zero = calc([post('p', null), regel('r', 'p', 'kg', 10, factor(0, 'kg'))]);
    const none = calc([post('p', null), regel('r', 'p', 'kg', 10)]);
    expect(zero.total).toMatchObject({ status: 'complete', kgCO2e: 0 });
    expect(none.total).toMatchObject({ status: 'missing', kgCO2e: null });
    expect(zero.total).not.toEqual(none.total);
  });

  // ── Own price of a post (mirrors the calculator's rollup) ───────────────

  interface OwnPriceCase {
    name: string;
    postOverrides?: Partial<CostItem>;
    children: () => CostItem[];
    status: string;
    ownPriceInEffect: boolean;
    barePost: boolean;
    coverage: CarbonCoverage;
    missingIds: string[];
    postCost: number;
    kgCO2e?: number;
  }
  const ownPriceCases: OwnPriceCase[] = [
    { name: 'no children', children: () => [], status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'], postCost: 100 },
    { name: 'only a text row', children: () => [text('t', 'P')], status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'], postCost: 100 },
    { name: 'a zero-quantity resource row', children: () => [regel('z', 'P', 'kg', 0)], status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'], postCost: 100 },
    { name: 'an empty bewakingspost', children: () => [watch('W', 'P')], status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'], postCost: 100 },
    { name: 'an empty chapter', children: () => [chapter('C', 'P')], status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'], postCost: 100 },
    { name: 'a labour row with price 0 and no factor', children: () => [regel('l', 'P', 'uur', 8, undefined, { resourceType: 'arbeid', normUnitPrice: 0, laborPrice: 0 })], status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'], postCost: 100 },
    { name: 'a negative own price', postOverrides: { normUnitPrice: -50 }, children: () => [], status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'], postCost: -100 },
    { name: 'a lump sum over unpriced material rows with factors (deliberately not flagged)', children: () => [regel('u', 'P', 'kg', 10, factor(1, 'kg'), { normUnitPrice: 0 })], status: 'complete', ownPriceInEffect: true, barePost: false, coverage: cov(1, 1, 0, 0), missingIds: [], postCost: 100, kgCO2e: 10 },
    { name: 'a stale own price over priced labour rows', children: () => [regel('l', 'P', 'uur', 8, undefined, { resourceType: 'arbeid', normUnitPrice: 0, laborPrice: 40 })], status: 'not-applicable', ownPriceInEffect: false, barePost: false, coverage: cov(0, 0, 0, 0), missingIds: [], postCost: 320 },
    { name: 'a priced material row without a factor', children: () => [regel('m', 'P', 'kg', 3)], status: 'missing', ownPriceInEffect: false, barePost: false, coverage: cov(1, 0, 1, 0), missingIds: ['m'], postCost: 30 },
    { name: 'a zero own price and no children', postOverrides: { normUnitPrice: 0 }, children: () => [], status: 'not-applicable', ownPriceInEffect: false, barePost: false, coverage: cov(0, 0, 0, 0), missingIds: [], postCost: 0 },
    { name: 'a nested bare post that carries the cost', children: () => [post('Q', 'P', { quantity: 1, normUnitPrice: 20 })], status: 'missing', ownPriceInEffect: false, barePost: false, coverage: cov(1, 0, 1, 0), missingIds: ['Q'], postCost: 20 },
    { name: 'a bewakingspost own price (material) and a text row', postOverrides: { rowType: 'bewakingspost', quantity: 1, normUnitPrice: null, materialPrice: 30 }, children: () => [text('t', 'P')], status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'], postCost: 30 },
  ];

  it.each(ownPriceCases)('A. post with own price and $name', (c) => {
    const rows = [chapter('ch'), post('P', 'ch', { quantity: 2, normUnitPrice: 50, ...c.postOverrides }), ...c.children()];
    const items = store(rows);
    // The cost side: the post's total is its own total exactly when the children cost nothing.
    expect(items.find(i => i.id === 'P')!.total).toBe(c.postCost);
    const res = calculateCarbon(items, makeSchedule());
    const p = container(res, 'P');
    expect(p).toMatchObject({ status: c.status, ownPriceInEffect: c.ownPriceInEffect, barePost: c.barePost, coverage: c.coverage });
    expect(p.kgCO2e).toBe(c.kgCO2e ?? null);
    expect(res.missingIds).toEqual(c.missingIds);
    expect(res.total.coverage).toEqual(c.coverage);
    expect(container(res, 'ch').ownPriceInEffect).toBe(false);
  });

  it('A. a chapter never uses an own price', () => {
    const res = calc([chapter('ch', null, { quantity: 2, normUnitPrice: 50 })]);
    expect(container(res, 'ch')).toMatchObject({ status: 'not-applicable', ownPriceInEffect: false, barePost: false });
    expect(store([chapter('ch', null, { quantity: 2, normUnitPrice: 50 })])[0].total).toBe(0);
  });

  it('12. uses the calculator\'s quantity basis for each model', () => {
    const normBased = makeItem({ id: 'norm', rowType: 'regel', resourceType: 'materiaal', unit: 'kg', quantity: 3, normQuantity: 2, normFactor: 4, normUnitPrice: 1, carbon: factor(1, 'kg') });
    const direct = makeItem({ id: 'direct', rowType: 'regel', resourceType: 'materiaal', unit: 'kg', quantity: 3, normQuantity: 0, normUnitPrice: 8, carbon: factor(1, 'kg') });
    const labour = makeItem({ id: 'lab', rowType: 'regel', resourceType: 'materiaal', unit: 'kg', quantity: 3, normQuantity: 2, normFactor: 4, normUnitPrice: 1, laborPrice: 10, carbon: factor(1, 'kg') });
    const noCap = makeItem({ id: 'nocap', rowType: 'regel', resourceType: 'materiaal', unit: 'kg', quantity: 3, normQuantity: 2, normFactor: 0, normUnitPrice: 1, carbon: factor(1, 'kg') });
    expect(resourceQuantity(normBased)).toBe(1.5);
    expect(resourceQuantity(direct)).toBe(3);
    expect(resourceQuantity(labour)).toBe(3);
    expect(resourceQuantity(noCap)).toBe(6);
    expect(resourceQuantity({ quantity: NaN, normQuantity: null, normFactor: null, laborPrice: null })).toBeNull();
    const res = calc([normBased, direct, labour, noCap]);
    expect(leaf(res, 'norm').trace.quantity).toBe(1.5);
    expect(leaf(res, 'direct').trace.quantity).toBe(3);
    expect(leaf(res, 'lab').trace.quantity).toBe(3);
    expect(res.total.kgCO2e).toBe(13.5);
    const bad = calc([makeItem({ id: 'bad', rowType: 'regel', unit: 'kg', quantity: Infinity, carbon: factor(1, 'kg') })]);
    expect(leaf(bad, 'bad')).toMatchObject({ status: 'error', error: 'invalid-quantity', kgCO2e: null });
  });

  it('12b. wrong-typed numeric fields are invalid-quantity, never coerced', () => {
    const odd = (id: string, o: Record<string, unknown>) => makeItem({ id, parentId: 'p', rowType: 'regel', resourceType: 'materiaal', unit: 'kg', quantity: 10, normUnitPrice: 1, carbon: factor(1, 'kg'), ...(o as Partial<CostItem>) });
    const rows = [
      post('p', null),
      odd('qStr', { quantity: '10' }),
      odd('qStrNorm', { quantity: '10', normQuantity: 2 }),
      odd('qTrue', { quantity: true }),
      odd('qArr', { quantity: [10] }),
      odd('qEmpty', { quantity: '' }),
      odd('capStr', { normQuantity: 2, normFactor: '4' }),
      odd('nupStr', { normUnitPrice: '1' }),
      odd('matObj', { materialPrice: {} }),
      odd('labStr', { laborPrice: '0' }),
      odd('labourStr', { quantity: '8', resourceType: 'arbeid', carbon: undefined }),
    ];
    // Build store-like rows without recalculating (the calculator would coerce them).
    const res = calculateCarbon(rows, makeSchedule());
    for (const id of ['qStr', 'qStrNorm', 'qTrue', 'qArr', 'qEmpty', 'capStr', 'nupStr', 'matObj', 'labStr', 'labourStr']) {
      expect(leaf(res, id)).toMatchObject({ status: 'error', error: 'invalid-quantity', kgCO2e: null, perStage: null });
    }
    expect(resourceQuantity({ quantity: '' as unknown as number })).toBeNull();
    expect(resolveReferenceArea(makeSchedule({ projectProperties: [{ id: 'b', name: 'BVO', value: '100' as unknown as number, unit: 'm²' }] }))).toBeNull();
  });

  it('13. sums a negative factor with positive rows', () => {
    const res = calc([post('p', null), regel('wood', 'p', 'm³', 2, factor(-650, 'm³')), regel('steel', 'p', 'kg', 100, factor(2, 'kg'))]);
    expect(leaf(res, 'wood').kgCO2e).toBe(-1300);
    expect(res.total).toMatchObject({ status: 'complete', kgCO2e: -1100 });
  });

  it('13b. an overflowing product is a non-finite-result error, never a number', () => {
    const res = calc([post('p', null), regel('huge', 'p', 'kg', 1e200, factor(1e200, 'kg')), regel('ok', 'p', 'kg', 1, factor(1, 'kg'))]);
    expect(leaf(res, 'huge')).toMatchObject({ status: 'error', error: 'non-finite-result', kgCO2e: null, perStage: null, trace: { declaredQuantity: 1e200 } });
    expect(res.total).toMatchObject({ status: 'partial', kgCO2e: null, partialKgCO2e: 1, coverage: cov(2, 1, 0, 1) });
  });

  it('14. counts coverage per post, chapter and total, and shows every container status', () => {
    const res = calc([
      chapter('c'),
      post('mixed', 'c'),
      regel('cov', 'mixed', 'kg', 1, factor(5, 'kg')),
      regel('mis', 'mixed', 'kg', 1),
      regel('err', 'mixed', 'kg', 1, factor(5, 'm³')),
      regel('na', 'mixed', 'uur', 1, undefined, { resourceType: 'arbeid' }),
      post('full', 'c'), regel('f1', 'full', 'kg', 2, factor(5, 'kg')), regel('f2', 'full', 'kg', 3, factor(5, 'kg')),
      post('none', 'c'), regel('n1', 'none', 'kg', 2),
      post('labourOnly', 'c'), regel('l1', 'labourOnly', 'uur', 2, undefined, { resourceType: 'arbeid' }),
      chapter('c2'), post('p2', 'c2'), regel('x', 'p2', 'kg', 1, 'broken'),
    ]);
    expect(container(res, 'mixed')).toMatchObject({ status: 'partial', kgCO2e: null, partialKgCO2e: 5, coverage: cov(3, 1, 1, 1) });
    expect(container(res, 'full')).toMatchObject({ status: 'complete', kgCO2e: 25, partialKgCO2e: null, coverage: cov(2, 2, 0, 0) });
    expect(container(res, 'none')).toMatchObject({ status: 'missing', kgCO2e: null, coverage: cov(1, 0, 1, 0) });
    expect(container(res, 'labourOnly')).toMatchObject({ status: 'not-applicable', kgCO2e: null, barePost: false, coverage: cov(0, 0, 0, 0) });
    expect(container(res, 'c')).toMatchObject({ status: 'partial', kgCO2e: null, partialKgCO2e: 30, coverage: cov(6, 3, 2, 1) });
    // 'missing' also covers "every applicable row is in error": coverage.errors tells.
    expect(container(res, 'c2')).toMatchObject({ status: 'missing', kgCO2e: null, coverage: cov(1, 0, 0, 1) });
    expect(res.total).toMatchObject({ status: 'partial', kgCO2e: null, partialKgCO2e: 30, partialPerStage: { 'A1-A3': 30 }, coverage: cov(7, 3, 2, 2) });
    expect(res.missingIds).toEqual(['mis', 'n1']);
    expect(res.errorIds).toEqual(['err', 'x']);
    expect(calc([chapter('empty')]).total.status).toBe('not-applicable');
  });

  it('14b. tree anomalies: cycles, duplicate ids, rows below a nested regel', () => {
    // A parent cycle is never reached from a root.
    const cycle = calc([post('p', null), regel('ok', 'p', 'kg', 1, factor(1, 'kg')),
      regel('X', 'Y', 'kg', 5, factor(1, 'kg')), post('Y', 'X')]);
    expect(cycle.total).toMatchObject({ status: 'complete', kgCO2e: 1 });
    expect(get(cycle, 'X').status).toBe('excluded');
    expect(get(cycle, 'Y').status).toBe('excluded');

    // Duplicate ids: only the first row counts, as recalculateItems keeps only the first.
    const dup = [post('p', null), regel('d', 'p', 'kg', 10, factor(1, 'kg'), { normUnitPrice: 1 }), regel('d', 'p', 'kg', 100, factor(1, 'kg'), { normUnitPrice: 1 })];
    expect(rootCost(recalculateItems(dup))).toBe(10);
    const dupRes = calculateCarbon(dup, makeSchedule());
    expect(dupRes.total).toMatchObject({ status: 'complete', kgCO2e: 10 });
    expect(dupRes.duplicateIds).toEqual(['d']);

    // Below a nested regel nothing is summed (on the cost side neither).
    const nestedRows = [post('p', null), regel('r', 'p', 'st', 2, factor(10, 'st')), regel('c', 'r', 'st', 3, factor(5, 'st'), { normUnitPrice: 5 })];
    expect(rootCost(store(nestedRows))).toBe(20);
    const nested = calc(nestedRows);
    expect(nested.total).toMatchObject({ status: 'complete', kgCO2e: 20 });
    expect(get(nested, 'c')).toMatchObject({ kind: 'excluded', kgCO2e: null });
  });

  it.each<[string, () => CostItem[], number, string]>([
    ['a root regel with a child regel', () => [regel('R', null, 'st', 2, factor(10, 'st')), regel('C', 'R', 'st', 3, factor(5, 'st'), { normUnitPrice: 5 })], 15, 'complete'],
    ['a root text row with a child regel', () => [text('R', null), regel('C', 'R', 'st', 3, factor(5, 'st'), { normUnitPrice: 5 })], 15, 'complete'],
    ['a root regel above a post above a regel', () => [regel('R', null, 'st', 2, factor(10, 'st')), post('P', 'R'), regel('C', 'P', 'st', 3, factor(5, 'st'), { normUnitPrice: 5 })], 15, 'complete'],
  ])('B. %s is rolled up like a container, so carbon equals cost', (_name, rows, expected, status) => {
    const items = store(rows());
    expect(rootCost(items)).toBe(expected);
    const res = calculateCarbon(items, makeSchedule());
    expect(res.total).toMatchObject({ status, kgCO2e: expected });
    expect(get(res, 'R').kind).toBe('container');
    expect(res.leafRowIds).not.toContain('R');
  });

  it('B. a root regel whose children cost nothing uses its own price: one missing row', () => {
    const items = store([regel('R', null, 'st', 2, factor(10, 'st')), regel('C', 'R', 'st', 0, factor(5, 'st'))]);
    expect(rootCost(items)).toBe(20);
    const res = calculateCarbon(items, makeSchedule());
    expect(container(res, 'R')).toMatchObject({ status: 'missing', barePost: true, ownPriceInEffect: true, coverage: cov(1, 0, 1, 0) });
    expect(res.missingIds).toEqual(['R']);
    // Without children a root regel is an ordinary leaf.
    expect(leaf(calc([regel('R', null, 'st', 2, factor(10, 'st'))]), 'R')).toMatchObject({ status: 'covered', kgCO2e: 20 });
  });

  it('15. resolves the reference area and gives kg CO2e per m²', () => {
    const props: ProjectProperty[] = [
      { id: 'vol', name: 'Bruto inhoud', value: 900, unit: 'm³' },
      { id: 'bvo', name: 'BVO', value: 200, unit: 'm²' },
      { id: 'gfa', name: 'Floor area', value: 250, unit: 'm2' },
      { id: 'zero', name: 'Zero', value: 0, unit: 'm²' },
    ];
    const area = (carbon: CostSchedule['carbon'], projectProperties = props) => resolveReferenceArea(makeSchedule({ carbon, projectProperties }));
    expect(area(undefined)).toEqual({ area: 200, propertyId: 'bvo', propertyName: 'BVO' });
    expect(area({ enabled: true })).toEqual({ area: 200, propertyId: 'bvo', propertyName: 'BVO' });
    expect(area({ enabled: true, areaPropertyId: 'gfa' })).toEqual({ area: 250, propertyId: 'gfa', propertyName: 'Floor area' });
    expect(area({ enabled: true, areaPropertyId: null })).toBeNull();
    expect(area({ enabled: true, areaPropertyId: 'unknown' })).toBeNull();
    expect(area({ enabled: true, areaPropertyId: 'zero' })).toBeNull();
    expect(area({ enabled: true, areaPropertyId: 'vol' })).toBeNull();
    expect(area({ enabled: true }, [{ id: 'b', name: 'BVO', value: 0, unit: 'm²' }])).toBeNull();
    expect(area({ enabled: true }, [{ id: 'b', name: 'BVO', value: 100, unit: 'm³' }])).toBeNull();
    expect(area({ enabled: true }, [{ id: 'b', name: 'BVO', value: null, unit: 'm²' }])).toBeNull();

    const schedule = makeSchedule({ carbon: { enabled: true }, projectProperties: props });
    const complete = calc([post('p', null), regel('r', 'p', 'm³', 10, factor(100, 'm³'))], schedule);
    expect(complete.perArea).toEqual({ status: 'complete', kgCO2ePerM2: 5, area: { area: 200, propertyId: 'bvo', propertyName: 'BVO' } });
    const partial = calc([post('p', null), regel('r', 'p', 'm³', 10, factor(100, 'm³')), regel('m', 'p', 'kg', 1)], schedule);
    expect(partial.perArea).toEqual({ status: 'partial', partialKgCO2ePerM2: 5, area: { area: 200, propertyId: 'bvo', propertyName: 'BVO' } });
    const missingOnly = calc([post('p', null), regel('m', 'p', 'kg', 1)], schedule);
    expect(missingOnly.referenceArea).not.toBeNull();
    expect(missingOnly.perArea).toBeNull();
    const noArea = calc([post('p', null), regel('r', 'p', 'm³', 10, factor(100, 'm³'))], makeSchedule({ carbon: { enabled: true, areaPropertyId: null }, projectProperties: props }));
    expect(noArea.perArea).toBeNull();

    expect(isCarbonEnabled(makeSchedule())).toBe(false);
    expect(isCarbonEnabled(makeSchedule({ carbon: { enabled: false } }))).toBe(false);
    expect(isCarbonEnabled(makeSchedule({ carbon: { enabled: true } }))).toBe(true);
  });

  it('16. gives deep-equal results for two calls on the same input', () => {
    const items = store(variantRows());
    const schedule = makeSchedule({ branches, branchesEnabled: true, activeBranchId: 'A1' });
    expect(calculateCarbon(items, schedule)).toEqual(calculateCarbon(items, schedule));
  });

  it('17. calculates a frozen library assignment placed directly on a row', () => {
    const [article] = parseLibraryJson({
      id: 'test-catalogue', version: '1', currency: 'EUR',
      resources: [{ code: 'TC-001', description: 'Test concrete', unit: 'm3', defaultUnitPrice: 100, carbon: { factors: { 'A1-A3': 0.1 }, declaredUnit: 'kg', conversion: { fromUnit: 'm3', factor: 2400 }, dataType: 'generic', source: 'Test dataset', sourceVersion: '1', sourceDate: null } }],
    });
    expect(Object.isFrozen(article.carbon)).toBe(true);
    const frozenByHand = Object.freeze({ ...factor(3, 'kg'), factors: Object.freeze({ 'A1-A3': 3 }) });
    let res: CarbonResult | undefined;
    expect(() => { res = calc([post('p', null), regel('lib', 'p', 'm³', 2, article.carbon), regel('hand', 'p', 'kg', 2, frozenByHand)]); }).not.toThrow();
    expect(leaf(res!, 'lib').kgCO2e).toBeCloseTo(480, 9);
    expect(leaf(res!, 'hand').kgCO2e).toBe(6);
  });

  it('18. flags mixed indicators and reports an absent one as unspecified', () => {
    const single = calc([post('p', null), regel('a', 'p', 'kg', 1, factor(1, 'kg', { indicator: 'GWP-GHG' })), regel('b', 'p', 'kg', 1, factor(1, 'kg', { indicator: 'GWP-GHG' }))]);
    expect(single.indicators).toEqual(['GWP-GHG']);
    expect(single.mixedIndicators).toBe(false);
    const mixed = calc([post('p', null), regel('a', 'p', 'kg', 1, factor(1, 'kg', { indicator: 'GWP-GHG' })), regel('b', 'p', 'kg', 1, factor(1, 'kg', { indicator: 'GWP-total' }))]);
    expect(mixed.indicators).toEqual(['GWP-GHG', 'GWP-total']);
    expect(mixed.mixedIndicators).toBe(true);
    const absent = calc([post('p', null), regel('a', 'p', 'kg', 1, factor(1, 'kg'))]);
    expect(absent.indicators).toEqual(['unspecified']);
    expect(absent.mixedIndicators).toBe(false);
    const withAbsent = calc([post('p', null), regel('a', 'p', 'kg', 1, factor(1, 'kg')), regel('b', 'p', 'kg', 1, factor(1, 'kg', { indicator: 'GWP-fossil' }))]);
    expect(withAbsent.indicators).toEqual(['unspecified', 'GWP-fossil']);
    expect(withAbsent.mixedIndicators).toBe(true);
    const errorRow = calc([post('p', null), regel('a', 'p', 'kg', 1, factor(1, 'kg')), regel('b', 'p', 'kg', 1, factor(1, 'm³', { indicator: 'GWP-total' }))]);
    expect(errorRow.indicators).toEqual(['unspecified']);
  });

  it('19. calculates the requested stages; a row lacking a requested stage is missing', () => {
    const rows = () => [
      post('p', null),
      regel('a4only', 'p', 'kg', 10, { ...factor(0, 'kg'), factors: { A4: 2 } }),
      regel('both', 'p', 'kg', 10, { ...factor(0, 'kg'), factors: { 'A1-A3': 3, A4: 2 } }),
    ];
    const def = calc(rows());
    expect(def.stages).toEqual(['A1-A3']);
    expect(leaf(def, 'a4only')).toMatchObject({ status: 'missing', reason: 'stage-missing', kgCO2e: null });
    expect(leaf(def, 'both')).toMatchObject({ status: 'covered', kgCO2e: 30, perStage: { 'A1-A3': 30 } });

    const two = calc(rows(), makeSchedule(), ['A1-A3', 'A4']);
    expect(two.stages).toEqual(['A1-A3', 'A4']);
    expect(leaf(two, 'both')).toMatchObject({ status: 'covered', kgCO2e: 50, perStage: { 'A1-A3': 30, A4: 20 } });
    expect(leaf(two, 'a4only')).toMatchObject({ status: 'missing', reason: 'stage-missing', kgCO2e: null, perStage: null });
    expect(leaf(two, 'a4only').trace.factors).toEqual({ 'A1-A3': null, A4: 2 });
    expect(two.total).toMatchObject({ status: 'partial', kgCO2e: null, perStage: null, partialKgCO2e: 50, partialPerStage: { 'A1-A3': 30, A4: 20 } });
  });

  it('19b. duplicate stages change nothing; an unknown stage or a non-array throws a RangeError', () => {
    const items = store([post('p', null), regel('r', 'p', 'kg', 10, factor(3, 'kg'))]);
    const schedule = makeSchedule();
    expect(calculateCarbon(items, schedule, { stages: ['A1-A3', 'A1-A3'] })).toEqual(calculateCarbon(items, schedule));
    expect(calculateCarbon(items, schedule, { stages: [] }).stages).toEqual(['A1-A3']);
    expect(() => calculateCarbon(items, schedule, { stages: ['A9' as CarbonStage] })).toThrow(RangeError);
    expect(() => calculateCarbon(items, schedule, { stages: ['A9' as CarbonStage] })).toThrow(/A9/);
    expect(() => calculateCarbon(items, schedule, { stages: 'A1-A3' as unknown as CarbonStage[] })).toThrow(RangeError);
  });
});

describe('carbon calculation: own price follows the calculator\'s child SUM', () => {
  /** Labour row without a factor that costs `amount` (quantity ±1 × labour price). */
  const labourCost = (id: string, parentId: string, amount: number, o: Partial<CostItem> = {}) =>
    regel(id, parentId, 'uur', Math.sign(amount), undefined, { resourceType: 'arbeid', normUnitPrice: 0, laborPrice: Math.abs(amount), ...o });
  const pricedPost = (o: Partial<CostItem> = {}) => post('P', 'ch', { quantity: 2, normUnitPrice: 50, ...o });
  const postTotal = (items: CostItem[]) => items.find(i => i.id === 'P')!.total;

  interface SumCase {
    name: string;
    postOverrides?: Partial<CostItem>;
    rows: () => CostItem[];
    postCost: number;
    status: string;
    ownPriceInEffect: boolean;
    barePost: boolean;
    coverage: CarbonCoverage;
    missingIds: string[];
    kgCO2e?: number;
  }
  const sumCases: SumCase[] = [
    { name: 'labour +100 and -100 without factors', rows: () => [labourCost('l1', 'P', 100), labourCost('l2', 'P', -100)],
      postCost: 100, status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'] },
    { name: 'the same labour pair inside a sub-post', rows: () => [post('Q', 'P'), labourCost('l1', 'Q', 100), labourCost('l2', 'Q', -100)],
      postCost: 100, status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'] },
    { name: 'two sub-posts whose labour rows total +100 and -100', rows: () => [post('Q1', 'P'), labourCost('l1', 'Q1', 100), post('Q2', 'P'), labourCost('l2', 'Q2', -100)],
      postCost: 100, status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'] },
    // Here the sub-posts are bare posts themselves (applicable rows), so P's own price is in effect but P is not flagged.
    { name: 'two bare sub-posts with own prices +100 and -100', rows: () => [post('Q1', 'P', { normUnitPrice: 100 }), post('Q2', 'P', { normUnitPrice: -100 })],
      postCost: 100, status: 'missing', ownPriceInEffect: true, barePost: false, coverage: cov(2, 0, 2, 0), missingIds: ['Q1', 'Q2'] },
    { name: '+10 kg and -10 kg with factors (lump-sum rule: result from the rows)', rows: () => [regel('a', 'P', 'kg', 1, factor(10, 'kg')), regel('b', 'P', 'kg', -1, factor(10, 'kg'))],
      postCost: 100, status: 'complete', ownPriceInEffect: true, barePost: false, coverage: cov(2, 2, 0, 0), missingIds: [], kgCO2e: 0 },
    { name: '+50 in variant A and -50 in variant B, no active variant', rows: () => [labourCost('a', 'P', 50, { branchId: 'A' }), labourCost('b', 'P', -50, { branchId: 'B' })],
      postCost: 100, status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'] },
    { name: 'an own price only in laborPrice', postOverrides: { normUnitPrice: null, laborPrice: 50 }, rows: () => [],
      postCost: 100, status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'] },
    { name: 'an own price only in materialPrice', postOverrides: { normUnitPrice: null, materialPrice: 30 }, rows: () => [],
      postCost: 60, status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'] },
    { name: 'a percentage row as the only child', rows: () => [regel('pct', 'P', 'st', 2, undefined, { percentageBase: 'running', normUnitPrice: 5 })],
      postCost: 100, status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0), missingIds: ['P'] },
    // A sub-post without own price whose priced children carry the cost: the parent's own price is NOT in effect.
    { name: 'a sub-post without own price over two priced material rows', rows: () => [
      post('Q', 'P'),
      regel('m1', 'Q', 'kg', 3, factor(10, 'kg'), { normUnitPrice: 10 }), // 30
      regel('m2', 'Q', 'kg', 2, factor(5, 'kg'), { normUnitPrice: 5 }), // 10
    ], postCost: 40, status: 'complete', ownPriceInEffect: false, barePost: false, coverage: cov(2, 2, 0, 0), missingIds: [], kgCO2e: 40 },
    { name: 'the same with a norm-model row (norm > 0, no labour)', rows: () => [
      post('Q', 'P'),
      regel('m1', 'Q', 'kg', 3, factor(10, 'kg'), { normQuantity: 2, normFactor: 4, normUnitPrice: 10 }), // 3 × 2 ÷ 4 × 10 = 15
      regel('m2', 'Q', 'kg', 2, factor(5, 'kg'), { normUnitPrice: 5 }), // 10
    ], postCost: 25, status: 'complete', ownPriceInEffect: false, barePost: false, coverage: cov(2, 2, 0, 0), missingIds: [], kgCO2e: 25 },
    // 0.1 + 0.2 − 0.3 = 5.551115123125783e-17 in floating point: not zero, so the calculator keeps the children's sum.
    { name: 'a children sum of 5.5e-17 is not zero', rows: () => [
      regel('a', 'P', 'kg', 1, factor(0.1, 'kg'), { normUnitPrice: 0.1 }),
      regel('b', 'P', 'kg', 1, factor(0.2, 'kg'), { normUnitPrice: 0.2 }),
      regel('c', 'P', 'kg', -1, factor(0.3, 'kg'), { normUnitPrice: 0.3 }),
    ], postCost: 5.551115123125783e-17, status: 'complete', ownPriceInEffect: false, barePost: false, coverage: cov(3, 3, 0, 0), missingIds: [], kgCO2e: 5.551115123125783e-17 },
  ];

  it.each(sumCases)('$name', (c) => {
    const items = store([chapter('ch'), pricedPost(c.postOverrides), ...c.rows()]);
    expect(postTotal(items)).toBe(c.postCost);
    const res = calculateCarbon(items, makeSchedule({ branches, branchesEnabled: true }));
    const p = container(res, 'P');
    expect(p).toMatchObject({ status: c.status, ownPriceInEffect: c.ownPriceInEffect, barePost: c.barePost, coverage: c.coverage });
    expect(p.kgCO2e).toBe(c.kgCO2e ?? null);
    expect(res.missingIds).toEqual(c.missingIds);
  });

  it('a variant that keeps only one side of a cancelling pair: the children carry the cost', () => {
    const items = store([chapter('ch'), pricedPost(), labourCost('a', 'P', 50, { branchId: 'A' }), labourCost('b', 'P', -50, { branchId: 'B' })]);
    const scope = { branches, branchesEnabled: true, activeBranchId: 'A' };
    expect(postTotal(variantCalculatedItems(items, { ...scope, priceRounding: null }))).toBe(50);
    expect(container(calculateCarbon(items, makeSchedule(scope)), 'P'))
      .toMatchObject({ status: 'not-applicable', ownPriceInEffect: false, barePost: false, coverage: cov(0, 0, 0, 0) });
  });

  it('a variant filter that removes the priced children of a post puts its own price in effect', () => {
    const items = store([chapter('ch'), pricedPost(), regel('m', 'P', 'kg', 3, factor(10, 'kg'), { branchId: 'B' })]);
    expect(postTotal(items)).toBe(30);
    expect(container(calculateCarbon(items, makeSchedule({ branches, branchesEnabled: true })), 'P'))
      .toMatchObject({ status: 'complete', kgCO2e: 30, ownPriceInEffect: false, barePost: false });
    const scope = { branches, branchesEnabled: true, activeBranchId: 'A' };
    expect(postTotal(variantCalculatedItems(items, { ...scope, priceRounding: null }))).toBe(100);
    const res = calculateCarbon(items, makeSchedule(scope));
    expect(container(res, 'P')).toMatchObject({ status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0) });
    expect(res.missingIds).toEqual(['P']);
  });

  it.each<[string, Partial<CostItem>, number]>([
    ['quantity NaN', { quantity: NaN }, NaN],
    ['quantity Infinity', { quantity: Infinity }, Infinity],
  ])('a non-finite own total (%s) counts as an own price in effect', (_name, o, expectedTotal) => {
    const items = store([chapter('ch'), pricedPost(o)]);
    expect(postTotal(items)).toBe(expectedTotal);
    const res = calculateCarbon(items, makeSchedule());
    expect(container(res, 'P')).toMatchObject({ status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0) });
    expect(res.missingIds).toEqual(['P']);
  });

  it('a wrong-typed own-price field on a post counts as an own price in effect', () => {
    const items = store([chapter('ch'), pricedPost({ normUnitPrice: '50' as unknown as number })]);
    expect(postTotal(items)).not.toBe(0); // the calculator coerces it to some non-zero amount
    expect(container(calculateCarbon(items, makeSchedule()), 'P')).toMatchObject({ status: 'missing', ownPriceInEffect: true, barePost: true });
  });

  it('a child with wrong-typed numeric fields is not treated as costing nothing (conservative)', () => {
    const items = store([chapter('ch'), pricedPost(), regel('bad', 'P', 'kg', '0' as unknown as number, factor(1, 'kg'))]);
    // The calculator coerces '0' to 0 and uses the own price; the module stays conservative.
    expect(postTotal(items)).toBe(100);
    const res = calculateCarbon(items, makeSchedule());
    expect(leaf(res, 'bad')).toMatchObject({ status: 'error', error: 'invalid-quantity' });
    expect(container(res, 'P')).toMatchObject({ status: 'missing', ownPriceInEffect: false, barePost: false, coverage: cov(1, 0, 0, 1) });
    expect(res.missingIds).toEqual([]);
  });

  it('a root leaf row whose only child is a staart row is a container, as rollup does', () => {
    const [staart] = createDefaultItems();
    const items = store([regel('R', null, 'st', 2, factor(10, 'st')), { ...staart, id: 'S', parentId: 'R' }]);
    expect(items.find(i => i.id === 'R')!.total).toBe(20);
    expect(rootCost(items)).toBe(20);
    const res = calculateCarbon(items, makeSchedule());
    expect(container(res, 'R')).toMatchObject({ status: 'missing', ownPriceInEffect: true, barePost: true, coverage: cov(1, 0, 1, 0) });
    expect(leaf(res, 'S')).toMatchObject({ status: 'not-applicable', reason: 'staart-row' });
    expect(res.total).toMatchObject({ status: 'missing', kgCO2e: null });
  });

  it('80 000 duplicated ids stay linear (a quadratic lookup would take tens of seconds)', () => {
    const n = 80000;
    const rows: CostItem[] = [];
    for (let i = 0; i < n; i++) {
      const a = regel(`d${i}`, null, 'kg', 1, factor(1, 'kg'));
      rows.push(a, { ...a, quantity: 5 });
    }
    const start = performance.now();
    const res = calculateCarbon(rows, makeSchedule());
    const elapsed = performance.now() - start;
    expect(res.duplicateIds).toHaveLength(n);
    expect(res.total).toMatchObject({ status: 'complete', kgCO2e: n });
    // Generous limit: linear runs in well under a second, the quadratic lookup took ~49 s.
    expect(elapsed).toBeLessThan(10000);
  }, 60000);
});
