// Validation and copying of embodied carbon assignments (Stadsverkstad fork).
// Pure functions: no React, no store, no i18n.
//
// Library JSON is validated here (parseLibraryJson calls parseCarbonAssignment).
// `carbon` read from a project file (.ifcCalc) or written through other paths
// (e.g. MCP) is NOT validated on open: consumers such as the calculation module
// must not trust its shape.
import type { CostUnit, ResourceLibraryItem } from '@/types/costModel';
import {
  CARBON_DATA_TYPES, CARBON_INDICATORS, CARBON_STAGES,
  type CarbonAssignment, type CarbonDataType, type CarbonIndicator, type CarbonStage, type CarbonUnitConversion,
} from '@/types/carbonModel';

/**
 * Units a carbon factor may be declared per, keyed by accepted spelling
 * (lower case). `%` and `pm` are not physical units and are not accepted.
 */
const CARBON_UNITS: Record<string, CostUnit> = {
  st: 'st', stuk: 'st',
  m: 'm', m1: 'm',
  'm²': 'm²', m2: 'm²',
  'm³': 'm³', m3: 'm³',
  kg: 'kg', ton: 'ton', uur: 'uur',
  dgn: 'dgn', dag: 'dgn',
  km: 'km', keer: 'keer', ls: 'ls', week: 'week', mnd: 'mnd', post: 'post',
};

