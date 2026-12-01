// WP1 embodied carbon data model: persistence, validation and the guarantee
// that monetary totals do not depend on carbon data. Made-up data only.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { serializeProject, deserializeProject } from '@/services/file/fileService';
import { createDefaultSchedule, createDefaultItems } from '@/data/defaultBudget';
import { recalculateItems, getGrandTotal, getKostprijs } from '@/services/calculation/calculator';
import { parseLibraryJson } from '@/services/pricing/libraryJson';
import { parseCarbonAssignment, parseCarbonUnit, carbonFromLibraryItem } from '@/services/carbon/carbonAssignment';
import { CARBON_STAGES, CARBON_DATA_TYPES, CARBON_INDICATORS, type CarbonAssignment, type CarbonSettings } from '@/types/carbonModel';
import type { CostItem, CostSchedule, PriceRounding, ProjectFile, ProjectSnapshot, ResourceLibraryItem } from '@/types/costModel';
import { useAppStore } from '@/state/appStore';

function makeItem(overrides: Partial<CostItem> = {}): CostItem {
  return {
    id: crypto.randomUUID(),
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

/** A CarbonAssignment with every field set. */
function fullCarbon(): CarbonAssignment {
  return {
    factors: { 'A1-A3': 250.5, A4: 12, A5: -3.25 },
    declaredUnit: 'kg',
    conversion: { fromUnit: 'm³', factor: 2400, note: 'density test concrete' },
    dataType: 'generic',
    source: 'Test dataset',
    sourceVersion: '1.0',
    sourceDate: '2026-01-15',
    sourceItemId: 'TC-001',
    sourceUrl: 'https://example.org/test-dataset/TC-001',
    catalogueId: 'test-catalogue',
    libraryItemId: 'test-catalogue:TC-001',
    catalogueVersion: '2026.1',
    indicator: 'GWP-GHG',
    note: 'Test concrete, made-up values',
    appliedAt: '2026-11-26T10:00:00.000Z',
    locked: true,
  };
}

function minimalCarbon(): Record<string, unknown> {
  return { factors: { 'A1-A3': 1 }, declaredUnit: 'kg', dataType: 'own', source: 'Test dataset', sourceVersion: '', sourceDate: null };
}

const carbonSettings = (areaPropertyId: string | null): CarbonSettings => ({ enabled: true, areaPropertyId });

describe('carbon model: runtime constants', () => {
  it('lists the stages, data types and indicators', () => {
    expect(CARBON_STAGES).toEqual(['A1-A3', 'A4', 'A5']);
    expect(CARBON_DATA_TYPES).toEqual(['generic', 'specific', 'own']);
    expect(CARBON_INDICATORS).toEqual(['GWP-GHG', 'GWP-total', 'GWP-fossil']);
  });
});

describe('carbon model: save and open', () => {
  it('preserves every carbon field on a row and the schedule settings through two round trips', () => {
    const schedule: CostSchedule = createDefaultSchedule();
    schedule.carbon = carbonSettings(schedule.projectProperties![1].id);
    const post = makeItem({ id: 'post', description: 'Test wall', unit: 'm³', quantity: 10 });
    const row = makeItem({ id: 'row', parentId: 'post', depth: 1, rowType: 'regel', description: 'Test concrete', unit: 'm³',
      quantity: 10, normUnitPrice: 100, resourceType: 'materiaal', carbon: fullCarbon() });
    const items = recalculateItems([post, row, ...createDefaultItems()]);

    const first = deserializeProject(serializeProject(schedule, items));
    const again = deserializeProject(serializeProject(first.schedule, recalculateItems(first.items)));

    expect(again.version).toBe('2.4.0');
    expect(again.items.find(i => i.id === 'row')!.carbon).toEqual(fullCarbon());
    expect(again.schedule.carbon).toEqual(schedule.carbon);
  });

  it('preserves carbon inside a project snapshot', () => {
    const schedule = createDefaultSchedule();
    schedule.carbon = carbonSettings(null);
    const row = makeItem({ id: 'row', rowType: 'regel', unit: 'm³', quantity: 2, normUnitPrice: 50, carbon: fullCarbon() });
    const items = recalculateItems([row, ...createDefaultItems()]);
    const snapshot: ProjectSnapshot = {
      id: 'snap', label: 'Test version', timestamp: '2026-11-26T10:00:00.000Z', type: 'concept', notitie: '',
      schedule: structuredClone(schedule), items: structuredClone(items), totaalExclBtw: getGrandTotal(items),
    };
    const parsed = deserializeProject(serializeProject(schedule, items, undefined, undefined, undefined, [snapshot]));
    const saved = parsed.snapshots![0];
    expect(saved.items.find(i => i.id === 'row')!.carbon).toEqual(fullCarbon());
    expect(saved.schedule.carbon).toEqual(schedule.carbon);
  });

  it('leaves a project without carbon free of any "carbon" key, at file version 2.4.0', () => {
    const schedule = createDefaultSchedule();
    const items = recalculateItems([
      makeItem({ id: 'post', unit: 'm²', quantity: 5 }),
      makeItem({ parentId: 'post', depth: 1, rowType: 'regel', quantity: 5, normUnitPrice: 20 }),
      ...createDefaultItems(),
    ]);
    const json = serializeProject(schedule, items);
    expect(json).not.toContain('"carbon"');
    expect(JSON.parse(json).version).toBe('2.4.0');
    expect(deserializeProject(json).version).toBe('2.4.0');
  });

  it('opens and saves an existing project file unchanged (public/data/voorbeeld.ifcCalc)', () => {
    const save = (p: ProjectFile) => serializeProject(p.schedule, p.items, p.companyInfo, p.spreadsheets, p.offerte, p.snapshots);
    const original = readFileSync('public/data/voorbeeld.ifcCalc', 'utf8');
    expect(original).not.toContain('"carbon"');
    const opened = deserializeProject(original);
    const firstSave = save(opened);
    expect(firstSave).not.toContain('"carbon"');
    expect(JSON.parse(firstSave).version).toBe('2.4.0');

    const first = deserializeProject(firstSave);
    const secondSave = save(first);
    expect(secondSave).not.toContain('"carbon"');
    const second = deserializeProject(secondSave);
    expect(second.items).toEqual(first.items);
    expect(second.schedule).toEqual(first.schedule);
    expect(first.items).toEqual(opened.items);
    expect(first.schedule).toEqual(opened.schedule);
  });
});

describe('carbon model: monetary totals are untouched', () => {
  const tarieven = { A: 52.5, B: 47, C: 41 };
  const staart = createDefaultItems();
  const build = (withCarbon: boolean): CostItem[] => {
    const carbon = withCarbon ? { carbon: fullCarbon() } : {};
    return [
      makeItem({ id: 'ch', rowType: 'chapter', description: 'Test chapter' }),
      makeItem({ id: 'post', parentId: 'ch', depth: 1, sortOrder: 1, description: 'Test wall', unit: 'm³', quantity: 12 }),
      // UI-1 resource model: norm > 0, no labour price
      makeItem({ id: 'r1', parentId: 'post', depth: 2, sortOrder: 2, rowType: 'regel', unit: 'm³', quantity: 12, normQuantity: 1.05, normFactor: 1, normUnitPrice: 115.3, ...carbon }),
      // Direct-price model: norm 0
      makeItem({ id: 'r2', parentId: 'post', depth: 2, sortOrder: 3, rowType: 'regel', unit: 'm³', quantity: 12, normQuantity: 0, normUnitPrice: 37.77, ...carbon }),
      // Labour via tariff group
      makeItem({ id: 'r3', parentId: 'post', depth: 2, sortOrder: 4, rowType: 'regel', unit: 'uur', quantity: 12, normQuantity: 0.8, normFactor: 2, normUnitPrice: 3.1, tariefGroep: 'A', resourceType: 'arbeid', ...carbon }),
      // Labour entered directly
      makeItem({ id: 'r4', parentId: 'post', depth: 2, sortOrder: 5, rowType: 'regel', unit: 'm³', quantity: 12, laborPrice: 18.4, normUnitPrice: 9.99, ...carbon }),
      // Leaf begrotingspost with its own price, no children
      makeItem({ id: 'leaf', parentId: 'ch', depth: 1, sortOrder: 6, description: 'Test leaf post', unit: 'm²', quantity: 7.5, normUnitPrice: 12.345, materialPrice: 4.4, laborPrice: 6.15, ...carbon }),
      // Bewakingspost with children
      makeItem({ id: 'bw', parentId: 'ch', depth: 1, sortOrder: 7, rowType: 'bewakingspost', description: 'Test bewakingspost', unit: 'st', quantity: 3 }),
      makeItem({ id: 'bw1', parentId: 'bw', depth: 2, sortOrder: 8, rowType: 'regel', unit: 'kg', quantity: 3, normQuantity: 2.5, normUnitPrice: 1.777, ...carbon }),
      makeItem({ id: 'bw2', parentId: 'bw', depth: 2, sortOrder: 9, rowType: 'regel', unit: 'st', quantity: 3, normQuantity: 0, normUnitPrice: 41.03, ...carbon }),
      ...structuredClone(staart),
    ];
  };
  const rounding: PriceRounding = { line: 2, unitPrice: 2, total: 2 };

  it.each([['without price rounding', null], ['with price rounding', rounding]] as const)('gives identical totals and unit prices with and without carbon data, %s', (_name, priceRounding) => {
    const without = recalculateItems(build(false), tarieven, priceRounding);
    const withCarbon = recalculateItems(build(true), tarieven, priceRounding);

    expect(withCarbon.length).toBe(without.length);
    without.forEach((item, i) => {
      expect(withCarbon[i].id).toBe(item.id);
      expect(withCarbon[i].total).toBe(item.total);
      expect(withCarbon[i].unitPrice).toBe(item.unitPrice);
    });
    expect(getGrandTotal(withCarbon)).toBe(getGrandTotal(without));
    expect(getKostprijs(withCarbon)).toBe(getKostprijs(without));
    expect(getKostprijs(without)).toBeGreaterThan(0);
    expect(without.find(i => i.id === 'leaf')!.total).toBeGreaterThan(0);
    expect(without.find(i => i.id === 'bw')!.total).toBeGreaterThan(0);
    expect(withCarbon.find(i => i.id === 'r1')!.carbon).toEqual(fullCarbon());
  });
});

describe('parseCarbonUnit', () => {
  it('accepts cost units and the library spellings', () => {
    const cases: [string, string][] = [
      ['st', 'st'], ['stuk', 'st'], ['m', 'm'], ['m1', 'm'], ['m2', 'm²'], ['m²', 'm²'], ['m3', 'm³'], ['m³', 'm³'],
      ['kg', 'kg'], ['ton', 'ton'], ['uur', 'uur'], ['dag', 'dgn'], ['dgn', 'dgn'], ['km', 'km'], ['keer', 'keer'],
      ['ls', 'ls'], ['week', 'week'], ['mnd', 'mnd'], ['post', 'post'], ['  KG ', 'kg'], ['M3', 'm³'], ['Stuk', 'st'],
    ];
    for (const [raw, unit] of cases) expect(parseCarbonUnit(raw)).toBe(unit);
  });

  it('rejects unknown units, %, pm, empty and non-strings', () => {
    for (const raw of ['bag', '%', 'pm', 'PM', '', '   ', 'constructor', '__proto__', undefined, null, 3, ['m3']]) expect(() => parseCarbonUnit(raw)).toThrow();
  });
});

describe('parseCarbonAssignment', () => {
  it('accepts a full assignment unchanged', () => {
    expect(parseCarbonAssignment(fullCarbon())).toEqual(fullCarbon());
  });

  it('accepts a minimal assignment and omits absent optional keys', () => {
    const parsed = parseCarbonAssignment(minimalCarbon());
    expect(parsed).toEqual(minimalCarbon());
    expect(Object.keys(parsed).sort()).toEqual(['dataType', 'declaredUnit', 'factors', 'source', 'sourceDate', 'sourceVersion']);
  });

  it('treats null optional fields as absent and omits them', () => {
    const nulls = { sourceItemId: null, sourceUrl: null, catalogueId: null, libraryItemId: null, catalogueVersion: null,
      indicator: null, note: null, appliedAt: null, locked: null };
    const parsed = parseCarbonAssignment({ ...minimalCarbon(), ...nulls, conversion: { fromUnit: 'm3', factor: 2400, note: null } });
    for (const key of Object.keys(nulls)) expect(parsed).not.toHaveProperty(key);
    expect(parsed.conversion).toEqual({ fromUnit: 'm³', factor: 2400 });
  });

  it('accepts the new link fields as strings', () => {
    const parsed = parseCarbonAssignment({ ...minimalCarbon(), libraryItemId: 'lib:1', catalogueVersion: 'v2' });
    expect(parsed.libraryItemId).toBe('lib:1');
    expect(parsed.catalogueVersion).toBe('v2');
  });

  it('keeps conversion: null and normalises unit spellings', () => {
    const parsed = parseCarbonAssignment({ ...minimalCarbon(), declaredUnit: 'M3', conversion: null });
    expect(parsed.conversion).toBeNull();
    expect(parsed.declaredUnit).toBe('m³');
  });

  it('stores source trimmed', () => {
    expect(parseCarbonAssignment({ ...minimalCarbon(), source: '  Test dataset  ' }).source).toBe('Test dataset');
  });

  it('accepts negative factors', () => {
    expect(parseCarbonAssignment({ ...minimalCarbon(), factors: { 'A1-A3': -120.5 }, indicator: 'GWP-total' }).factors['A1-A3']).toBe(-120.5);
  });

  it('accepts an http URL and an ISO date-time appliedAt', () => {
    const parsed = parseCarbonAssignment({ ...minimalCarbon(), sourceUrl: 'http://example.org/x', appliedAt: '2026-11-26T10:00:00Z' });
    expect(parsed.sourceUrl).toBe('http://example.org/x');
    expect(parsed.appliedAt).toBe('2026-11-26T10:00:00Z');
  });

  it('accepts a leap-day sourceDate', () => {
    expect(parseCarbonAssignment({ ...minimalCarbon(), sourceDate: '2024-02-29' }).sourceDate).toBe('2024-02-29');
  });

  it('drops unknown keys', () => {
    const parsed = parseCarbonAssignment({ ...minimalCarbon(), extra: 'x', conversion: { fromUnit: 'm3', factor: 2, other: 1 } });
    expect(parsed).not.toHaveProperty('extra');
    expect(parsed.conversion).toEqual({ fromUnit: 'm³', factor: 2 });
  });

  const rejects: [string, unknown, string][] = [
    ['input not an object', 'x', 'Carbon data must be an object'],
    ['input an array', [], 'Carbon data must be an object'],
    ['input null', null, 'Carbon data must be an object'],
    ['factors missing', { ...minimalCarbon(), factors: undefined }, '"factors" must be an object'],
    ['factors null', { ...minimalCarbon(), factors: null }, '"factors" must be an object'],
    ['factors an array', { ...minimalCarbon(), factors: [1] }, '"factors" must be an object'],
    ['factors empty', { ...minimalCarbon(), factors: {} }, '"factors" needs at least one stage'],
    ['unknown stage', { ...minimalCarbon(), factors: { B1: 1 } }, 'unknown stage "B1"'],
    ['__proto__ as stage', { ...minimalCarbon(), factors: JSON.parse('{"__proto__": 1}') }, 'unknown stage "__proto__"'],
    ['constructor as stage', { ...minimalCarbon(), factors: { constructor: 1 } }, 'unknown stage "constructor"'],
    ['factor not a number', { ...minimalCarbon(), factors: { 'A1-A3': '1' } }, '"factors.A1-A3"'],
    ['factor not finite', { ...minimalCarbon(), factors: { A4: Infinity } }, '"factors.A4"'],
    ['factor NaN', { ...minimalCarbon(), factors: { A5: NaN } }, '"factors.A5"'],
    ['declaredUnit unknown', { ...minimalCarbon(), declaredUnit: 'bag' }, '"declaredUnit"'],
    ['declaredUnit %', { ...minimalCarbon(), declaredUnit: '%' }, '"declaredUnit"'],
    ['declaredUnit missing', { ...minimalCarbon(), declaredUnit: undefined }, '"declaredUnit"'],
    ['conversion not an object', { ...minimalCarbon(), conversion: 5 }, '"conversion" must be an object'],
    ['conversion an array', { ...minimalCarbon(), conversion: [] }, '"conversion" must be an object'],
    ['conversion fromUnit unknown', { ...minimalCarbon(), conversion: { fromUnit: 'pm', factor: 1 } }, '"conversion.fromUnit"'],
    ['conversion fromUnit equals declaredUnit', { ...minimalCarbon(), conversion: { fromUnit: 'KG', factor: 1 } }, '"conversion.fromUnit" equals "declaredUnit"'],
    ['conversion factor zero', { ...minimalCarbon(), conversion: { fromUnit: 'm³', factor: 0 } }, '"conversion.factor"'],
    ['conversion factor negative', { ...minimalCarbon(), conversion: { fromUnit: 'm³', factor: -1 } }, '"conversion.factor"'],
    ['conversion factor not finite', { ...minimalCarbon(), conversion: { fromUnit: 'm³', factor: Infinity } }, '"conversion.factor"'],
    ['conversion factor a string', { ...minimalCarbon(), conversion: { fromUnit: 'm³', factor: '2400' } }, '"conversion.factor"'],
    ['conversion factor NaN', { ...minimalCarbon(), conversion: { fromUnit: 'm³', factor: NaN } }, '"conversion.factor"'],
    ['conversion note not a string', { ...minimalCarbon(), conversion: { fromUnit: 'm³', factor: 1, note: 1 } }, '"conversion.note"'],
    ['dataType unknown', { ...minimalCarbon(), dataType: 'epd' }, '"dataType"'],
    ['source empty', { ...minimalCarbon(), source: '   ' }, '"source"'],
    ['source missing', { ...minimalCarbon(), source: undefined }, '"source"'],
    ['sourceVersion not a string', { ...minimalCarbon(), sourceVersion: 1 }, '"sourceVersion"'],
    ['sourceDate missing', { ...minimalCarbon(), sourceDate: undefined }, '"sourceDate"'],
    ['sourceDate not ISO', { ...minimalCarbon(), sourceDate: '15-01-2026' }, '"sourceDate"'],
    ['sourceDate month 13', { ...minimalCarbon(), sourceDate: '2026-13-45' }, '"sourceDate"'],
    ['sourceDate 30 February', { ...minimalCarbon(), sourceDate: '2026-02-30' }, '"sourceDate"'],
    ['sourceDate 29 February in a common year', { ...minimalCarbon(), sourceDate: '2026-02-29' }, '"sourceDate"'],
    ['sourceDate with trailing text', { ...minimalCarbon(), sourceDate: '2026-01-15T00:00:00Z' }, '"sourceDate"'],
    ['sourceItemId not a string', { ...minimalCarbon(), sourceItemId: 1 }, '"sourceItemId"'],
    ['sourceUrl not a string', { ...minimalCarbon(), sourceUrl: {} }, '"sourceUrl"'],
    ['sourceUrl not a URL', { ...minimalCarbon(), sourceUrl: 'example.org/x' }, '"sourceUrl"'],
    ['sourceUrl javascript:', { ...minimalCarbon(), sourceUrl: 'javascript:alert(1)' }, '"sourceUrl"'],
    ['sourceUrl ftp:', { ...minimalCarbon(), sourceUrl: 'ftp://example.org/x' }, '"sourceUrl"'],
    ['catalogueId not a string', { ...minimalCarbon(), catalogueId: 1 }, '"catalogueId"'],
    ['libraryItemId not a string', { ...minimalCarbon(), libraryItemId: 1 }, '"libraryItemId"'],
    ['catalogueVersion not a string', { ...minimalCarbon(), catalogueVersion: 2026 }, '"catalogueVersion"'],
    ['note not a string', { ...minimalCarbon(), note: false }, '"note"'],
    ['indicator unknown', { ...minimalCarbon(), indicator: 'GWP' }, '"indicator"'],
    ['appliedAt not a string', { ...minimalCarbon(), appliedAt: 1 }, '"appliedAt"'],
    ['appliedAt not a date-time', { ...minimalCarbon(), appliedAt: 'yesterday' }, '"appliedAt"'],
    ['locked not a boolean', { ...minimalCarbon(), locked: 'yes' }, '"locked"'],
  ];
  it.each(rejects)('rejects: %s', (_name, input, message) => {
    expect(() => parseCarbonAssignment(input)).toThrow(message);
  });
});

describe('parseLibraryJson with carbon', () => {
  const library = (resources: unknown[]) => ({ id: 'test-catalogue', version: '1', currency: 'EUR', resources });
  const article = (extra: Record<string, unknown> = {}) => ({ code: 'TC-001', description: 'Test concrete', unit: 'm3', defaultUnitPrice: 100, ...extra });
  const withoutUnit = (extra: Record<string, unknown>) => { const a: Record<string, unknown> = article(extra); delete a.unit; return a; };

  it('parses carbon on an article', () => {
    const carbon = { ...minimalCarbon(), declaredUnit: 'kg', conversion: { fromUnit: 'm3', factor: 2400 } };
    const [item] = parseLibraryJson(library([article({ carbon })]));
    expect(item.carbon).toEqual({ ...minimalCarbon(), declaredUnit: 'kg', conversion: { fromUnit: 'm³', factor: 2400 } });
    expect(item.unit).toBe('m³');
  });

  it('gives an article without carbon no carbon key', () => {
    const [item] = parseLibraryJson(library([article()]));
    expect(item).not.toHaveProperty('carbon');
  });

  it('treats carbon: null as no carbon, without an error', () => {
    const [item] = parseLibraryJson(library([article({ carbon: null })]));
    expect(item).not.toHaveProperty('carbon');
  });

  it('throws on invalid carbon, naming the article and the field', () => {
    expect(() => parseLibraryJson(library([article({ carbon: { ...minimalCarbon(), factors: {} } })]))).toThrow(/TC-001.*"factors"/);
  });

  it('throws when the conversion does not start from the article unit', () => {
    const carbon = { ...minimalCarbon(), conversion: { fromUnit: 'm2', factor: 2400 } };
    expect(() => parseLibraryJson(library([article({ carbon })]))).toThrow('"conversion.fromUnit"');
  });

  it.each([
    ['no unit key', withoutUnit({ carbon: minimalCarbon() })],
    ['unit null', article({ unit: null, carbon: minimalCarbon() })],
    ['unit an array', article({ unit: ['m3'], carbon: minimalCarbon() })],
    ['unit not recognised', article({ unit: 'bag', carbon: minimalCarbon() })],
    ['unit %', article({ unit: '%', carbon: minimalCarbon() })],
    ['unit pm', article({ unit: 'pm', carbon: minimalCarbon() })],
  ])('throws when the article has carbon and %s', (_name, a) => {
    expect(() => parseLibraryJson(library([a]))).toThrow('"unit"');
  });

  it('still parses the same articles without carbon', () => {
    const items = parseLibraryJson(library([withoutUnit({ id: 'a' }), article({ id: 'b', unit: 'bag' }), article({ id: 'c', unit: '%' })]));
    expect(items.map(i => i.unit)).toEqual(['st', 'st', '%']);
    expect(items[1].unitSupported).toBe(false);
  });

  it('accepts carbon on an article in stuk', () => {
    const [item] = parseLibraryJson(library([article({ unit: 'stuk', carbon: { ...minimalCarbon(), declaredUnit: 'st' } })]));
    expect(item.carbon!.declaredUnit).toBe('st');
  });

  it('deep-freezes the parsed carbon, and carbonFromLibraryItem returns a mutable independent copy', () => {
    const carbon = { ...minimalCarbon(), conversion: { fromUnit: 'm3', factor: 2400 } };
    const [item] = parseLibraryJson(library([article({ carbon })]));
    expect(Object.isFrozen(item.carbon)).toBe(true);
    expect(Object.isFrozen(item.carbon!.factors)).toBe(true);
    expect(Object.isFrozen(item.carbon!.conversion)).toBe(true);
    expect(() => { item.carbon!.factors['A1-A3'] = 99; }).toThrow(TypeError);
    expect(() => { item.carbon!.conversion!.factor = 1; }).toThrow(TypeError);
    expect(item.carbon!.factors['A1-A3']).toBe(1);

    const copy = carbonFromLibraryItem({ ...item }, '2026-11-26T12:00:00.000Z')!;
    expect(Object.isFrozen(copy)).toBe(false);
    copy.factors['A1-A3'] = 99;
    copy.conversion!.factor = 1;
    expect(item.carbon!.factors['A1-A3']).toBe(1);
    expect(item.carbon!.conversion!.factor).toBe(2400);
  });
});

describe('carbonFromLibraryItem', () => {
  const libraryItem = (carbon?: CarbonAssignment, extra: Partial<ResourceLibraryItem> = {}): ResourceLibraryItem => ({
    id: 'test-catalogue:TC-001', catalogueId: 'test-catalogue', catalogueVersion: '2026.2', code: 'TC-001', description: 'Test concrete', unit: 'm³',
    resourceType: 'materiaal', defaultUnitPrice: 100, category: '', ...(carbon ? { carbon } : {}), ...extra,
  });
  const appliedAt = '2026-11-26T12:00:00.000Z';

  it('returns undefined when the article has no carbon', () => {
    expect(carbonFromLibraryItem(libraryItem(), appliedAt)).toBeUndefined();
  });

  it('returns a deep copy with appliedAt set and locked false', () => {
    const source = libraryItem(fullCarbon());
    const result = carbonFromLibraryItem(source, appliedAt)!;
    expect(result).toEqual({ ...fullCarbon(), catalogueVersion: '2026.2', appliedAt, locked: false });
    result.factors['A1-A3'] = 0;
    result.conversion!.factor = 1;
    expect(source.carbon).toEqual(fullCarbon());
  });

  it('sets the link fields from the article, overriding what the carbon block claims', () => {
    const claimed = { ...fullCarbon(), libraryItemId: 'stale:id', catalogueId: 'other-dataset', catalogueVersion: '0.9' };
    const result = carbonFromLibraryItem(libraryItem(claimed), appliedAt)!;
    expect(result.libraryItemId).toBe('test-catalogue:TC-001');
    expect(result.catalogueId).toBe('test-catalogue');
    expect(result.catalogueVersion).toBe('2026.2');
    expect(result.sourceItemId).toBe('TC-001');
  });

  it('falls back to the carbon block catalogue fields when the article has none', () => {
    const claimed = { ...fullCarbon(), catalogueId: 'other-dataset', catalogueVersion: '0.9' };
    const result = carbonFromLibraryItem(libraryItem(claimed, { catalogueId: undefined, catalogueVersion: undefined }), appliedAt)!;
    expect(result.catalogueId).toBe('other-dataset');
    expect(result.catalogueVersion).toBe('0.9');
    expect(result.libraryItemId).toBe('test-catalogue:TC-001');
  });

  it('leaves sourceItemId absent when the source gave none, and omits missing catalogue fields', () => {
    const result = carbonFromLibraryItem(libraryItem(parseCarbonAssignment(minimalCarbon()), { catalogueId: undefined, catalogueVersion: undefined }), appliedAt)!;
    expect(result).not.toHaveProperty('sourceItemId');
    expect(result).not.toHaveProperty('catalogueId');
    expect(result).not.toHaveProperty('catalogueVersion');
    expect(result.libraryItemId).toBe('test-catalogue:TC-001');
    expect(result.appliedAt).toBe(appliedAt);
    expect(result.locked).toBe(false);
  });

  it('starts unlocked even when the article says locked, and uses the given appliedAt', () => {
    const result = carbonFromLibraryItem(libraryItem({ ...fullCarbon(), locked: true, appliedAt: '2020-01-01T00:00:00Z' }), appliedAt)!;
    expect(result.locked).toBe(false);
    expect(result.appliedAt).toBe(appliedAt);
  });
});

describe('carbon on rows survives copy/paste and undo in the store', () => {
  const s = () => useAppStore.getState();
  const initial = useAppStore.getState();

  it('a pasted copy and an undo keep the row carbon', () => {
    useAppStore.setState(initial, true);
    s().addDocument();
    s().setItems([]);
    s().setGridView('st');
    const ch1 = s().addChapter(null);
    const post1 = s().addItem(ch1);
    const regel1 = s().addRegel(post1);
    s().updateItem(regel1, 'description', 'Test concrete');
    const ch2 = s().addChapter(null);
    const post2 = s().addItem(ch2);
    s().setItems(s().items.map(item => item.id === regel1 ? { ...item, carbon: fullCarbon() } : item));

    s().copyItems([s().items.find(i => i.id === post1)!]);
    const index = s().getGridRows().findIndex(row => row.id === post2);
    s().setActiveCell(index, 1);
    s().pasteItems();
    const copies = s().items.filter(i => i.description === 'Test concrete');
    expect(copies).toHaveLength(2);
    for (const row of copies) expect(row.carbon).toEqual(fullCarbon());
    // The copy has its own object, not a shared reference.
    expect(copies[0].carbon).not.toBe(copies[1].carbon);

    const before = s().undo();
    expect(before).not.toBeNull();
    s().setItems(before!);
    const restored = s().items.filter(i => i.description === 'Test concrete');
    expect(restored).toHaveLength(1);
    expect(restored[0].carbon).toEqual(fullCarbon());
  });
});
