import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { changeLanguage } from '@/i18n/config';
import { ResourcePicker } from '@/components/library/ResourcePicker';
import { useAppStore } from '@/state/appStore';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { serializeProject } from '@/services/file/fileService';
import { getGrandTotal } from '@/services/calculation/calculator';
import { carbonAfterLibraryPick, withCarbonFromLibraryPick } from '@/services/carbon/carbonFromLibrary';
import { parseCarbonAssignment } from '@/services/carbon/carbonAssignment';
import type { CostItem, ResourceLibraryItem } from '@/types/costModel';
import type { CarbonAssignment } from '@/types/carbonModel';

// Package D: carbon follows a library article. Made-up test data only.

const deepFreeze = <T,>(o: T): T => {
  if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); }
  return o;
};

const articleCarbon = (): CarbonAssignment => ({
  factors: { 'A1-A3': 250, A4: 12 }, declaredUnit: 'kg', conversion: { fromUnit: 'm³', factor: 2400, note: 'test density' }, dataType: 'generic',
  source: 'Example dataset', sourceVersion: '1', sourceDate: '2026-01-01', sourceItemId: 'EX-42',
});
const withCarbon: ResourceLibraryItem = deepFreeze({
  id: 'art-c', code: 'T.100', description: 'Test concrete', unit: 'm³', resourceType: 'materiaal',
  defaultUnitPrice: 100, category: 'Test', catalogueId: 'test-lib', catalogueVersion: 'v7', carbon: articleCarbon(),
});
const { carbon: _c, ...withoutCarbonBase } = withCarbon;
const withoutCarbon: ResourceLibraryItem = { ...withoutCarbonBase, id: 'art-n', code: 'T.200', description: 'Test board' };
const AT = '2026-11-30T10:00:00.000Z';

const libraryCarbon = (extra: Partial<CarbonAssignment> = {}): CarbonAssignment =>
  ({ ...articleCarbon(), libraryItemId: 'old-article', appliedAt: '2026-01-02T00:00:00.000Z', locked: false, ...extra });
const handCarbon = (): CarbonAssignment => ({ ...articleCarbon(), dataType: 'own', source: 'Own estimate' });

