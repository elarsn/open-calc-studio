// Embodied carbon calculation (Stadsverkstad fork). Pure functions: no React,
// no store, no i18n, no clock, no randomness. Inputs are never mutated.
//
// Carbon is summed from the resource rows (regel) up through posts and
// chapters over the rows the cost grand total sums, as `recalculateItems`
// selects them:
//  - the scope is `variantItems(items, schedule)` (the active variant, or all
//    rows when no variant is active);
//  - the tree is walked from the root rows (`parentId === null`); a row whose
//    parent is not in the scope is not reached and counts nowhere;
//  - below a chapter or (bewakings)post every non-staart child is summed;
//  - a ROOT row of any other type that has children is rolled up like a
//    container (the calculator calls `rollup` on every root row): its own
//    amount is dropped and its children are summed;
//  - below a NESTED leaf row (regel, text row) children are not summed;
//  - staart rows never count;
//  - for duplicate ids only the first row counts (recalculateItems drops the
//    later ones).
// Containers never contribute anything of their own: their stored totals and
// unit prices are not read, and nothing is multiplied by a container's
// quantity. Where the calculator falls back on a container's own price (its
// children's totals sum to 0), that price has no resource rows to carry a factor;
// see `ownPriceInEffect`. A missing or malformed factor is never a number: it
// shows up as incomplete coverage.
//
// The result is an estimate of embodied carbon next to the cost estimate; it
// is not a certified LCA and not a climate declaration.
import { isStagartRowType, type CostItem, type CostSchedule, type CostUnit, type RowType } from '@/types/costModel';
import { CARBON_STAGES, type CarbonStage } from '@/types/carbonModel';
import { variantItems } from '@/services/grid/variantScope';
import { hasValidNumericFields, ownPriceTotal, resourceCost, resourceQuantity } from './carbonQuantity';
import { resolveCarbonUnitRoute, toDeclaredQuantity, type CarbonConversionRoute } from './carbonUnits';
import { checkCarbonAssignment, type CarbonIndicatorLabel } from './carbonAssignmentCheck';
import { resolveReferenceArea, type CarbonReferenceArea } from './carbonSettings';

export type { CarbonConversionRoute } from './carbonUnits';
export type { CarbonIndicatorLabel } from './carbonAssignmentCheck';
export type { CarbonReferenceArea } from './carbonSettings';

// ── Result types ─────────────────────────────────────────────────────────────

/** Stages calculated when no `stages` option (or an empty list) is given. */
export const DEFAULT_CARBON_STAGES: readonly CarbonStage[] = ['A1-A3'];

export interface CarbonOptions {
  /**
   * Lifecycle stages to calculate and sum. Default ['A1-A3'] (also for an
   * empty list). Duplicates are removed. An unknown stage or a non-array
   * throws a RangeError (a programming error, not a data error).
   */
  stages?: readonly CarbonStage[];
}

/** kg CO2e per requested stage. Has exactly the requested stages as keys. */
export type CarbonStageValues = Partial<Record<CarbonStage, number>>;

/** Coverage counts, for one row or everything below a container. */
export interface CarbonCoverage {
  /** Rows that should carry a factor. */
  applicable: number;
  /** Applicable rows with a usable result (an explicit 0 included). */
  covered: number;
  /** Applicable rows without a factor (incl. a requested stage absent, and bare posts). */
  missing: number;
  /** Applicable rows whose data cannot be calculated. */
  errors: number;
}

/** Why a row is in error. Its result is null. */
export type CarbonErrorCode =
  /** `carbon` has an unusable shape (see checkCarbonAssignment). */
  | 'invalid-assignment'
  /**
   * A numeric field of the row is malformed: any of quantity, norm
   * (normQuantity), capacity (normFactor) or a price field (normUnitPrice,
   * materialPrice, laborPrice) has a type other than number/null/undefined,
   * or the resulting quantity is not a finite number.
   */
  | 'invalid-quantity'
  /** No conversion stored and no exact route between row unit and declared unit. */
  | 'unit-mismatch'
  /** A conversion is stored, but from another unit than the row has now (or the row unit is not a unit). */
  | 'stale-conversion'
  /** quantity × factor overflowed to a non-finite number. */
  | 'non-finite-result';

