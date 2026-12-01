// Unit routes from a cost row's unit to the declared unit of its carbon
// factors (Stadsverkstad fork). Pure functions: no React, no store, no i18n.
//
// No unit is ever guessed. A route exists only when the units are the same,
// when they form one of the exact built-in pairs (kg/ton, m/km), or when the
// assignment carries an explicit conversion that starts from the row's
// current unit.
import type { CostUnit } from '@/types/costModel';
import { parseCarbonUnit } from './carbonAssignment';

/** How a row quantity was turned into a quantity in the declared unit. */
export type CarbonConversionRoute =
  /** Row unit equals the declared unit; the quantity is used as it is. */
  | { route: 'none'; fromUnit: CostUnit; toUnit: CostUnit; factor: 1 }
  /** Exact built-in pair (kg/ton, m/km). `factor` = declared units per 1 row unit. */
  | { route: 'built-in'; fromUnit: CostUnit; toUnit: CostUnit; factor: number }
  /** The assignment's explicit conversion. `factor` = declared units per 1 row unit. */
  | { route: 'explicit'; fromUnit: CostUnit; toUnit: CostUnit; factor: number };

/** Why no route exists. */
export type CarbonUnitError =
  /** A conversion is stored, but it starts from another unit than the row has now. */
  | 'stale-conversion'
  /** No conversion is stored and the units are not the same or a built-in pair. */
  | 'unit-mismatch';

export type CarbonUnitResolution =
  | { ok: true; route: CarbonConversionRoute }
  | { ok: false; error: CarbonUnitError };

/** A conversion whose shape has already been checked. */
export interface CheckedConversion {
  fromUnit: CostUnit;
  factor: number;
}

/**
 * Built-in pairs, exact by definition. `bigger` is 1000 × `smaller`.
 * Deliberately no time units, areas or volumes.
 */
const BUILT_IN_PAIRS: ReadonlyArray<{ smaller: CostUnit; bigger: CostUnit }> = [
  { smaller: 'kg', bigger: 'ton' },
  { smaller: 'm', bigger: 'km' },
];

/**
 * Normalise a spelling of a unit to a CostUnit ('m3' -> 'm³'), or null when
 * it is not a unit carbon can be declared per (including '%' and 'pm').
 * This only maps alternative spellings of the same unit; it never guesses.
 */
export function normaliseCarbonUnit(raw: unknown): CostUnit | null {
  try { return parseCarbonUnit(raw); } catch { return null; }
}

/**
 * Find the route from the row's unit to the declared unit, in this order:
 * same unit; built-in exact pair (wins over a stored conversion); explicit
 * conversion from the row's unit; otherwise an error.
 */
export function resolveCarbonUnitRoute(
  rowUnit: unknown,
  declaredUnit: CostUnit,
  conversion: CheckedConversion | null,
): CarbonUnitResolution {
  const from = normaliseCarbonUnit(rowUnit);
  if (from !== null && from === declaredUnit) {
    return { ok: true, route: { route: 'none', fromUnit: from, toUnit: declaredUnit, factor: 1 } };
  }
  if (from !== null) {
    for (const pair of BUILT_IN_PAIRS) {
      if (from === pair.smaller && declaredUnit === pair.bigger) {
        return { ok: true, route: { route: 'built-in', fromUnit: from, toUnit: declaredUnit, factor: 1 / 1000 } };
      }
      if (from === pair.bigger && declaredUnit === pair.smaller) {
        return { ok: true, route: { route: 'built-in', fromUnit: from, toUnit: declaredUnit, factor: 1000 } };
      }
    }
  }
  if (conversion) {
    if (from !== null && conversion.fromUnit === from) {
      return { ok: true, route: { route: 'explicit', fromUnit: from, toUnit: declaredUnit, factor: conversion.factor } };
    }
    return { ok: false, error: 'stale-conversion' };
  }
  return { ok: false, error: 'unit-mismatch' };
}

/**
 * Quantity in the declared unit. Built-in pairs that go to the bigger unit
 * divide by 1000 instead of multiplying by 0.001, so 5000 kg is exactly 5 ton.
 */
export function toDeclaredQuantity(quantity: number, route: CarbonConversionRoute): number {
  switch (route.route) {
    case 'none': return quantity;
    case 'built-in': return route.factor < 1 ? quantity / 1000 : quantity * 1000;
    case 'explicit': return quantity * route.factor;
  }
}
