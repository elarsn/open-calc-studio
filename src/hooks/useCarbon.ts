// Shared, memoised embodied-carbon result for the UI (Stadsverkstad fork).
//
// One `calculateCarbon` per change of the inputs it reads: the store's
// `items` (all variants), the variant selection (`branchesEnabled`,
// `activeBranchId`, `branches`), the carbon settings (`schedule.carbon`) and
// the project properties (reference area). Every component that calls
// `useCarbon` (all grid cells, the total row, later the card, the header
// block and the report) shares that one result through a cache keyed on the
// `items` array, as `variantCalculatedItems` does.
//
// When the feature is off (`!isCarbonEnabled(schedule)`) the hooks return
// null, subscribe to nothing but the on/off flag, and `calculateCarbon` is
// never called.
import { useMemo } from 'react';
import { useAppStore } from '@/state/appStore';
import { calculateCarbon, type CarbonItemResult, type CarbonResult } from '@/services/carbon/carbonCalculation';
import { isCarbonEnabled } from '@/services/carbon/carbonSettings';
import type { CostItem, CostSchedule } from '@/types/costModel';

/** The schedule fields `calculateCarbon` reads. */
type CarbonInputs = Pick<CostSchedule, 'branchesEnabled' | 'activeBranchId' | 'branches' | 'carbon' | 'projectProperties'>;

const cache = new WeakMap<readonly CostItem[], { inputs: CarbonInputs; result: CarbonResult }>();

const sameInputs = (a: CarbonInputs, b: CarbonInputs): boolean =>
  a.branchesEnabled === b.branchesEnabled
  && a.activeBranchId === b.activeBranchId
  && a.branches === b.branches
  && a.carbon === b.carbon
  && a.projectProperties === b.projectProperties;

/**
 * The carbon result for these items and schedule, or null when the feature is
 * off. Cached: the same `items` array with the same schedule inputs (compared
 * by identity) returns the same result object without recalculating.
 */
export function getCarbonResult(items: readonly CostItem[], schedule: CarbonInputs): CarbonResult | null {
  if (!isCarbonEnabled(schedule)) return null;
  const inputs: CarbonInputs = {
    branchesEnabled: schedule.branchesEnabled,
    activeBranchId: schedule.activeBranchId,
    branches: schedule.branches,
    carbon: schedule.carbon,
    projectProperties: schedule.projectProperties,
  };
  const hit = cache.get(items);
  if (hit && sameInputs(hit.inputs, inputs)) return hit.result;
  // calculateCarbon reads exactly these schedule fields (see its header).
  const result = calculateCarbon(items, inputs as CostSchedule);
  cache.set(items, { inputs, result });
  return result;
}

/** Whether the carbon feature is on for the open estimate. Subscribes to the flag only. */
export function useCarbonEnabled(): boolean {
  return useAppStore((s) => isCarbonEnabled(s.schedule));
}

/**
 * The shared carbon result of the open estimate (active variant, as the cost
 * total next to it), or null when the feature is off. Re-renders the caller
 * when the result changes.
 */
export function useCarbon(): CarbonResult | null {
  const enabled = useCarbonEnabled();
  // With the feature off every selector returns a constant: no re-render on edits.
  const items = useAppStore((s) => (enabled ? s.items : null));
  const branchesEnabled = useAppStore((s) => (enabled ? s.schedule.branchesEnabled : undefined));
  const activeBranchId = useAppStore((s) => (enabled ? s.schedule.activeBranchId : undefined));
  const branches = useAppStore((s) => (enabled ? s.schedule.branches : undefined));
  const carbon = useAppStore((s) => (enabled ? s.schedule.carbon : undefined));
  const projectProperties = useAppStore((s) => (enabled ? s.schedule.projectProperties : undefined));
  return useMemo(
    () => (enabled && items ? getCarbonResult(items, { branchesEnabled, activeBranchId, branches, carbon, projectProperties }) : null),
    [enabled, items, branchesEnabled, activeBranchId, branches, carbon, projectProperties],
  );
}

/** The carbon result of one row (by item id), or undefined (feature off, or row not in scope). */
export function useCarbonItem(itemId: string): CarbonItemResult | undefined {
  return useCarbon()?.items.get(itemId);
}
