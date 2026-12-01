// Number formatting for embodied carbon (Stadsverkstad fork), per
// docs/stadsverkstad/UI-SPEC-KLIMAT.md section 8.
//
// Uses the app's number locale (getNumberLocale), like the other formatters,
// but deliberately NOT formatNumber/formatDecimals: those turn 0 into an empty
// string, and an explicit carbon factor or result of 0 must be visible.
//
// One rule on top of the specification table: a value that is not zero is
// never printed as "0". When the regular rounding would give 0 (e.g. 0,3 kg in
// a whole-kg figure), one significant digit is shown instead. Only an exact
// 0 prints "0".
//
// Pure functions: no React, no store, no i18n. Units ("kg CO₂e", "t CO₂e")
// come from the `carbon` i18n namespace; `formatCarbonSummary` returns the key.
import { getNumberLocale } from './formatting';

const formatters = new Map<string, Intl.NumberFormat>();

function fmt(options: Intl.NumberFormatOptions, value: number): string {
  const locale = getNumberLocale();
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(`${locale}-u-nu-latn`, options);
    formatters.set(key, f);
  }
  // Some locales (sv, fi, nb, …) use U+2212 as minus sign; show a plain '-'
  // like the rest of the app (formatting.ts).
  return f.format(value).replace(/−/g, '-');
}

const isZero = (value: number) => value === 0; // also -0

/** One significant digit; for small non-zero values that would otherwise round to 0. */
const oneSignificant = (value: number) => fmt({ maximumSignificantDigits: 1 }, value);

/** Text for a value that is not a finite number. Never "0". */
const NOT_A_NUMBER = '';

/**
 * kg CO₂e in the grid and in tables: whole kg; under 1 kg (absolute) one
 * significant digit; exactly 0 is "0". Examples (sv): `4 032`, `0,3`, `0`.
 */
export function formatCarbonKg(kg: number): string {
  if (!Number.isFinite(kg)) return NOT_A_NUMBER;
  if (isZero(kg)) return '0';
  if (Math.abs(kg) < 1) return oneSignificant(kg);
  return fmt({ maximumFractionDigits: 0 }, kg);
}

/** Threshold from which a summary is written in tonnes. */
export const CARBON_TONNE_THRESHOLD_KG = 10_000;

export interface CarbonSummaryText {
  /** The number, without unit. */
  value: string;
  /** i18n key in the `carbon` namespace for the unit: 'unit.kg' or 'unit.t'. */
  unitKey: 'unit.kg' | 'unit.t';
}

/**
 * A summary figure (header block, mobile line, report summary): under
 * 10 000 kg whole kg (`9 870` kg CO₂e), from 10 000 kg tonnes: three
 * significant digits below 1 000 t (`12,5` t CO₂e, `248` t CO₂e), whole tonnes
 * from 1 000 t, never rounding away integer digits (`1 128` t CO₂e). The kg/t
 * switch is made on the rounded kg value, so 9 999,6 kg becomes `10` t, not
 * `10 000` kg.
 * Values under 1 kg follow formatCarbonKg (never a false 0).
 * Join value and unit with a non-breaking space: `${value}\u00a0${t(unitKey)}`.
 */
export function formatCarbonSummary(kg: number): CarbonSummaryText {
  if (!Number.isFinite(kg)) return { value: NOT_A_NUMBER, unitKey: 'unit.kg' };
  if (Math.abs(Math.round(kg)) >= CARBON_TONNE_THRESHOLD_KG) {
    const tonnes = kg / 1000;
    const value = Math.abs(tonnes) >= 1000
      ? fmt({ maximumFractionDigits: 0 }, tonnes)
      : fmt({ maximumSignificantDigits: 3 }, tonnes);
    return { value, unitKey: 'unit.t' };
  }
  return { value: formatCarbonKg(kg), unitKey: 'unit.kg' };
}

/**
 * A CO₂e factor in the grid: below 1 000 (absolute) at most three significant
 * digits, no trailing zeros; from 1 000 the whole number, never rounding away
 * integer digits. Exactly 0 is "0".
 * Examples (sv): `0,12`, `0,123`, `2,4`, `315`, `1 234`, `1 235` (1 234,6).
 */
export function formatCarbonFactor(factor: number): string {
  if (!Number.isFinite(factor)) return NOT_A_NUMBER;
  if (isZero(factor)) return '0';
  if (Math.abs(factor) >= 1000) return fmt({ maximumFractionDigits: 0 }, factor);
  return fmt({ maximumSignificantDigits: 3 }, factor);
}

/**
 * A CO₂e factor at full precision, for the formula tooltip (so the
 * multiplication shown reproduces the result): up to six significant digits,
 * no trailing zeros; from 1 000 000 the whole number. Exactly 0 is "0".
 * Examples (sv): `0,123456`, `1 234,56`, `2,4`.
 */
export function formatCarbonFactorPrecise(factor: number): string {
  if (!Number.isFinite(factor)) return NOT_A_NUMBER;
  if (isZero(factor)) return '0';
  if (Math.abs(factor) >= 1_000_000) return fmt({ maximumFractionDigits: 0 }, factor);
  return fmt({ maximumSignificantDigits: 6 }, factor);
}

/**
 * kg CO₂e per m²: one decimal under 100 (absolute), otherwise whole numbers;
 * exactly 0 is "0". Example (sv): `86,1`, `142`.
 */
export function formatCarbonPerArea(value: number): string {
  if (!Number.isFinite(value)) return NOT_A_NUMBER;
  if (isZero(value)) return '0';
  if (Math.abs(value) < 0.05) return oneSignificant(value);
  if (Math.abs(value) < 100) return fmt({ minimumFractionDigits: 1, maximumFractionDigits: 1 }, value);
  return fmt({ maximumFractionDigits: 0 }, value);
}

/**
 * A unit conversion (declared units per row unit): as entered, at most six
 * decimals, no trailing zeros. Example (sv): `2 400`, `0,001`.
 */
export function formatCarbonConversion(value: number): string {
  if (!Number.isFinite(value)) return NOT_A_NUMBER;
  if (isZero(value)) return '0';
  if (Math.abs(value) < 0.0000005) return oneSignificant(value);
  return fmt({ maximumFractionDigits: 6 }, value);
}

/**
 * A row quantity in a carbon formula (tooltip, card): two decimals like the
 * quantity column, but an exact 0 is "0" and a small non-zero value keeps one
 * significant digit. Example (sv): `14,00`.
 */
export function formatCarbonQuantity(value: number): string {
  if (!Number.isFinite(value)) return NOT_A_NUMBER;
  if (isZero(value)) return '0';
  if (Math.abs(value) < 0.005) return oneSignificant(value);
  return fmt({ minimumFractionDigits: 2, maximumFractionDigits: 2 }, value);
}