describe('carbonAfterLibraryPick', () => {
  it('sets a snapshot of the article carbon with link fields and unlocked', () => {
    const r = carbonAfterLibraryPick(undefined, withCarbon, AT);
    expect(r.action).toBe('set');
    if (r.action !== 'set') return;
    expect(r.carbon).toMatchObject({ libraryItemId: 'art-c', catalogueId: 'test-lib', catalogueVersion: 'v7', appliedAt: AT, locked: false, factors: { 'A1-A3': 250, A4: 12 } });
  });

  it('returns an independent unfrozen copy and leaves the frozen article untouched', () => {
    const before = JSON.stringify(withCarbon);
    const r = carbonAfterLibraryPick(undefined, withCarbon, AT);
    if (r.action !== 'set') throw Error('expected set');
    expect(Object.isFrozen(r.carbon)).toBe(false);
    expect(Object.isFrozen(r.carbon.factors)).toBe(false);
    expect(r.carbon.factors).not.toBe(withCarbon.carbon!.factors);
    r.carbon.factors['A1-A3'] = 1;
    expect(JSON.stringify(withCarbon)).toBe(before);
    expect(withCarbon.carbon).not.toHaveProperty('libraryItemId');
  });

  it('replaces an existing unlocked assignment, library-sourced or by hand', () => {
    expect(carbonAfterLibraryPick(libraryCarbon(), withCarbon, AT).action).toBe('set');
    expect(carbonAfterLibraryPick(handCarbon(), withCarbon, AT).action).toBe('set');
  });

  it('never replaces or removes a locked assignment', () => {
    expect(carbonAfterLibraryPick(libraryCarbon({ locked: true }), withCarbon, AT)).toEqual({ action: 'keep' });
    expect(carbonAfterLibraryPick(libraryCarbon({ locked: true }), withoutCarbon, AT)).toEqual({ action: 'keep' });
  });

  it('removes a library-sourced assignment when the article has no carbon', () => {
    expect(carbonAfterLibraryPick(libraryCarbon(), withoutCarbon, AT)).toEqual({ action: 'remove' });
  });

  it('keeps a hand-entered assignment, or none, when the article has no carbon', () => {
    expect(carbonAfterLibraryPick(handCarbon(), withoutCarbon, AT)).toEqual({ action: 'keep' });
    expect(carbonAfterLibraryPick(libraryCarbon({ libraryItemId: '' }), withoutCarbon, AT)).toEqual({ action: 'keep' });
    expect(carbonAfterLibraryPick(undefined, withoutCarbon, AT)).toEqual({ action: 'keep' });
  });

  it('treats untrusted current values as not locked and not library-sourced', () => {
    for (const bad of ['carbon', ['x'], null, 7, { locked: 'yes', libraryItemId: 'a' }, { libraryItemId: 5 }]) {
      expect(carbonAfterLibraryPick(bad, withCarbon, AT).action).toBe('set');
    }
    for (const bad of ['carbon', ['x'], null, 7, { libraryItemId: 5 }]) {
      expect(carbonAfterLibraryPick(bad, withoutCarbon, AT)).toEqual({ action: 'keep' });
    }
    // Not locked (locked must be exactly true), and it came from a library: removed.
    expect(carbonAfterLibraryPick({ locked: 'yes', libraryItemId: 'a' }, withoutCarbon, AT)).toEqual({ action: 'remove' });
  });

  it('the test article is a valid assignment', () => {
    expect(() => parseCarbonAssignment(withCarbon.carbon)).not.toThrow();
  });

  it('ignores an inherited locked or libraryItemId and a whitespace-only libraryItemId', () => {
    const inherits = Object.assign(Object.create({ locked: true, libraryItemId: 'proto-article' }), handCarbon());
    expect(carbonAfterLibraryPick(inherits, withCarbon, AT).action).toBe('set');
    expect(carbonAfterLibraryPick(inherits, withoutCarbon, AT)).toEqual({ action: 'keep' });
    expect(carbonAfterLibraryPick(libraryCarbon({ libraryItemId: '   ' }), withoutCarbon, AT)).toEqual({ action: 'keep' });
    // A null-prototype record with own fields is plain data and is honoured.
    const nullProto = (c: CarbonAssignment) => Object.assign(Object.create(null), c);
    expect(carbonAfterLibraryPick(nullProto(libraryCarbon({ locked: true })), withCarbon, AT)).toEqual({ action: 'keep' });
    expect(carbonAfterLibraryPick(nullProto(libraryCarbon()), withoutCarbon, AT)).toEqual({ action: 'remove' });
  });

  it('never throws: a throwing getter in current or in the article gives keep', () => {
    const trap = Object.defineProperty({ ...libraryCarbon() }, 'locked', { get() { throw Error('trap'); }, enumerable: true });
    expect(carbonAfterLibraryPick(trap, withCarbon, AT)).toEqual({ action: 'keep' });
    const trapArticle = Object.defineProperty({ ...withoutCarbonBase }, 'carbon', { get() { throw Error('trap'); } }) as ResourceLibraryItem;
    expect(carbonAfterLibraryPick(libraryCarbon(), trapArticle, AT)).toEqual({ action: 'keep' });
    const trapBlock = { ...withoutCarbonBase, carbon: Object.defineProperty({ ...articleCarbon() }, 'factors', { get() { throw Error('trap'); }, enumerable: true }) } as ResourceLibraryItem;
    expect(carbonAfterLibraryPick(handCarbon(), trapBlock, AT)).toEqual({ action: 'keep' });
  });

  it('a malformed article block counts as no carbon and never reaches the row', () => {
    for (const [name, article] of malformedArticles()) {
      const hand = handCarbon();
      const snapshot = JSON.stringify(hand);
      expect(carbonAfterLibraryPick(hand, article, AT), name).toEqual({ action: 'keep' });
      expect(JSON.stringify(hand), name).toBe(snapshot);
      expect(carbonAfterLibraryPick(undefined, article, AT), name).toEqual({ action: 'keep' });
      // Library-sourced and unlocked: removed, as for an article without carbon.
      expect(carbonAfterLibraryPick(libraryCarbon(), article, AT), name).toEqual({ action: 'remove' });
    }
  });

  it('the row gets the parsed, normalised block exactly: units normalised, source trimmed, null optionals and unknown keys gone', () => {
    const loose = {
      factors: { 'A1-A3': 250 }, declaredUnit: ' M3 ', conversion: null, dataType: 'specific',
      source: '  Example EPD  ', sourceVersion: '2', sourceDate: null,
      sourceItemId: null, sourceUrl: null, note: 'n', indicator: null, locked: null,
      libraryItemId: 'stale', appliedAt: '2020-01-01T00:00:00.000Z', vendorField: { x: 1 },
    };
    const article = { ...withoutCarbonBase, id: 'art-l', catalogueId: 'lib', catalogueVersion: 'v1', carbon: loose } as unknown as ResourceLibraryItem;
    const r = carbonAfterLibraryPick(undefined, article, AT);
    expect(r).toEqual({
      action: 'set',
      carbon: {
        factors: { 'A1-A3': 250 }, declaredUnit: 'm³', conversion: null, dataType: 'specific',
        source: 'Example EPD', sourceVersion: '2', sourceDate: null, note: 'n',
        catalogueId: 'lib', libraryItemId: 'art-l', catalogueVersion: 'v1', appliedAt: AT, locked: false,
      },
    });
    if (r.action !== 'set') return;
    expect(Object.keys(r.carbon)).not.toContain('vendorField');
    expect(JSON.stringify(r.carbon)).not.toContain('null,"sourceItemId"');
  });

  it('a conversion from a loose unit spelling is normalised too', () => {
    const article = { ...withoutCarbonBase, id: 'art-k', carbon: { ...articleCarbon(), declaredUnit: 'kg', conversion: { fromUnit: 'm3', factor: 2400, note: 'd', extra: 1 } } } as unknown as ResourceLibraryItem;
    const r = carbonAfterLibraryPick(undefined, article, AT);
    if (r.action !== 'set') throw Error('expected set');
    expect(r.carbon.conversion).toEqual({ fromUnit: 'm³', factor: 2400, note: 'd' });
  });

  it('a valid block with a function in an unknown key gives set with a clean snapshot (no longer keep)', () => {
    const article = { ...withoutCarbonBase, id: 'art-f', carbon: { ...articleCarbon(), extra: () => 1 } } as unknown as ResourceLibraryItem;
    for (const current of [undefined, libraryCarbon(), handCarbon()]) {
      const r = carbonAfterLibraryPick(current, article, AT);
      expect(r.action).toBe('set');
      if (r.action !== 'set') return;
      expect(r.carbon).toEqual({ ...articleCarbon(), libraryItemId: 'art-f', catalogueId: 'test-lib', catalogueVersion: 'v7', appliedAt: AT, locked: false });
      expect('extra' in r.carbon).toBe(false);
      expect(() => structuredClone(r.carbon)).not.toThrow();
    }
  });
});

