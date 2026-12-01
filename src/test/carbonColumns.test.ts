// Carbon grid columns (UI-SPEC-KLIMAT.md section 1): appended last, read-only,
// and with the flag off getColumnsForView returns exactly what it did before.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  GRID_COLUMNS, INSCHRIJFSTAAT_COLUMNS, WPCALC_COLUMNS, getColumnsForView, isCellEditable,
} from '@/components/grid/gridConstants';
import { CARBON_FACTOR_COLUMN, CARBON_TOTAL_COLUMN, getCarbonColumns, isCarbonColumnKey } from '@/components/carbon/carbonColumns';
import type { GridView } from '@/state/slices/uiSlice';
import i18next from '@/i18n/config';

const VIEWS: GridView[] = ['st', 'wpcalc', 'inschrijfstaat', 'simple'];
const isCarbon = (key: string) => key === 'carbonFactor' || key === 'carbonTotal';

beforeAll(async () => { await i18next.changeLanguage('en'); });

describe('carbon columns', () => {
  for (const view of VIEWS) {
    for (const branches of [false, true]) {
      it(`${view}, branches ${branches}: flag off equals today's list and has no carbon column`, () => {
        const before = getColumnsForView(view, branches);
        const off = getColumnsForView(view, branches, false);
        expect(off).toEqual(before);
        expect(off.some((c) => isCarbon(c.key))).toBe(false);
      });

      it(`${view}, branches ${branches}: flag on appends the carbon columns last, existing indexes unchanged`, () => {
        const off = getColumnsForView(view, branches);
        const on = getColumnsForView(view, branches, true);
        const expectedKeys = view === 'inschrijfstaat' ? ['carbonTotal'] : ['carbonFactor', 'carbonTotal'];
        expect(on.slice(0, off.length)).toEqual(off);
        expect(on.slice(off.length).map((c) => c.key)).toEqual(expectedKeys);
        expect(on[off.length - 1].key).toBe('total');
      });
    }
  }

  it('widths, type, read-only and alignment per view', () => {
    for (const view of VIEWS) {
      const cols = getCarbonColumns(view);
      for (const c of cols) {
        expect(c.type).toBe('computed');
        expect(c.editable).toBe(false);
        expect(c.align).toBe(view === 'st' ? 'center' : 'right');
        expect(isCellEditable(c.key, 'regel', view)).toBe(false);
        expect(isCellEditable(c.key, 'begrotingspost', view)).toBe(false);
      }
    }
    const [factor, total] = getCarbonColumns('st');
    expect(factor).toMatchObject({ key: CARBON_FACTOR_COLUMN, width: 90, minWidth: 60 });
    expect(total).toMatchObject({ key: CARBON_TOTAL_COLUMN, width: 130, minWidth: 76 });
    for (const view of VIEWS) {
      const t = getCarbonColumns(view).find((c) => c.key === CARBON_TOTAL_COLUMN)!;
      expect([t.width, t.minWidth]).toEqual([130, 76]);
      const f = getCarbonColumns(view).find((c) => c.key === CARBON_FACTOR_COLUMN);
      if (f) expect([f.width, f.minWidth]).toEqual([90, 60]);
    }
    expect(getCarbonColumns('inschrijfstaat').map((c) => c.key)).toEqual(['carbonTotal']);
  });

  it('labels come from the carbon namespace', () => {
    const [factor, total] = getCarbonColumns('wpcalc');
    expect(factor.label).toBe('CO₂e factor');
    expect(factor.abbr).toBe('kg/unit');
    expect(total.label).toBe('kg\u00a0CO₂e');
    expect(total.abbr).toBe('A1–A3');
    expect(total.tooltip).toContain('PARTIAL');
  });

  it('the static exports are unchanged (no carbon column)', () => {
    for (const list of [GRID_COLUMNS, WPCALC_COLUMNS, INSCHRIJFSTAAT_COLUMNS]) {
      expect(list.some((c) => isCarbon(c.key))).toBe(false);
      expect(list[list.length - 1].key).toBe('total');
    }
    expect(GRID_COLUMNS.map((c) => c.key)).toEqual(getColumnsForView('st').map((c) => c.key));
    expect(WPCALC_COLUMNS.map((c) => c.key)).toEqual(getColumnsForView('wpcalc').map((c) => c.key));
    expect(INSCHRIJFSTAAT_COLUMNS.map((c) => c.key)).toEqual(getColumnsForView('inschrijfstaat').map((c) => c.key));
  });

  it('isCarbonColumnKey', () => {
    expect(isCarbonColumnKey('carbonFactor')).toBe(true);
    expect(isCarbonColumnKey('carbonTotal')).toBe(true);
    expect(isCarbonColumnKey('total')).toBe(false);
    expect(isCarbonColumnKey(undefined)).toBe(false);
  });
});
