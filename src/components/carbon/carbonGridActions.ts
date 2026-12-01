// Grid interaction on carbon cells (Stadsverkstad fork). The carbon columns
// are read-only in step 1: Enter/F2 or a double click on one asks the carbon
// card in the properties panel to take focus for the row (UI-SPEC-KLIMAT.md
// section 2). With the feature off there are no carbon columns, so this never
// matches and the grid behaves exactly as before.
import { useAppStore } from '@/state/appStore';
import { isColumnHidden } from '@/components/grid/gridConstants';
import { isCarbonColumnKey } from './carbonColumns';
import { requestCarbonCardFocus } from './carbonUiStore';

/**
 * Handle Enter/F2 or a double click on a cell. Returns true when the cell is a
 * carbon cell (the caller then stops: there is no editor for it), false for
 * every other column. The card is only requested when the carbon column is
 * visible (a hidden column is 0 px wide; the editing code checks the same with
 * `colVisible`), and only for rows that have a card (see carbonCardItemId).
 */
export function handleCarbonCellKey(columnKey: string | null | undefined, itemId: string | null | undefined): boolean {
  if (!isCarbonColumnKey(columnKey)) return false;
  const { hiddenColumns, gridView } = useAppStore.getState();
  if (!isColumnHidden(hiddenColumns, gridView, columnKey)) requestCarbonCardFocus(itemId);
  return true;
}