/** Articles with a price whose carbon block is not a valid assignment. */
function malformedArticles(): [string, ResourceLibraryItem][] {
  const base = { ...withoutCarbonBase, id: 'art-m', code: 'T.300' };
  const { declaredUnit: _d, ...noUnit } = articleCarbon();
  const blocks: [string, unknown][] = [
    ['string', 'x'], ['empty object', {}], ['true', true], ['array', [1, 2]], ['null', null],
    ['string factor', { ...articleCarbon(), factors: { 'A1-A3': '250' } }],
    ['missing declaredUnit', noUnit],
  ];
  return blocks.map(([name, carbon]) => [name, { ...base, carbon } as unknown as ResourceLibraryItem]);
}

describe('withCarbonFromLibraryPick', () => {
  const row = (carbon?: CarbonAssignment) => ({ id: 'r', ...(carbon ? { carbon } : {}) }) as Pick<CostItem, 'id' | 'carbon'>;

  it('a removed assignment leaves no carbon key', () => {
    const out = withCarbonFromLibraryPick(row(libraryCarbon()), withoutCarbon, AT);
    expect('carbon' in out).toBe(false);
  });

  it('keep returns the same row; locked and hand-entered survive', () => {
    const locked = row(libraryCarbon({ locked: true }));
    expect(withCarbonFromLibraryPick(locked, withCarbon, AT)).toBe(locked);
    const hand = row(handCarbon());
    expect(withCarbonFromLibraryPick(hand, withoutCarbon, AT)).toBe(hand);
    const none = row();
    const out = withCarbonFromLibraryPick(none, withoutCarbon, AT);
    expect(out).toBe(none);
    expect('carbon' in out).toBe(false);
  });
});