/** Why an applicable resource row has no result. */
export type CarbonLeafMissingReason =
  /** No `carbon` on a row that should have one. */
  | 'no-factor'
  /** `carbon` exists but a requested stage has no factor. */
  | 'stage-missing';

/** Why a row does not count. */
export type CarbonNotApplicableReason =
  /** Financial markup line inside a post (`percentageBase`). */
  | 'percentage-markup'
  /** The row's quantity is exactly 0. */
  | 'no-quantity'
  /** Labour without a factor (outside A1-A3). */
  | 'labour'
  /** Equipment without a factor. */
  | 'equipment'
  /** Text or blank row. */
  | 'text-row'
  /** Markup/VAT/rounding at the foot of the estimate (staart_*). Never part of a sum. */
  | 'staart-row';

/** Calculation trace of a leaf row, for the UI and the report. */
export interface CarbonRowTrace {
  /** Quantity on the cost basis (see resourceQuantity); null when invalid or not evaluated. */
  quantity: number | null;
  /** The row's unit as stored; null when it is not a string. */
  rowUnit: string | null;
  /** Declared unit of the factors; null when there is no (usable) assignment. */
  declaredUnit: CostUnit | null;
  /** Route from row unit to declared unit; null when none was found or not evaluated. */
  conversion: CarbonConversionRoute | null;
  /** Quantity in the declared unit; null when not determined. */
  declaredQuantity: number | null;
  /** Factor per requested stage, kg CO2e per declared unit; null = no factor. Empty when no usable assignment. */
  factors: Partial<Record<CarbonStage, number | null>>;
  /** True when the assignment's `source` is not a non-empty string; null when no usable assignment. */
  provenanceIncomplete: boolean | null;
  /** Indicator of the assignment; null when no usable assignment. */
  indicator: CarbonIndicatorLabel | null;
}

interface LeafBase {
  kind: 'leaf';
  id: string;
  rowType: RowType;
  coverage: CarbonCoverage;
  trace: CarbonRowTrace;
}

/**
 * Result of a leaf row (resource row, text row, staart row). `kgCO2e` is a
 * number only for 'covered'.
 */
export type CarbonLeafResult =
  | (LeafBase & { status: 'covered'; kgCO2e: number; perStage: CarbonStageValues })
  | (LeafBase & { status: 'missing'; kgCO2e: null; perStage: null; reason: CarbonLeafMissingReason })
  | (LeafBase & { status: 'error'; kgCO2e: null; perStage: null; error: CarbonErrorCode })
  | (LeafBase & { status: 'not-applicable'; kgCO2e: null; perStage: null; reason: CarbonNotApplicableReason });

/**
 * An aggregated value (container or the whole estimate).
 *
 * `kgCO2e` is a number ONLY when the status is 'complete'. For 'partial' it is
 * null and the sum of the covered rows is in `partialKgCO2e` /
 * `partialPerStage`, so an incomplete sum cannot be read as a total by
 * accident.
 *
 * 'missing' means: at least one applicable row and none covered. That can be
 * rows without a factor, rows in error, or both: `coverage.missing` and
 * `coverage.errors` tell the difference (a container whose applicable rows
 * are all in error is 'missing' with `coverage.errors === coverage.applicable`).
 * 'not-applicable' means no applicable row at all.
 */
export type CarbonAggregate =
  | { status: 'complete'; kgCO2e: number; perStage: CarbonStageValues; partialKgCO2e: null; partialPerStage: null; coverage: CarbonCoverage }
  | { status: 'partial'; kgCO2e: null; perStage: null; partialKgCO2e: number; partialPerStage: CarbonStageValues; coverage: CarbonCoverage }
  | { status: 'missing'; kgCO2e: null; perStage: null; partialKgCO2e: null; partialPerStage: null; coverage: CarbonCoverage }
  | { status: 'not-applicable'; kgCO2e: null; perStage: null; partialKgCO2e: null; partialPerStage: null; coverage: CarbonCoverage };

