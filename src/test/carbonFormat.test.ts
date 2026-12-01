// Number formatting for embodied carbon (UI-SPEC-KLIMAT.md section 8).
import { afterEach, describe, expect, it } from 'vitest';
import { setNumberLocale } from '@/utils/formatting';
import {
  CARBON_TONNE_THRESHOLD_KG, formatCarbonConversion, formatCarbonFactor, formatCarbonKg,
  formatCarbonPerArea, formatCarbonQuantity, formatCarbonSummary, formatCarbonFactorPrecise,
} from '@/utils/carbonFormat';

/** Group separators differ per ICU build (U+00A0 or U+202F); compare with a plain space. */
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

afterEach(() => setNumberLocale(null)); // back to the default (nl-NL), as in other tests

describe('carbonFormat, Swedish number locale', () => {
  const sv = () => setNumberLocale('sv');

  it('kg in grid and tables: whole kg, one significant digit under 1 kg, exact 0 is "0"', () => {
    sv();
    expect(plain(formatCarbonKg(4032))).toBe('4 032');
    expect(plain(formatCarbonKg(4031.6))).toBe('4 032');
    expect(formatCarbonKg(0.3)).toBe('0,3');
    expect(formatCarbonKg(0.34)).toBe('0,3');
    expect(formatCarbonKg(0.004)).toBe('0,004');
    expect(formatCarbonKg(0)).toBe('0');
    expect(formatCarbonKg(-0)).toBe('0');
    expect(formatCarbonKg(1)).toBe('1');
  });

  it('negative values use a plain minus and the same rules', () => {
    sv();
    expect(plain(formatCarbonKg(-4032))).toBe('-4 032');
    expect(formatCarbonKg(-0.3)).toBe('-0,3');
    expect(formatCarbonFactor(-0.12)).toBe('-0,12');
    expect(plain(formatCarbonSummary(-12480).value)).toBe('-12,5');
    expect(formatCarbonSummary(-12480).unitKey).toBe('unit.t');
  });

  it('a non-zero value is never printed as 0', () => {
    sv();
    for (const v of [0.4, 1e-7, -1e-7]) expect(formatCarbonKg(v)).not.toBe('0');
    expect(formatCarbonPerArea(0.01)).not.toMatch(/^0(,0)?$/);
    expect(formatCarbonConversion(1e-9)).not.toBe('0');
    expect(formatCarbonQuantity(0.001)).not.toMatch(/^0(,00)?$/);
  });

  it('summary under 10 000 kg: whole kg', () => {
    sv();
    expect(formatCarbonSummary(9870)).toEqual({ value: expect.any(String), unitKey: 'unit.kg' });
    expect(plain(formatCarbonSummary(9870).value)).toBe('9 870');
    expect(formatCarbonSummary(0).value).toBe('0');
    expect(formatCarbonSummary(0.3).value).toBe('0,3');
  });

  it('summary from 10 000 kg: tonnes, three significant digits below 1 000 t', () => {
    sv();
    expect(CARBON_TONNE_THRESHOLD_KG).toBe(10000);
    expect(formatCarbonSummary(10000)).toEqual({ value: '10', unitKey: 'unit.t' });
    expect(formatCarbonSummary(12480)).toEqual({ value: '12,5', unitKey: 'unit.t' });
    expect(formatCarbonSummary(248000)).toEqual({ value: '248', unitKey: 'unit.t' });
    expect(formatCarbonSummary(999_400)).toEqual({ value: '999', unitKey: 'unit.t' });
  });

  it('summary from 1 000 t: whole tonnes, integer digits never rounded away', () => {
    sv();
    expect(plain(formatCarbonSummary(999_600).value)).toBe('1 000');
    expect(plain(formatCarbonSummary(1_000_000).value)).toBe('1 000');
    expect(plain(formatCarbonSummary(1_128_400).value)).toBe('1 128');
    expect(plain(formatCarbonSummary(1_234_567).value)).toBe('1 235');
    expect(plain(formatCarbonSummary(12_345_600).value)).toBe('12 346');
    expect(plain(formatCarbonSummary(-1_128_400).value)).toBe('-1 128');
    expect(formatCarbonSummary(12_345_600).unitKey).toBe('unit.t');
    setNumberLocale('en');
    expect(formatCarbonSummary(1_128_400).value).toBe('1,128');
    expect(formatCarbonSummary(999_400).value).toBe('999');
    sv();
    // The switch is on the rounded kg value.
    expect(formatCarbonSummary(9999.4).unitKey).toBe('unit.kg');
    expect(formatCarbonSummary(9999.6)).toEqual({ value: '10', unitKey: 'unit.t' });
  });

  it('factor: at most three significant digits, no trailing zeros, explicit 0', () => {
    sv();
    expect(formatCarbonFactor(0.12)).toBe('0,12');
    expect(formatCarbonFactor(2.4)).toBe('2,4');
    expect(formatCarbonFactor(2.40)).toBe('2,4');
    expect(formatCarbonFactor(315)).toBe('315');
    expect(formatCarbonFactor(0.12345)).toBe('0,123');
    expect(plain(formatCarbonFactor(2400))).toBe('2 400');
    expect(formatCarbonFactor(0)).toBe('0');
  });

  it('factor from 1 000: the whole number, integer digits never rounded away', () => {
    sv();
    expect(plain(formatCarbonFactor(1234))).toBe('1 234');
    expect(plain(formatCarbonFactor(1234.6))).toBe('1 235');
    expect(plain(formatCarbonFactor(1000))).toBe('1 000');
    expect(plain(formatCarbonFactor(-1234.4))).toBe('-1 234');
    expect(formatCarbonFactor(999.4)).toBe('999');
    expect(formatCarbonFactor(315.4)).toBe('315');
    expect(plain(formatCarbonFactor(123456789))).toBe('123 456 789');
  });

  it('precise factor (formula tooltip): up to six significant digits, no trailing zeros', () => {
    sv();
    expect(formatCarbonFactorPrecise(0.123456)).toBe('0,123456');
    expect(formatCarbonFactorPrecise(0.1234567)).toBe('0,123457');
    expect(formatCarbonFactorPrecise(2.4)).toBe('2,4');
    expect(plain(formatCarbonFactorPrecise(1234.56))).toBe('1 234,56');
    expect(plain(formatCarbonFactorPrecise(2400))).toBe('2 400');
    expect(plain(formatCarbonFactorPrecise(12345678))).toBe('12 345 678');
    expect(formatCarbonFactorPrecise(0)).toBe('0');
    expect(formatCarbonFactorPrecise(-0.5)).toBe('-0,5');
    expect(formatCarbonFactorPrecise(NaN)).toBe('');
  });

  it('kg CO₂e/m²: one decimal under 100, else whole numbers', () => {
    sv();
    expect(formatCarbonPerArea(86.1)).toBe('86,1');
    expect(formatCarbonPerArea(86.14)).toBe('86,1');
    expect(formatCarbonPerArea(5)).toBe('5,0');
    expect(formatCarbonPerArea(142.4)).toBe('142');
    expect(formatCarbonPerArea(0)).toBe('0');
  });

  it('conversion: as entered, at most six decimals', () => {
    sv();
    expect(plain(formatCarbonConversion(2400))).toBe('2 400');
    expect(formatCarbonConversion(0.001)).toBe('0,001');
    expect(formatCarbonConversion(1.23456789)).toBe('1,234568');
  });

  it('quantity in a formula: two decimals, explicit 0', () => {
    sv();
    expect(formatCarbonQuantity(14)).toBe('14,00');
    expect(formatCarbonQuantity(0)).toBe('0');
  });

  it('non-finite input is empty, never "0"', () => {
    for (const f of [formatCarbonKg, formatCarbonFactor, formatCarbonPerArea, formatCarbonConversion, formatCarbonQuantity]) {
      expect(f(NaN)).toBe('');
      expect(f(Infinity)).toBe('');
    }
    expect(formatCarbonSummary(NaN).value).toBe('');
  });
});

describe('carbonFormat, English number locale', () => {
  it('uses the English separators', () => {
    setNumberLocale('en');
    expect(formatCarbonKg(4032)).toBe('4,032');
    expect(formatCarbonKg(0.3)).toBe('0.3');
    expect(formatCarbonKg(0)).toBe('0');
    expect(formatCarbonKg(-4032)).toBe('-4,032');
    expect(formatCarbonSummary(12480)).toEqual({ value: '12.5', unitKey: 'unit.t' });
    expect(formatCarbonSummary(9870)).toEqual({ value: '9,870', unitKey: 'unit.kg' });
    expect(formatCarbonFactor(0.12)).toBe('0.12');
    expect(formatCarbonFactor(2400)).toBe('2,400');
    expect(formatCarbonPerArea(86.1)).toBe('86.1');
    expect(formatCarbonConversion(2400)).toBe('2,400');
    expect(formatCarbonQuantity(14)).toBe('14.00');
  });
});
