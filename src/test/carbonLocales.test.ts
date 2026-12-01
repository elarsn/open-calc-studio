// The `carbon` i18n namespace (UI-SPEC-KLIMAT.md section 8): en, sv and nl
// have exactly the same keys, every key of the specification exists, and the
// namespace is registered (sv is loaded lazily like the other languages).
import { afterAll, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import i18next, { changeLanguage } from '@/i18n/config';

const dir = join(process.cwd(), 'src', 'i18n', 'locales');
const load = (lang: string) => JSON.parse(readFileSync(join(dir, lang, 'carbon.json'), 'utf8')) as Record<string, unknown>;

function flatten(obj: Record<string, unknown>, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v as Record<string, unknown>, key, out);
    else out[key] = String(v);
  }
  return out;
}

/** Every key of the table in section 8. */
const SPEC_KEYS = [
  'columns.factor', 'columns.factorAbbr', 'columns.total', 'columns.totalAbbr', 'tooltips.factor', 'tooltips.total',
  'tag.missing', 'tag.partial', 'tag.error', 'tag.complete', 'tag.notApplicable',
  'cell.formula', 'cell.formulaConv', 'cell.missing', 'cell.partial', 'cell.partialBreakdown', 'cell.grandTotal', 'cell.open',
  'card.title', 'card.factor', 'card.factorPer', 'card.factorPlaceholder', 'card.conversion', 'card.conversionNote', 'card.conversionBuiltIn',
  'card.dataType', 'dataType.generic', 'dataType.specific', 'dataType.own', 'dataTypeHelp.generic', 'dataTypeHelp.specific', 'dataTypeHelp.own',
  'card.source', 'card.sourceVersion', 'card.sourceDate', 'card.indicator', 'card.indicatorUnset', 'card.more', 'card.sourceItemId', 'card.sourceUrl',
  'card.note', 'card.applied', 'card.remove', 'card.nextMissing', 'card.noneMissing', 'card.coverage', 'card.rowsToFix', 'card.labour', 'card.barePost',
  'warn.noSource', 'warn.zeroNoNote', 'warn.editedToOwn',
  'error.unitMismatch', 'error.staleConversion', 'error.previousConversion', 'error.invalidConversion', 'error.invalidFactor', 'error.generic',
  'summary.label', 'summary.coverage', 'summary.perArea', 'summary.empty', 'summary.allVariants', 'summary.aria', 'summary.ariaPartial',
  'unit.kg', 'unit.t', 'unit.perM2',
  'ribbon.toggle', 'ribbon.toggleOn', 'ribbon.toggleOff', 'ribbon.report', 'ribbon.reportTitle',
  'settings.title', 'settings.enable', 'settings.enableHelp', 'settings.area', 'settings.areaNone', 'settings.areaOption', 'settings.areaEmpty',
  'report.title', 'report.variant', 'report.active', 'report.scopeHeading', 'report.scope', 'scope.short',
  'report.summary', 'report.total', 'report.coverage', 'report.coverageLine', 'report.perArea', 'report.cost', 'report.chapters', 'report.variants',
  'report.factors', 'report.assumptions', 'report.gaps', 'report.notCounted', 'report.notCountedLine',
  'report.col.nr', 'report.col.description', 'report.col.quantity', 'report.col.unit', 'report.col.factor', 'report.col.per', 'report.col.conversion',
  'report.col.source', 'report.col.note', 'report.col.reason', 'report.col.code', 'report.col.chapter', 'report.col.cost', 'report.col.variant',
  'report.sourceMissing', 'report.reason.missing', 'report.reason.barePost', 'report.reason.unit',
  'report.assumption.own', 'report.assumption.zero', 'report.assumption.conversion', 'report.copy', 'report.copied', 'report.empty',
  'mobile.summary',
];

/**
 * Keys added after the specification: package A round 2 (the total-row tag
 * opens the report) and the integration round (card and settings texts for
 * package B, report texts for package C).
 */
const EXTRA_KEYS = [
  'cell.openReport',
  'error.ambiguousNumber', 'error.invalidLink', 'error.invalidDate', 'error.chooseUnit',
  'card.undoLabel', 'settings.areaAuto', 'settings.areaAutoNone',
  'report.loading', 'report.mixedIndicators', 'report.indicatorUnrecognised',
  'report.reason.invalid', 'report.reason.quantity', 'report.reason.nonFinite', 'report.reason.staleConversion', 'report.reason.stage',
  'report.col.kg', 'report.col.dataType', 'report.col.coverage', 'report.col.perM2', 'report.col.assumption', 'report.col.estimate',
  'report.outsideChapters', 'report.truncated',
];