export type CarbonAggregateStatus = CarbonAggregate['status'];

/**
 * Result of a chapter or (bewakings)post, or of a root leaf row that has
 * children (the calculator rolls it up like a container; its own carbon is
 * not evaluated, `rowType` stays as stored).
 */
export type CarbonContainerResult = CarbonAggregate & {
  kind: 'container';
  id: string;
  rowType: RowType;
  /**
   * True when the calculator uses this row's own price (its own total is
   * non-zero, or not a finite number, and the sum of its children's costs is
   * exactly 0: no children, children that cost nothing, or costs that cancel
   * out). Never true for a chapter.
   */
  ownPriceInEffect: boolean;
  /**
   * True when the own price is in effect and there is no applicable row
   * below: the row then counts as ONE applicable row that is missing (it has
   * a cost but no resource rows to carry a factor), and is listed in
   * `missingIds`. When applicable rows do exist below (e.g. a lump-sum price
   * on the post with unpriced material rows that carry factors), the result
   * comes from those rows and this is false: a deliberate decision.
   */
  barePost: boolean;
};

/**
 * A scoped row that is not reached from the roots (its parent is not in the
 * scope, it sits below a nested leaf row, or it is in a parent cycle).
 * Excluded from every sum, as on the cost side.
 *
 * A later row whose id was already used gets NO entry of its own: the map is
 * keyed by id and holds the result of the first row with that id ("first" in
 * array order). That matches the store's items, where `recalculateItems` has
 * already removed duplicates; the ids are listed in `CarbonResult.duplicateIds`.
 */
export interface CarbonExcludedResult {
  kind: 'excluded';
  id: string;
  rowType: RowType;
  status: 'excluded';
  reason: 'not-in-tree';
  kgCO2e: null;
  perStage: null;
  coverage: CarbonCoverage;
}

export type CarbonItemResult = CarbonLeafResult | CarbonContainerResult | CarbonExcludedResult;

/** kg CO2e per m² of the reference area. A partial figure has its own field name. */
export type CarbonPerArea =
  | { status: 'complete'; kgCO2ePerM2: number; area: CarbonReferenceArea }
  | { status: 'partial'; partialKgCO2ePerM2: number; area: CarbonReferenceArea };

