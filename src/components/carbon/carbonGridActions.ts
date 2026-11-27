// Grid interaction on carbon cells (Stadsverkstad fork). The carbon columns
// are read-only in step 1: Enter/F2 or a double click on one asks the carbon
// card in the properties panel to take focus for the row (UI-SPEC-KLIMAT.md
// section 2). With the feature off there are no carbon columns, so this never
// matches and the grid behaves exactly as before.
import { isCarbonColumnKey } from './carbonColumns';
import { requestCarbonCardFocus } from './carbonUiStore';

/**
 * Handle Enter/F2 or a double click on a cell. Returns true when the cell is a
 * carbon cell (the caller then stops: there is no editor for it), false for
 * every other column.
 */
export function handleCarbonCellKey(columnKey: string | null | undefined, itemId: string | null | undefined): boolean {
  if (!isCarbonColumnKey(columnKey)) return false;
  requestCarbonCardFocus(itemId);
  return true;
}