const en = flatten(load('en'));
const sv = flatten(load('sv'));
const nl = flatten(load('nl'));

afterAll(async () => { await changeLanguage('en'); });

describe('carbon namespace', () => {
  it('en, sv and nl have exactly the same keys', () => {
    expect(Object.keys(sv).sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(nl).sort()).toEqual(Object.keys(en).sort());
  });

  it('every translation keeps the placeholders of the English text', () => {
    const placeholders = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
    for (const [lang, table] of [['sv', sv], ['nl', nl]] as const) {
      for (const [key, value] of Object.entries(en)) expect(placeholders(table[key]), `${lang}:${key}`).toEqual(placeholders(value));
    }
  });

  it('the Swedish scope text quotes "Saknas och fel" with ” like the rest of the file', () => {
    expect(sv['report.scope']).toContain('redovisas under ”Saknas och fel”.');
    expect(sv['report.scope']).not.toContain('"');
  });

  it('the integration-round texts', () => {
    expect(en['report.col.kg']).toBe('kg CO₂e');
    expect(sv['report.col.perM2']).toBe('kg CO₂e/m²');
    expect(sv['report.reason.invalid']).toBe('klimatdata går inte att läsa');
    expect(nl['report.truncated']).toBe('De eerste {{shown}} van {{total}} regels worden getoond. Afdrukken en Tabel kopiëren bevatten alle regels.');
    expect(en['report.mixedIndicators']).toBe('The factors use different indicators ({{list}}). The sum mixes them and should be read with care.');
    expect(sv['report.loading']).toBe('Läser in rapportspråket …');
    expect(nl['settings.areaAutoNone']).toBe('Automatisch (geen BVO gevonden)');
    // The truncation note names the buttons exactly as they are labelled.
    expect(en['report.truncated']).toContain(en['report.copy']);
    expect(sv['report.truncated']).toContain(sv['report.copy']);
    expect(nl['report.truncated']).toContain(nl['report.copy']);
  });

  it('every key of the specification exists, and nothing else', () => {
    expect(new Set(SPEC_KEYS).size).toBe(SPEC_KEYS.length);
    expect(Object.keys(en).sort()).toEqual([...SPEC_KEYS, ...EXTRA_KEYS].sort());
    for (const [lang, table] of [['en', en], ['sv', sv], ['nl', nl]] as const) {
      for (const key of [...SPEC_KEYS, ...EXTRA_KEYS]) expect(table[key], `${lang}:${key}`).toMatch(/\S/);
    }
  });

  it('every other locale is an English copy (falls back to English, keeps locale parity)', () => {
    for (const lang of readdirSync(dir).filter((l) => !['en', 'sv', 'nl'].includes(l))) {
      expect(flatten(load(lang)), lang).toEqual(en);
    }
  });

  it('CO₂e uses the subscript two, with non-breaking spaces in "kg CO₂e"', () => {
    for (const table of [en, sv, nl]) {
      for (const [key, value] of Object.entries(table)) {
        expect(value, key).not.toMatch(/CO2e/);
        expect(value, key).not.toMatch(/kg CO₂e/); // a plain space would break the line
      }
    }
    expect(en['unit.kg']).toBe('kg\u00a0CO₂e');
    expect(en['unit.t']).toBe('t\u00a0CO₂e');
  });

  it('"LCA" and "climate declaration" only in the two negated scope texts', () => {
    for (const table of [en, sv, nl]) {
      for (const [key, value] of Object.entries(table)) {
        if (key === 'report.scope' || key === 'scope.short') continue;
        expect(value, key).not.toMatch(/LCA|klimatdeklaration|climate declaration|MPG/i);
      }
    }
    expect(en['scope.short']).toMatch(/^Carbon estimate.*Not a certified LCA and not a climate declaration\.$/);
    expect(sv['scope.short']).toMatch(/Inte en certifierad LCA och inte en klimatdeklaration\.$/);
  });

  it('is registered: English and Dutch are bundled, Swedish loads on a language switch', async () => {
    expect(i18next.options.ns).toContain('carbon');
    await changeLanguage('en');
    expect(i18next.t('carbon:tag.partial')).toBe('partial');
    await changeLanguage('nl');
    expect(i18next.t('carbon:tag.partial')).toBe('deels');
    await changeLanguage('sv');
    expect(i18next.t('carbon:tag.partial')).toBe('delvis');
    expect(i18next.t('carbon:columns.factor')).toBe('Klimatfaktor');
    await changeLanguage('de');
    expect(i18next.t('carbon:tag.partial')).toBe('partial');
  });
});
