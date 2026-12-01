// Grid column definitions for embodied carbon (Stadsverkstad fork), per
// docs/stadsverkstad/UI-SPEC-KLIMAT.md section 1. Appended LAST by
// `getColumnsForView(view, branchesEnabled, true)`, so every existing column
// keeps its index. Read-only (`editable: false`, type 'computed'): Delete,
// typing, Tab and the cell editor all skip non-editable columns.
//
// Must not import gridConstants.ts (that file imports this one).
import i18next from 'i18next';
import type { GridColumn } from '@/types/costModel';
import type { GridView } from '@/state/slices/uiSlice';

export const CARBON_FACTOR_COLUMN = 'carbonFactor';
export const CARBON_TOTAL_COLUMN = 'carbonTotal';
export type CarbonColumnKey = typeof CARBON_FACTOR_COLUMN | typeof CARBON_TOTAL_COLUMN;

/** Whether a grid column key is one of the carbon columns. */
export function isCarbonColumnKey(key: string | null | undefined): key is CarbonColumnKey {
  return key === CARBON_FACTOR_COLUMN || key === CARBON_TOTAL_COLUMN;
}

/** i18next.t in the 'carbon' namespace; before init it falls back to the key (as gridConstants does). */
const tr = (key: string): string =>
  i18next.isInitialized ? i18next.t(key, { ns: 'carbon' }) : key;

/**
 * The carbon columns for a view, labels in the active language. `st`, `wpcalc`
 * and `simple` get both; `inschrijfstaat` only `carbonTotal`. Centred in `st`,
 * right-aligned elsewhere, like the amount columns of each view.
 */
export function getCarbonColumns(view: GridView): GridColumn[] {
  const align: GridColumn['align'] = view === 'st' ? 'center' : 'right';
  const factor: GridColumn = {
    key: CARBON_FACTOR_COLUMN, label: tr('columns.factor'), abbr: tr('columns.factorAbbr'), tooltip: tr('tooltips.factor'),
    width: 90, minWidth: 60, editable: false, type: 'computed', align,
  };
  const total: GridColumn = {
    key: CARBON_TOTAL_COLUMN, label: tr('columns.total'), abbr: tr('columns.totalAbbr'), tooltip: tr('tooltips.total'),
    // 130 px fits "PARTIAL 1,234,567" in bold (total row); min 76 px fits the Dutch tag "ONTBREEKT".
    width: 130, minWidth: 76, editable: false, type: 'computed', align,
  };
  return view === 'inschrijfstaat' ? [total] : [factor, total];
}