export interface CarbonResult {
  /** The estimate as a whole (sum over the root rows). */
  total: CarbonAggregate;
  /** Per item id: every row of the scope (staart rows and excluded rows included). */
  items: ReadonlyMap<string, CarbonItemResult>;
  /** Every row reached from the roots, in tree order, with its depth (0 = root). Staart rows are not in it. */
  rows: ReadonlyArray<{ id: string; depth: number }>;
  /** Ids of the leaf rows reached from the roots, in tree order (for a report). */
  leafRowIds: readonly string[];
  /** Ids of rows that are missing (leaf rows and bare posts), in tree order. */
  missingIds: readonly string[];
  /** Ids of leaf rows in error, in tree order. */
  errorIds: readonly string[];
  /** Ids that occur more than once in the scope; only the first row with the id counts. */
  duplicateIds: readonly string[];
  /** Distinct indicators among covered rows, in order of first appearance. */
  indicators: readonly CarbonIndicatorLabel[];
  /** True when more than one indicator is in use among covered rows, or any covered row has an unrecognised one. */
  mixedIndicators: boolean;
  /** Stages calculated, in the order given (duplicates removed). */
  stages: readonly CarbonStage[];
  /** True when a variant filter was applied (variants enabled and a variant active). */
  variantFilterApplied: boolean;
  /** The active variant when the filter was applied, else null. */
  activeBranchId: string | null;
  /** Reference area, when one resolves (see resolveReferenceArea). */
  referenceArea: CarbonReferenceArea | null;
  /** kg CO2e per m², only when an area resolves and the total is complete or partial. */
  perArea: CarbonPerArea | null;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const ZERO: Readonly<CarbonCoverage> = Object.freeze({ applicable: 0, covered: 0, missing: 0, errors: 0 });

const coverage = (applicable: number, covered: number, missing: number, errors: number): CarbonCoverage =>
  ({ applicable, covered, missing, errors });

function normaliseStages(stages: unknown): CarbonStage[] {
  if (stages === undefined) return [...DEFAULT_CARBON_STAGES];
  if (!Array.isArray(stages)) throw new RangeError(`Carbon stages must be an array, got ${String(stages)}.`);
  const out: CarbonStage[] = [];
  for (const s of stages as unknown[]) {
    if (!(CARBON_STAGES as readonly unknown[]).includes(s)) throw new RangeError(`Unknown carbon stage: ${String(s)}.`);
    if (!out.includes(s as CarbonStage)) out.push(s as CarbonStage);
  }
  return out.length > 0 ? out : [...DEFAULT_CARBON_STAGES];
}

const isContainer = (rowType: RowType): boolean =>
  rowType === 'chapter' || rowType === 'begrotingspost' || rowType === 'bewakingspost';

function emptyTrace(item: CostItem, quantity: number | null): CarbonRowTrace {
  return {
    quantity,
    rowUnit: typeof item.unit === 'string' ? item.unit : null,
    declaredUnit: null,
    conversion: null,
    declaredQuantity: null,
    factors: {},
    provenanceIncomplete: null,
    indicator: null,
  };
}

function notApplicable(item: CostItem, reason: CarbonNotApplicableReason, trace: CarbonRowTrace): CarbonLeafResult {
  return { kind: 'leaf', id: item.id, rowType: item.rowType, status: 'not-applicable', kgCO2e: null, perStage: null, reason, coverage: { ...ZERO }, trace };
}

function missing(item: CostItem, reason: CarbonLeafMissingReason, trace: CarbonRowTrace): CarbonLeafResult {
  return { kind: 'leaf', id: item.id, rowType: item.rowType, status: 'missing', kgCO2e: null, perStage: null, reason, coverage: coverage(1, 0, 1, 0), trace };
}

function error(item: CostItem, code: CarbonErrorCode, trace: CarbonRowTrace): CarbonLeafResult {
  return { kind: 'leaf', id: item.id, rowType: item.rowType, status: 'error', kgCO2e: null, perStage: null, error: code, coverage: coverage(1, 0, 0, 1), trace };
}

/** Carbon of one resource row (rowType 'regel'). */
function evaluateRegel(item: CostItem, stages: readonly CarbonStage[]): CarbonLeafResult {
  // 1. A financial markup line never carries carbon, even with a factor.
  if (item.percentageBase) return notApplicable(item, 'percentage-markup', emptyTrace(item, null));

  // 2. Malformed numeric input (wrong type, or a non-finite quantity) is an
  //    error, whatever the row type: never coerced, never "no quantity".
  const quantity = hasValidNumericFields(item) ? resourceQuantity(item) : null;
  const base = emptyTrace(item, quantity);
  if (quantity === null) return error(item, 'invalid-quantity', base);

  // 3. Exactly zero quantity contributes nothing whatever the factor.
  if (quantity === 0) return notApplicable(item, 'no-quantity', base);

  // The field is untrusted: read it as unknown.
  const raw: unknown = (item as { carbon?: unknown }).carbon;
  const hasCarbon = raw !== undefined && raw !== null;
  // 4. Without a factor, labour and equipment are outside the scope; anything else is missing.
  if (!hasCarbon && item.resourceType === 'arbeid') return notApplicable(item, 'labour', base);
  if (!hasCarbon && item.resourceType === 'materieel') return notApplicable(item, 'equipment', base);
  if (!hasCarbon) return missing(item, 'no-factor', base);

  const checked = checkCarbonAssignment(raw, stages);
  if (!checked) return error(item, 'invalid-assignment', base);
  const trace: CarbonRowTrace = {
    ...base,
    declaredUnit: checked.declaredUnit,
    factors: checked.factors,
    provenanceIncomplete: checked.provenanceIncomplete,
    indicator: checked.indicator,
  };

  const resolution = resolveCarbonUnitRoute(item.unit, checked.declaredUnit, checked.conversion);
  if (!resolution.ok) return error(item, resolution.error, trace);
  const declaredQuantity = toDeclaredQuantity(quantity, resolution.route);
  trace.conversion = resolution.route;
  if (!Number.isFinite(declaredQuantity)) return error(item, 'non-finite-result', trace);
  trace.declaredQuantity = declaredQuantity;

  const perStage: CarbonStageValues = {};
  let kg = 0;
  for (const stage of stages) {
    const factor = checked.factors[stage];
    if (factor === null || factor === undefined) return missing(item, 'stage-missing', trace);
    const value = declaredQuantity * factor;
    perStage[stage] = value;
    kg += value;
  }
  if (!Number.isFinite(kg)) return error(item, 'non-finite-result', trace);
  return { kind: 'leaf', id: item.id, rowType: item.rowType, status: 'covered', kgCO2e: kg, perStage, coverage: coverage(1, 1, 0, 0), trace };
}

/** Running sum of covered rows below a container. */
interface Accumulator {
  coverage: CarbonCoverage;
  kg: number;
  perStage: CarbonStageValues;
}

function newAccumulator(stages: readonly CarbonStage[]): Accumulator {
  const perStage: CarbonStageValues = {};
  for (const s of stages) perStage[s] = 0;
  return { coverage: { ...ZERO }, kg: 0, perStage };
}

/** The sum of the covered rows of a result, or null when it has none. */
function coveredSum(r: CarbonLeafResult | CarbonContainerResult): { kg: number; perStage: CarbonStageValues } | null {
  if (r.kind === 'leaf') return r.status === 'covered' ? { kg: r.kgCO2e, perStage: r.perStage } : null;
  if (r.status === 'complete') return { kg: r.kgCO2e, perStage: r.perStage };
  if (r.status === 'partial') return { kg: r.partialKgCO2e, perStage: r.partialPerStage };
  return null;
}

function add(acc: Accumulator, part: CarbonLeafResult | CarbonContainerResult, stages: readonly CarbonStage[]): void {
  acc.coverage.applicable += part.coverage.applicable;
  acc.coverage.covered += part.coverage.covered;
  acc.coverage.missing += part.coverage.missing;
  acc.coverage.errors += part.coverage.errors;
  const sum = coveredSum(part);
  if (sum) {
    acc.kg += sum.kg;
    for (const s of stages) acc.perStage[s] = (acc.perStage[s] ?? 0) + (sum.perStage[s] ?? 0);
  }
}

function aggregate(acc: Accumulator): CarbonAggregate {
  const c = acc.coverage;
  if (c.applicable === 0) return { status: 'not-applicable', kgCO2e: null, perStage: null, partialKgCO2e: null, partialPerStage: null, coverage: c };
  if (c.covered === 0) return { status: 'missing', kgCO2e: null, perStage: null, partialKgCO2e: null, partialPerStage: null, coverage: c };
  if (c.covered === c.applicable) return { status: 'complete', kgCO2e: acc.kg, perStage: acc.perStage, partialKgCO2e: null, partialPerStage: null, coverage: c };
  return { status: 'partial', kgCO2e: null, perStage: null, partialKgCO2e: acc.kg, partialPerStage: acc.perStage, coverage: c };
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Embodied carbon of the estimate, over the rows the cost grand total sums
 * (see the file header). With no variant active (the "(all)" mode) every row
 * is in scope.
 *
 * `items` are the store's recalculated items. Neither `items` nor `schedule`
 * is mutated; frozen inputs are fine. `item.carbon` and the numeric fields
 * of a row are untrusted and never make this throw. The row objects
 * themselves are assumed to be CostItem-shaped, as in `recalculateItems`: a
 * row that is `null` or has no `rowType` throws a TypeError, as the
 * calculator does on the same input. An invalid `options.stages` throws a
 * RangeError.
 */
export function calculateCarbon(items: readonly CostItem[], schedule: CostSchedule, options?: CarbonOptions): CarbonResult {
  const stages = normaliseStages(options?.stages);
  const variantFilterApplied = !!schedule.branchesEnabled && !!schedule.activeBranchId;
  const scoped = variantItems(items as CostItem[], schedule);

  // recalculateItems keeps only the first row of an id; do the same.
  const seenIds = new Set<string>();
  const duplicateSet = new Set<string>();
  const duplicateIds: string[] = [];
  const unique: CostItem[] = [];
  for (const item of scoped) {
    if (seenIds.has(item.id)) {
      if (!duplicateSet.has(item.id)) { duplicateSet.add(item.id); duplicateIds.push(item.id); }
      continue;
    }
    seenIds.add(item.id);
    unique.push(item);
  }

  const results = new Map<string, CarbonItemResult>();
  const childrenOf = new Map<string, CostItem[]>();
  const roots: CostItem[] = [];
  // Parents with any child at all, staart rows included: that is what makes
  // the calculator's `rollup` treat a root row as a container.
  const hasAnyChild = new Set<string>();
  for (const item of unique) {
    if (item.parentId != null) hasAnyChild.add(item.parentId);
    if (isStagartRowType(item.rowType)) continue; // never part of a sum, also not as a child
    if (item.parentId == null) { roots.push(item); continue; }
    const list = childrenOf.get(item.parentId);
    if (list) list.push(item); else childrenOf.set(item.parentId, [item]);
  }

  const rows: { id: string; depth: number }[] = [];
  const leafRowIds: string[] = [];
  const missingIds: string[] = [];
  const errorIds: string[] = [];
  const indicators: CarbonIndicatorLabel[] = [];
  let unrecognisedIndicator = false;
  const visited = new Set<string>();

  /**
   * Visit a row. Returns its result and its mirrored direct cost: the total
   * the calculator gives the row, rebuilt from the rows' own fields (stored
   * totals are never read). Malformed numeric fields give NaN, so such a row
   * never makes a sum look like zero (conservative).
   *
   * Known limitation: a percentage row (`percentageBase`) has its
   * `normUnitPrice` rewritten by the calculator, and the stored value comes
   * from the calculation over ALL variants. Under a variant filter that
   * removes the priced rows of a post, that stored value is stale: the
   * mirrored cost of the percentage row can be non-zero where the
   * calculator's (re-run on the variant) is zero, and the post's own price is
   * then not seen as in effect. Closing this would need stored totals or a
   * full re-run of the calculator, which this module must not do.
   */
  function visit(item: CostItem, depth: number): { result: CarbonLeafResult | CarbonContainerResult; cost: number } {
    visited.add(item.id);
    rows.push({ id: item.id, depth });
    const children = childrenOf.get(item.id) ?? [];

    // A chapter or post is always a container. Any other row is a leaf, except
    // a ROOT row with children: the calculator rolls every root row up. Below
    // a nested leaf the children are not summed and not visited.
    if (!isContainer(item.rowType) && !(depth === 0 && hasAnyChild.has(item.id))) {
      const result = item.rowType === 'regel'
        ? evaluateRegel(item, stages)
        : notApplicable(item, 'text-row', emptyTrace(item, null));
      results.set(item.id, result);
      leafRowIds.push(item.id);
      if (result.status === 'missing') missingIds.push(item.id);
      if (result.status === 'error') errorIds.push(item.id);
      if (result.status === 'covered' && result.trace.indicator !== null) {
        if (!indicators.includes(result.trace.indicator)) indicators.push(result.trace.indicator);
        if (result.trace.indicator === 'unrecognised') unrecognisedIndicator = true;
      }
      // calcRegel's amount (text rows have none); wrong-typed fields give NaN.
      const cost = item.rowType === 'regel' ? resourceCost(item) ?? NaN : 0;
      return { result, cost };
    }

    const acc = newAccumulator(stages);
    // Sum of the children's costs in child order, like the calculator's calcTotal.
    let childSum = 0;
    for (const child of children) {
      if (visited.has(child.id)) continue; // defensive; cycles are never reachable from a root
      const visitedChild = visit(child, depth + 1);
      add(acc, visitedChild.result, stages);
      childSum += visitedChild.cost;
    }

    // The calculator's `rollup` uses the row's own price exactly when it is
    // not a chapter and the SUM of its children's totals is 0 (children whose
    // costs cancel out included). A non-finite or malformed own total counts
    // as non-zero. A `carbon` field on a container is ignored; its stored
    // total and unit price are never read.
    const own = item.rowType === 'chapter' ? 0 : ownPriceTotal(item) ?? NaN;
    const ownPriceInEffect = item.rowType !== 'chapter' && childSum === 0 && own !== 0;
    // Deliberate: only flag when no applicable row is below. With applicable
    // rows below (e.g. a lump-sum post price over unpriced material rows that
    // carry factors) the carbon comes from those rows.
    const barePost = ownPriceInEffect && acc.coverage.applicable === 0;
    const base = { kind: 'container' as const, id: item.id, rowType: item.rowType, ownPriceInEffect, barePost };
    const result: CarbonContainerResult = barePost
      ? { ...base, status: 'missing', kgCO2e: null, perStage: null, partialKgCO2e: null, partialPerStage: null, coverage: coverage(1, 0, 1, 0) }
      : { ...base, ...aggregate(acc) };
    if (barePost) missingIds.push(item.id);
    results.set(item.id, result);
    return { result, cost: ownPriceInEffect ? own : childSum };
  }

  const totalAcc = newAccumulator(stages);
  for (const root of roots) {
    if (visited.has(root.id)) continue;
    add(totalAcc, visit(root, 0).result, stages);
  }
  const total = aggregate(totalAcc);

  // Every other scoped row gets an entry too: staart rows (never carbon) and
  // rows not reached from the roots (orphans, rows below a nested leaf, cycles).
  for (const item of unique) {
    if (results.has(item.id)) continue;
    if (isStagartRowType(item.rowType)) {
      results.set(item.id, notApplicable(item, 'staart-row', emptyTrace(item, null)));
    } else {
      results.set(item.id, { kind: 'excluded', id: item.id, rowType: item.rowType, status: 'excluded', reason: 'not-in-tree', kgCO2e: null, perStage: null, coverage: { ...ZERO } });
    }
  }

  const referenceArea = resolveReferenceArea(schedule);
  let perArea: CarbonPerArea | null = null;
  if (referenceArea && total.status === 'complete') {
    perArea = { status: 'complete', kgCO2ePerM2: total.kgCO2e / referenceArea.area, area: referenceArea };
  } else if (referenceArea && total.status === 'partial') {
    perArea = { status: 'partial', partialKgCO2ePerM2: total.partialKgCO2e / referenceArea.area, area: referenceArea };
  }

  return {
    total,
    items: results,
    rows,
    leafRowIds,
    missingIds,
    errorIds,
    duplicateIds,
    indicators,
    mixedIndicators: indicators.length > 1 || unrecognisedIndicator,
    stages,
    variantFilterApplied,
    activeBranchId: variantFilterApplied ? schedule.activeBranchId ?? null : null,
    referenceArea,
    perArea,
  };
}

/**
 * The same calculation with `branchId` as the active variant, for comparing
 * variants. `schedule` is not mutated. Like the cost side, the filter only
 * applies when variants are enabled (`branchesEnabled`).
 */
export function calculateCarbonForBranch(items: readonly CostItem[], schedule: CostSchedule, branchId: string, options?: CarbonOptions): CarbonResult {
  return calculateCarbon(items, { ...schedule, activeBranchId: branchId }, options);
}
