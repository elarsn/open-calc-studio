// Shape check of an UNTRUSTED carbon assignment for the calculation
// (Stadsverkstad fork). Pure function: no React, no store, no i18n.
//
// `item.carbon` read from a project file is not validated on open, so it can
// be any JSON shape. This checks only what the calculation needs and never
// throws. It is deliberately looser than parseCarbonAssignment on provenance
// (an empty `source` is allowed; it is reported instead) and never writes to
// the object (library assignments are frozen).
import type { CostUnit } from '@/types/costModel';
import { CARBON_INDICATORS, type CarbonIndicator, type CarbonStage } from '@/types/carbonModel';
import { normaliseCarbonUnit, type CheckedConversion } from './carbonUnits';

/** Indicator of an assignment as reported: absent is 'unspecified', an unknown value 'unrecognised'. */
export type CarbonIndicatorLabel = CarbonIndicator | 'unspecified' | 'unrecognised';

/** What the calculation needs from a well-formed assignment. */
export interface CheckedAssignment {
  declaredUnit: CostUnit;
  conversion: CheckedConversion | null;
  /** Factor per requested stage; null = the stage has no factor (missing, not zero). */
  factors: Partial<Record<CarbonStage, number | null>>;
  /** True when `source` is not a non-empty string. Does not affect the number. */
  provenanceIncomplete: boolean;
  indicator: CarbonIndicatorLabel;
}

const hasOwn = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

/** Own property value, or undefined when the key is absent or only inherited. */
const own = (o: Record<string, unknown>, key: string): unknown => (hasOwn(o, key) ? o[key] : undefined);

/**
 * A plain data object: its prototype is Object.prototype or null. Arrays,
 * class instances, Dates, Maps and objects inheriting from another object are
 * not. Frozen plain objects are.
 */
export function isPlainRecord(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Check an untrusted assignment for the requested stages. Returns null when
 * the shape is unusable (the row is then in error `invalid-assignment`):
 * `carbon`, `factors` or a present `conversion` not a plain object;
 * `declaredUnit` not a recognised unit; `conversion` neither absent/null nor
 * `{ fromUnit: unit, factor: finite > 0 }`; or a requested stage whose factor
 * is present but not a finite number (strings such as "250" and null are not
 * coerced). Every field is read as an own property: inherited values do not
 * count. Factors of stages that were not requested are not inspected.
 */
export function checkCarbonAssignment(raw: unknown, stages: readonly CarbonStage[]): CheckedAssignment | null {
  try {
    if (!isPlainRecord(raw)) return null;
    const rawFactors = own(raw, 'factors');
    if (!isPlainRecord(rawFactors)) return null;

    const declaredUnit = normaliseCarbonUnit(own(raw, 'declaredUnit'));
    if (declaredUnit === null) return null;

    let conversion: CheckedConversion | null = null;
    const rawConversion = own(raw, 'conversion');
    if (rawConversion !== undefined && rawConversion !== null) {
      if (!isPlainRecord(rawConversion)) return null;
      const fromUnit = normaliseCarbonUnit(own(rawConversion, 'fromUnit'));
      const factor = own(rawConversion, 'factor');
      if (fromUnit === null || !isFiniteNumber(factor) || factor <= 0) return null;
      conversion = { fromUnit, factor };
    }

    const factors: Partial<Record<CarbonStage, number | null>> = {};
    for (const stage of stages) {
      const value = own(rawFactors, stage);
      if (value === undefined) { factors[stage] = null; continue; }
      if (!isFiniteNumber(value)) return null;
      factors[stage] = value;
    }

    const source = own(raw, 'source');
    const provenanceIncomplete = !(typeof source === 'string' && source.trim() !== '');
    const rawIndicator = own(raw, 'indicator');
    const indicator: CarbonIndicatorLabel = rawIndicator === undefined || rawIndicator === null
      ? 'unspecified'
      : (CARBON_INDICATORS as readonly unknown[]).includes(rawIndicator) ? rawIndicator as CarbonIndicator : 'unrecognised';

    return { declaredUnit, conversion, factors, provenanceIncomplete, indicator };
  } catch {
    // A hostile shape (e.g. a throwing getter or proxy) is just an invalid assignment.
    return null;
  }
}