/** Strict unit parser for carbon data: never guesses a unit, throws on anything unknown. */
export function parseCarbonUnit(raw: unknown): CostUnit {
  if (typeof raw !== 'string') throw Error('Carbon unit must be a string.');
  const key = raw.trim().toLowerCase();
  const unit = Object.prototype.hasOwnProperty.call(CARBON_UNITS, key) ? CARBON_UNITS[key] : undefined;
  if (!unit) throw Error(`Unknown carbon unit: "${raw}".`);
  return unit;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Optional string field: null and undefined both mean absent. */
function optionalString(r: Record<string, unknown>, key: string, field = key): string | undefined {
  const v = r[key];
  if (v == null) return undefined;
  if (typeof v !== 'string') throw Error(`Carbon field "${field}" must be a string.`);
  return v;
}

function parseUnitField(raw: unknown, field: string): CostUnit {
  try { return parseCarbonUnit(raw); } catch (e) { throw Error(`Carbon field "${field}": ${e instanceof Error ? e.message : String(e)}`); }
}

/** True for exactly YYYY-MM-DD that is a real calendar date. */
function isIsoCalendarDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

function isHttpUrl(v: string): boolean {
  try { const url = new URL(v); return url.protocol === 'http:' || url.protocol === 'https:'; } catch { return false; }
}

function parseConversion(raw: unknown, declaredUnit: CostUnit): CarbonUnitConversion {
  if (!isPlainObject(raw)) throw Error('Carbon field "conversion" must be an object or null.');
  const fromUnit = parseUnitField(raw.fromUnit, 'conversion.fromUnit');
  if (fromUnit === declaredUnit) throw Error(`Carbon field "conversion.fromUnit" equals "declaredUnit" (${declaredUnit}); a conversion between identical units is meaningless.`);
  if (!isFiniteNumber(raw.factor) || raw.factor <= 0) throw Error('Carbon field "conversion.factor" must be a finite number greater than 0.');
  const note = optionalString(raw, 'note', 'conversion.note');
  return { fromUnit, factor: raw.factor, ...(note !== undefined ? { note } : {}) };
}

/**
 * Validate untrusted input and return a clean CarbonAssignment with only known
 * keys. Absent (or null) optional keys are omitted. Throws an Error naming the field.
 */
export function parseCarbonAssignment(raw: unknown): CarbonAssignment {
  if (!isPlainObject(raw)) throw Error('Carbon data must be an object.');

  if (!isPlainObject(raw.factors)) throw Error('Carbon field "factors" must be an object.');
  const entries = Object.entries(raw.factors);
  if (entries.length === 0) throw Error('Carbon field "factors" needs at least one stage.');
  const factors: Partial<Record<CarbonStage, number>> = {};
  for (const [stage, value] of entries) {
    if (!(CARBON_STAGES as readonly string[]).includes(stage)) throw Error(`Carbon field "factors": unknown stage "${stage}".`);
    if (!isFiniteNumber(value)) throw Error(`Carbon field "factors.${stage}" must be a finite number.`);
    factors[stage as CarbonStage] = value;
  }

  const declaredUnit = parseUnitField(raw.declaredUnit, 'declaredUnit');
  const conversion = raw.conversion === undefined ? undefined : raw.conversion === null ? null : parseConversion(raw.conversion, declaredUnit);

  if (!(CARBON_DATA_TYPES as readonly unknown[]).includes(raw.dataType)) throw Error(`Carbon field "dataType" must be one of ${CARBON_DATA_TYPES.join(', ')}.`);
  const dataType = raw.dataType as CarbonDataType;

  if (typeof raw.source !== 'string' || raw.source.trim() === '') throw Error('Carbon field "source" must be a non-empty string.');
  const source = raw.source.trim();
  if (typeof raw.sourceVersion !== 'string') throw Error('Carbon field "sourceVersion" must be a string.');
  if (raw.sourceDate !== null && (typeof raw.sourceDate !== 'string' || !isIsoCalendarDate(raw.sourceDate))) {
    throw Error('Carbon field "sourceDate" must be null or a real calendar date as YYYY-MM-DD.');
  }

  const sourceItemId = optionalString(raw, 'sourceItemId');
  const sourceUrl = optionalString(raw, 'sourceUrl');
  if (sourceUrl !== undefined && !isHttpUrl(sourceUrl)) throw Error('Carbon field "sourceUrl" must be an http or https URL.');
  const catalogueId = optionalString(raw, 'catalogueId');
  const libraryItemId = optionalString(raw, 'libraryItemId');
  const catalogueVersion = optionalString(raw, 'catalogueVersion');
  const note = optionalString(raw, 'note');
  const appliedAt = optionalString(raw, 'appliedAt');
  if (appliedAt !== undefined && Number.isNaN(Date.parse(appliedAt))) throw Error('Carbon field "appliedAt" must be an ISO date-time.');
  if (raw.indicator != null && !(CARBON_INDICATORS as readonly unknown[]).includes(raw.indicator)) {
    throw Error(`Carbon field "indicator" must be one of ${CARBON_INDICATORS.join(', ')}.`);
  }
  const indicator = (raw.indicator ?? undefined) as CarbonIndicator | undefined;
  if (raw.locked != null && typeof raw.locked !== 'boolean') throw Error('Carbon field "locked" must be a boolean.');
  const locked = (raw.locked ?? undefined) as boolean | undefined;

  return {
    factors,
    declaredUnit,
    ...(conversion !== undefined ? { conversion } : {}),
    dataType,
    source,
    sourceVersion: raw.sourceVersion,
    sourceDate: raw.sourceDate as string | null,
    ...(sourceItemId !== undefined ? { sourceItemId } : {}),
    ...(sourceUrl !== undefined ? { sourceUrl } : {}),
    ...(catalogueId !== undefined ? { catalogueId } : {}),
    ...(libraryItemId !== undefined ? { libraryItemId } : {}),
    ...(catalogueVersion !== undefined ? { catalogueVersion } : {}),
    ...(indicator !== undefined ? { indicator } : {}),
    ...(note !== undefined ? { note } : {}),
    ...(appliedAt !== undefined ? { appliedAt } : {}),
    ...(locked !== undefined ? { locked } : {}),
  };
}

/**
 * The carbon snapshot a row takes from a library article (like
 * capturePriceOrigin for prices): a deep, unfrozen copy, so the row is
 * self-contained. It always starts unlocked. The link fields come from the
 * article itself (its id always; its catalogue ID and version when it has
 * them); `sourceItemId` stays as the source gave it. Undefined when the
 * article has no carbon.
 */
export function carbonFromLibraryItem(article: ResourceLibraryItem, appliedAt: string): CarbonAssignment | undefined {
  if (!article.carbon) return undefined;
  const copy = structuredClone(article.carbon);
  const catalogueId = article.catalogueId ?? copy.catalogueId;
  const catalogueVersion = article.catalogueVersion ?? copy.catalogueVersion;
  delete copy.catalogueId;
  delete copy.catalogueVersion;
  return {
    ...copy,
    ...(catalogueId !== undefined ? { catalogueId } : {}),
    libraryItemId: article.id,
    ...(catalogueVersion !== undefined ? { catalogueVersion } : {}),
    appliedAt,
    locked: false,
  };
}
