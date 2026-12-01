// Tiny UI state for the carbon feature (Stadsverkstad fork), kept out of the
// app store so no existing slice is touched.
//
//  - "focus the carbon card for row X": set from the grid (a click on a tag,
//    a double click on a carbon cell, Enter/F2 on a carbon cell). The carbon
//    card in the properties panel (package B) consumes it: scrolls itself
//    into view, focuses its factor field and calls `clearCardFocusRequest`.
//  - "open the carbon report": consumed by the report dialog (package C).
import { create } from 'zustand';
import { useAppStore } from '@/state/appStore';

export interface CarbonCardFocusRequest {
  /** Id of the row whose carbon card should get focus (never a 'footer:' id). */
  itemId: string;
  /** Increases with every request, so asking twice for the same row is still a new request. */
  seq: number;
}

export interface CarbonUiState {
  cardFocusRequest: CarbonCardFocusRequest | null;
  reportOpen: boolean;
  /**
   * Ask the carbon card to take focus for this row. Also opens the
   * properties panel when it is closed (the card lives in it). A 'footer:'
   * id (the chapter footer row in UI-2) is mapped to its chapter. Ignored for
   * rows without a card (see carbonCardItemId).
   */
  requestCardFocus: (itemId: string) => void;
  /** Called by the card once it has handled the request. */
  clearCardFocusRequest: () => void;
  openReport: () => void;
  closeReport: () => void;
}

let seq = 0;

/** Row types that have a carbon card: resource rows, posts and chapters. */
const CARD_ROW_TYPES: ReadonlySet<string> = new Set(['regel', 'begrotingspost', 'bewakingspost', 'chapter']);

/** Whether a row of this type has a carbon card (resource row, post or chapter). */
export function hasCarbonCard(rowType: string | null | undefined): boolean {
  return !!rowType && CARD_ROW_TYPES.has(rowType);
}

/**
 * The id whose carbon card a request for `itemId` should focus, or null when
 * that row has no card (text, blank or staart row, or a row not in the
 * estimate). A 'footer:' id (the chapter footer row in UI-2) maps to its chapter.
 */
export function carbonCardItemId(itemId: string | null | undefined): string | null {
  if (!itemId) return null;
  const id = itemId.startsWith('footer:') ? itemId.slice('footer:'.length) : itemId;
  const item = useAppStore.getState().items.find((it) => it.id === id);
  return item && hasCarbonCard(item.rowType) ? id : null;
}

export const useCarbonUiStore = create<CarbonUiState>()((set) => ({
  cardFocusRequest: null,
  reportOpen: false,
  requestCardFocus: (itemId) => {
    const id = carbonCardItemId(itemId);
    if (!id) return;
    if (!useAppStore.getState().showPropertiesPanel) useAppStore.setState({ showPropertiesPanel: true });
    seq += 1;
    set({ cardFocusRequest: { itemId: id, seq } });
  },
  clearCardFocusRequest: () => set({ cardFocusRequest: null }),
  openReport: () => set({ reportOpen: true }),
  closeReport: () => set({ reportOpen: false }),
}));

/** Non-hook shorthand for event handlers and keyboard code. */
export function requestCarbonCardFocus(itemId: string | null | undefined): void {
  if (itemId) useCarbonUiStore.getState().requestCardFocus(itemId);
}
