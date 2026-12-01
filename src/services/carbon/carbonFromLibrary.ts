// What a row's embodied carbon becomes when a library article is applied to it
// (Stadsverkstad fork). Pure: no React, no store.
//
// Only picking an article (ResourcePicker) uses this. The price-update path
// (applyPriceUpdateRows) deliberately does not update carbon: refreshing
// carbon from a newer library version is a later step with its own preview.
import type { ResourceLibraryItem } from '@/types/costModel';
import type { CarbonAssignment } from '@/types/carbonModel';
import { carbonFromLibraryItem, parseCarbonAssignment } from './carbonAssignment';
import { isPlainRecord } from './carbonAssignmentCheck';

/** The change to make to the row's `carbon`. */
export type CarbonPickResult =
  | { action: 'set'; carbon: CarbonAssignment }
  | { action: 'remove' }
  | { action: 'keep' };

/** Own property value of a plain record; inherited values do not count. */
const own = (o: Record<string, unknown>, key: string): unknown =>
  (Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined);

/**
 * The article's carbon block parsed into a clean assignment (normalised units,
 * trimmed source, absent optionals omitted, unknown keys dropped), or
 * undefined when there is none or it is not valid. Articles outside a
 * validated library may carry anything.
 */
function parsedCarbon(block: unknown): CarbonAssignment | undefined {
  if (block === undefined) return undefined;
  try { return parseCarbonAssignment(block); } catch { return undefined; }
}

/**
 * Decide the row's carbon after `article` is applied to it. `current` is the
 * row's present `carbon` and is not trusted (it may come from a file); nor is
 * `article.carbon` (loose articles are not validated).
 * - A locked assignment (own `locked === true`) is never replaced or removed.
 * - An article with a valid carbon block gives the row its own snapshot of
 *   the parsed (normalised) block.
 * - An article without one (absent or invalid) removes an assignment that came
 *   from a library (it described the previous article) and keeps one entered
 *   by hand.
 * Never throws: on any exception the row's carbon is kept as it is. Never
 * invents, defaults or converts a factor: a unit mismatch is for the
 * calculation to report.
 */
export function carbonAfterLibraryPick(current: unknown, article: ResourceLibraryItem, appliedAt: string): CarbonPickResult {
  try {
    const record = isPlainRecord(current) ? current : undefined;
    if (record && own(record, 'locked') === true) return { action: 'keep' };
    // The snapshot is built from the PARSED block, never the raw one, so the row
    // (and the saved file) gets the normalised object and no unknown keys.
    const parsed = parsedCarbon(article.carbon);
    if (parsed) {
      const carbon = carbonFromLibraryItem({ ...article, carbon: parsed }, appliedAt);
      if (carbon) return { action: 'set', carbon };
    }
    const libraryItemId = record ? own(record, 'libraryItemId') : undefined;
    return typeof libraryItemId === 'string' && libraryItemId.trim() !== '' ? { action: 'remove' } : { action: 'keep' };
  } catch {
    return { action: 'keep' };
  }
}

/**
 * `row` with carbonAfterLibraryPick applied. A removed assignment leaves no
 * `carbon` key at all; `keep` returns the row unchanged (same object).
 */
export function withCarbonFromLibraryPick<T extends { carbon?: CarbonAssignment }>(row: T, article: ResourceLibraryItem, appliedAt: string): T {
  const result = carbonAfterLibraryPick(row.carbon, article, appliedAt);
  if (result.action === 'set') return { ...row, carbon: result.carbon };
  if (result.action === 'remove') {
    const { carbon: _removed, ...rest } = row;
    return rest as T;
  }
  return row;
}
