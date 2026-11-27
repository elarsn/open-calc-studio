// Quantity and cost mirrors of the calculator for the carbon calculation
// (Stadsverkstad fork). Pure functions: no React, no store, no i18n.
//
// These read only a row's own input fields, never its stored `total` or
// `unitPrice`. Input fields must be a number, null or undefined; any other
// type (a string such as "10" or "", a boolean, an array, an object) is a
// malformed row and is never coerced.
import type { CostItem } from '@/types/costModel';

/** The numeric input fields the calculator reads from a row. */
export type CarbonNumericFields = Pick<CostItem, 'quantity' | 'normQuantity' | 'normFactor' | 'laborPrice' | 'normUnitPrice' | 'materialPrice'>;

const NUMERIC_FIELDS = ['quantity', 'normQuantity', 'normFactor', 'laborPrice', 'normUnitPrice', 'materialPrice'] as const;

const isNumberOrAbsent = (v: unknown): v is number | null | undefined => v === null || v === undefined || typeof v === 'number';

/** True when every numeric input field is a number, null or undefined. */
export function hasValidNumericFields(item: Partial<CarbonNumericFields>): boolean {
  const record = item as Record<string, unknown>;
  return NUMERIC_FIELDS.every(key => isNumberOrAbsent(record[key]));
}

/**
 * Quantity of a resource row, on the same basis as the money in
 * `calcRegel` (services/calculation/calculator.ts):
 *  - labour price set, or no production norm: the row's quantity (aantal);
 *  - otherwise (norm > 0, no separate labour price): aantal × norm ÷ capacity
 *    (hoeveelheid).
 * Returns null when an input field has the wrong type or the result is not a
 * finite number; the caller must treat that as an error, never as a number.
 */
export function resourceQuantity(item: Partial<CarbonNumericFields>): number | null {
  const { quantity, normQuantity, normFactor, laborPrice } = item as Record<string, unknown>;
  if (![quantity, normQuantity, normFactor, laborPrice].every(isNumberOrAbsent)) return null;
  const qty = (quantity as number | null | undefined) ?? 0;
  const norm = (normQuantity as number | null | undefined) ?? 0;
  const cap = (normFactor as number | null | undefined) ?? 1;
  const lab = (laborPrice as number | null | undefined) ?? 0;
  const result = (lab > 0 || norm === 0) ? qty : qty * norm / (cap || 1);
  return Number.isFinite(result) ? result : null;
}

/**
 * Direct cost of a resource row, exactly as `calcRegel` computes it, from the
 * row's own fields. Null when an input field has the wrong type. May be
 * non-finite (the calculator would produce the same).
 */
export function resourceCost(item: Partial<CarbonNumericFields>): number | null {
  if (!hasValidNumericFields(item)) return null;
  const qty = item.quantity ?? 0;
  const norm = item.normQuantity ?? 0;
  const cap = item.normFactor ?? 1;
  const nup = item.normUnitPrice ?? 0;
  const lab = item.laborPrice ?? 0;
  return (lab > 0 || norm === 0) ? qty * (nup + lab) : (qty * norm / (cap || 1)) * nup;
}

/**
 * A row's own price total, as the calculator's `ownTotal`:
 * quantity × (normUnitPrice + materialPrice + laborPrice). Null when an input
 * field has the wrong type.
 */
export function ownPriceTotal(item: Partial<CarbonNumericFields>): number | null {
  if (!hasValidNumericFields(item)) return null;
  return (item.quantity ?? 0) * ((item.normUnitPrice ?? 0) + (item.materialPrice ?? 0) + (item.laborPrice ?? 0));
}