describe('picking an article in the ResourcePicker', () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  beforeEach(async () => {
    await changeLanguage('en');
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    container?.remove();
    root = null; container = null;
  });

  /** Fresh estimate (optionally with the carbon feature on), pick `article` once, return the new regel. */
  async function pick(article: ResourceLibraryItem, carbonOn = false, items: CostItem[] = []): Promise<CostItem> {
    const schedule = { ...createDefaultSchedule(), ...(carbonOn ? { carbon: { enabled: true } } : {}) };
    await act(async () => { useAppStore.setState({
      schedule, items, undoStack: [], redoStack: [],
      documents: [{ id: 'doc', fileName: 'a.ifcCalc', filePath: null, isModified: false, items, schedule } as never], activeDocumentId: 'doc',
      resourceLibrary: [article], resourcePickerOpen: true, resourcePickerParentId: null,
    }); });
    if (!root) {
      container = document.createElement('div'); document.body.append(container);
      root = createRoot(container);
      await act(async () => { root!.render(<ResourcePicker />); });
    }
    const add = container!.querySelector<HTMLButtonElement>('.resource-picker-add-btn')!;
    await act(async () => { add.click(); });
    const regels = useAppStore.getState().items.filter(i => i.rowType === 'regel');
    return regels[regels.length - 1];
  }

  it('puts the carbon snapshot on the new row, with the feature off and on', async () => {
    for (const on of [false, true]) {
      const row = await pick(withCarbon, on);
      expect(row.carbon).toMatchObject({ libraryItemId: 'art-c', catalogueId: 'test-lib', catalogueVersion: 'v7', locked: false, factors: { 'A1-A3': 250, A4: 12 } });
      expect(row.carbon!.appliedAt).toBe(row.priceOrigin!.appliedAt);
      expect(Object.isFrozen(row.carbon)).toBe(false);
    }
  });

  it('a row that gets an article without carbon has no carbon key, also after serialising', async () => {
    const row = await pick(withoutCarbon);
    expect('carbon' in row).toBe(false);
    const s = useAppStore.getState();
    const json = serializeProject(s.schedule, s.items);
    expect(json).not.toContain('"carbon"');
  });

  it('leaves the carbon of other rows alone (a pick always adds a new row)', async () => {
    await pick(withoutCarbon);
    const existing = useAppStore.getState().items.map(i => i.rowType === 'regel'
      ? { ...i, carbon: libraryCarbon({ libraryItemId: 'art-x' }) } : i);
    const snapshot = JSON.parse(JSON.stringify(existing));
    await pick(withoutCarbon, false, existing);
    const after = useAppStore.getState().items;
    expect(after.filter(i => i.rowType === 'regel')).toHaveLength(2);
    expect(after.find(i => i.id === snapshot.find((r: CostItem) => r.rowType === 'regel').id)!.carbon).toEqual(snapshot.find((r: CostItem) => r.rowType === 'regel').carbon);
  });

  it('one undo step restores the rows before the pick, price and carbon together', async () => {
    const first = await pick(withCarbon);
    const before = JSON.parse(JSON.stringify(useAppStore.getState().items));
    useAppStore.setState({ undoStack: [], redoStack: [] });
    await act(async () => { useAppStore.setState({ resourcePickerOpen: true }); });
    await act(async () => { container!.querySelector<HTMLButtonElement>('.resource-picker-add-btn')!.click(); });
    expect(useAppStore.getState().undoStack).toHaveLength(1);
    // Both picks put carbon on their row before the undo.
    expect(first.carbon).toMatchObject({ libraryItemId: 'art-c' });
    const regelsNow = useAppStore.getState().items.filter(i => i.rowType === 'regel');
    expect(regelsNow).toHaveLength(2);
    expect(regelsNow.every(r => r.carbon?.libraryItemId === 'art-c')).toBe(true);
    const restored = useAppStore.getState().undo();
    expect(restored!.filter(i => i.rowType === 'regel')).toHaveLength(1);
    expect(restored).toEqual(before);
    expect(restored!.find(i => i.id === first.id)!.carbon).toEqual(first.carbon);
    expect(useAppStore.getState().undoStack).toHaveLength(0);
  });

  it('writes price origin and carbon in the same store update, as one undo step', async () => {
    let halfway = 0;
    const unsubscribe = useAppStore.subscribe(s => {
      if (s.items.some(i => i.rowType === 'regel' && i.priceOrigin && !i.carbon)) halfway++;
    });
    try { await pick(withCarbon); } finally { unsubscribe(); }
    expect(halfway).toBe(0);
    const row = useAppStore.getState().items.find(i => i.rowType === 'regel')!;
    expect(row.priceOrigin).toBeDefined();
    expect(row.carbon).toBeDefined();
    expect(useAppStore.getState().undoStack).toHaveLength(1);
  });

  it('an article with carbon and no price: carbon with a fresh appliedAt, no price origin, price fields as today', async () => {
    const strip = (r: CostItem) => JSON.parse(JSON.stringify(
      (({ id: _i, parentId: _p, ifcGuid: _g, carbon: _c, ...rest }) => rest)(r),
      (key, value) => (key === 'timestamp' ? 'x' : value)));
    const unpriced = deepFreeze({ ...withCarbon, id: 'art-u', defaultUnitPrice: null, carbon: articleCarbon() }) as ResourceLibraryItem;
    const t0 = Date.now();
    const row = await pick(unpriced);
    const t1 = Date.now();
    expect(row.priceOrigin).toBeUndefined();
    expect(row.carbon).toMatchObject({ libraryItemId: 'art-u', locked: false });
    const at = Date.parse(row.carbon!.appliedAt!);
    expect(new Date(at).toISOString()).toBe(row.carbon!.appliedAt);
    expect(at).toBeGreaterThanOrEqual(t0);
    expect(at).toBeLessThanOrEqual(t1);
    const { carbon: _x, ...unpricedNoCarbon } = unpriced;
    const plain = await pick(unpricedNoCarbon as ResourceLibraryItem);
    expect('carbon' in plain).toBe(false);
    expect(strip(row)).toEqual(strip(plain));
    expect(row.normUnitPrice).toBeNull();
  });

  it('each pick gets its own unfrozen copy; the frozen article block is unchanged', async () => {
    const before = JSON.stringify(withCarbon.carbon);
    const a = await pick(withCarbon);
    await act(async () => { useAppStore.setState({ resourcePickerOpen: true }); });
    await act(async () => { container!.querySelector<HTMLButtonElement>('.resource-picker-add-btn')!.click(); });
    const regels = useAppStore.getState().items.filter(i => i.rowType === 'regel');
    const b = regels[regels.length - 1];
    expect(b.id).not.toBe(a.id);
    for (const row of [a, b]) {
      expect(row.carbon!.factors).not.toBe(withCarbon.carbon!.factors);
      expect(row.carbon!.conversion).not.toBe(withCarbon.carbon!.conversion);
      expect(row.carbon!.conversion).toEqual(withCarbon.carbon!.conversion);
      expect(Object.isFrozen(row.carbon)).toBe(false);
      expect(Object.isFrozen(row.carbon!.factors)).toBe(false);
      expect(Object.isFrozen(row.carbon!.conversion)).toBe(false);
    }
    expect(a.carbon).not.toBe(b.carbon);
    expect(a.carbon!.factors).not.toBe(b.carbon!.factors);
    expect(a.carbon!.conversion).not.toBe(b.carbon!.conversion);
    expect(JSON.stringify(withCarbon.carbon)).toBe(before);
    expect(Object.isFrozen(withCarbon.carbon)).toBe(true);
    expect(Object.isFrozen(withCarbon.carbon!.factors)).toBe(true);
    expect(Object.isFrozen(withCarbon.carbon!.conversion)).toBe(true);
  });

  it('a loose but valid article block lands on the row (and in the file) normalised, without unknown keys', async () => {
    const loose = deepFreeze({
      factors: { 'A1-A3': 250 }, declaredUnit: ' M3 ', dataType: 'generic', source: ' Example dataset ', sourceVersion: '1',
      sourceDate: null, sourceUrl: null, vendorField: 'x',
    });
    const row = await pick({ ...withCarbon, id: 'art-z', carbon: loose } as unknown as ResourceLibraryItem);
    expect(row.carbon).toEqual({
      factors: { 'A1-A3': 250 }, declaredUnit: 'm³', dataType: 'generic', source: 'Example dataset', sourceVersion: '1', sourceDate: null,
      catalogueId: 'test-lib', libraryItemId: 'art-z', catalogueVersion: 'v7', appliedAt: row.carbon!.appliedAt, locked: false,
    });
    expect(Object.isFrozen(row.carbon)).toBe(false);
    const s = useAppStore.getState();
    const json = serializeProject(s.schedule, s.items);
    expect(json).not.toContain('vendorField');
    expect(json).not.toContain(' M3 ');
  });

  it('a malformed article block never lands on the row and the price applies as usual', async () => {
    const strip = (r: CostItem) => JSON.parse(JSON.stringify(
      (({ id: _i, parentId: _p, ifcGuid: _g, ...rest }) => rest)(r),
      (key, value) => (key === 'timestamp' || key === 'appliedAt' ? 'x' : value)));
    const reference = strip(await pick({ ...withoutCarbonBase, id: 'art-m', code: 'T.300' }));
    for (const [name, article] of malformedArticles()) {
      const row = await pick(article);
      expect('carbon' in row, name).toBe(false);
      expect(row.priceOrigin, name).toMatchObject({ itemId: 'art-m', price: 100 });
      expect(strip(row), name).toEqual(reference);
      expect(useAppStore.getState().resourcePickerOpen, name).toBe(false);
    }
  });

  it('price fields, price origin and totals are identical with and without article carbon', async () => {
    // Ids, GUIDs and wall-clock times differ between any two runs; carbon is the point of the test.
    const strip = (items: CostItem[]) => JSON.parse(JSON.stringify(
      items.map(({ id: _i, parentId: _p, ifcGuid: _g, carbon: _c, ...rest }) => rest),
      (key, value) => (key === 'timestamp' || key === 'appliedAt' ? 'x' : value)));
    const run = async (article: ResourceLibraryItem) => {
      const row = await pick(article);
      useAppStore.getState().updateItem(row.id, 'quantity', 3);
      return useAppStore.getState().items;
    };
    const a = await run(withCarbon);
    const noCarbonSameArticle: ResourceLibraryItem = { ...withoutCarbonBase };
    const b = await run(noCarbonSameArticle);
    expect(a.some(i => i.carbon)).toBe(true);
    expect(b.some(i => i.carbon)).toBe(false);
    expect(strip(a)).toEqual(strip(b));
    expect(getGrandTotal(a)).toBe(getGrandTotal(b));
    expect(getGrandTotal(a)).toBeGreaterThan(0);
  });
});
