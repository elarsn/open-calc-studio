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
   * id (the chapter footer row in UI-2) is mapped to its chapter.
   */
  requestCardFocus: (itemId: string) => void;
  /** Called by the card once it has handled the request. */
  clearCardFocusRequest: () => void;
  openReport: () => void;
  closeReport: () => void;
}

let seq = 0;

export const useCarbonUiStore = create<CarbonUiState>()((set) => ({
  cardFocusRequest: null,
  reportOpen: false,
  requestCardFocus: (itemId) => {
    const id = itemId.startsWith('footer:') ? itemId.slice('footer:'.length) : itemId;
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
