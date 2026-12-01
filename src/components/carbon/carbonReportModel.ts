// Data of the carbon estimate report (Stadsverkstad fork), per
// docs/stadsverkstad/UI-SPEC-KLIMAT.md sections 5 and 6.
//
// Pure functions: no React, no store, no clock. The caller passes the
// translate function (namespace `carbon`, in the report language), the unit
// and money formatters and the date text. Every display string of the dialog,
// the printout and the copied table comes from here, so the three cannot
// disagree.
//
// `item.carbon` comes from a project file that is not validated on open: every
// provenance field is read defensively and only strings are shown. A missing
// factor is never a number, and an incomplete sum always carries its tag.
//
// The result is a carbon estimate for early design stages (A1-A3 only).
import type { CostItem, CostSchedule } from '@/types/costModel';
import { CARBON_DATA_TYPES, type CarbonStage } from '@/types/carbonModel';
import {
  calculateCarbonForBranch,
  type CarbonAggregate,
  type CarbonErrorCode,
  type CarbonItemResult,
  type CarbonLeafMissingReason,
  type CarbonLeafResult,
  type CarbonResult,
} from '@/services/carbon/carbonCalculation';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import {
  formatCarbonConversion,
  formatCarbonFactor,
  formatCarbonKg,
  formatCarbonPerArea,
  formatCarbonQuantity,
  formatCarbonSummary,
} from '@/utils/carbonFormat';

// ── Inputs ───────────────────────────────────────────────────────────────────

/** Translate in the `carbon` namespace (report language). */
export type CarbonReportT = (key: string, params?: Record<string, unknown>) => string;

export interface CarbonReportFormatters {
  t: CarbonReportT;
  /** Unit code as shown in the report language (st, m², …); unknown codes unchanged. */
  unit: (code: string | null | undefined) => string;
  /** An amount of money with currency; 0 is shown, never empty. */
  money: (value: number) => string;
  /** The report date, already formatted. */
  date: string;
}

// ── Output ───────────────────────────────────────────────────────────────────

export type CarbonReportTagKind = 'partial' | 'missing' | 'error';

/** A carbon figure: an optional state word, then the number ('' = none). Never a bare partial number. */
export interface CarbonReportFigure {
  tag: CarbonReportTagKind | null;
  value: string;
}

/** Id of the "Rows outside chapters" row in `chapters` (not a row id). */
export const OUTSIDE_CHAPTERS_ID = '__outside-chapters__';

export interface CarbonReportChapterRow {
  id: string;
  code: string;
  name: string;
  cost: string;
  carbon: CarbonReportFigure;
  coverage: string;
}

export interface CarbonReportFactorRow {
  id: string;
  nr: string;
  description: string;
  quantity: string;
  unit: string;
  factor: string;
  per: string;
  conversion: string;
  kg: string;
  dataType: string;
  /** Source, version, date; "source missing" when the source is empty. */
  source: string;
  /** Only an http(s) link; anything else is null (and never a link). */
  sourceUrl: string | null;
  note: string;
}

export interface CarbonReportAssumptionRow {
  id: string;
  nr: string;
  description: string;
  assumption: string;
  basis: string;
}

export interface CarbonReportGapRow {
  id: string;
  nr: string;
  description: string;
  reason: string;
}

export interface CarbonReportVariantRow {
  branchId: string;
  name: string;
  active: boolean;
  cost: string;
  carbon: CarbonReportFigure;
  coverage: string;
  perArea: CarbonReportFigure;
}

export interface CarbonReportModel {
  title: string;
  /** Project name · project number · variant · date (empty parts left out). */
  headerLine: string;
  header: { projectName: string; projectNumber: string; variant: string; date: string };
  scopeHeading: string;
  scope: string;
  /** True when no row has a usable factor yet. */
  empty: boolean;
  emptyText: string;
  summary: {
    total: CarbonReportFigure & { unit: string };
    coverageLine: string;
    perArea: { label: string; figure: CarbonReportFigure; unit: string } | null;
    cost: string;
  };
  chapters: CarbonReportChapterRow[];
  factors: CarbonReportFactorRow[];
  assumptions: CarbonReportAssumptionRow[];
  gaps: CarbonReportGapRow[];
  notCountedCount: number;
  notCountedLine: string;
  /** Shown when the covered rows use more than one indicator; null otherwise. */
  mixedIndicatorNotice: string | null;
  /** Null when variants are off. */
  variants: CarbonReportVariantRow[] | null;
  labels: CarbonReportLabels;
}

export interface CarbonReportLabels {
  tag: Record<CarbonReportTagKind, string>;
  summary: string; total: string; coverage: string; cost: string;
  chapters: string; variants: string; factors: string; assumptions: string; gaps: string; notCounted: string;
  active: string;
  col: {
    nr: string; description: string; quantity: string; unit: string; factor: string; per: string;
    conversion: string; kg: string; dataType: string; source: string; note: string; reason: string;
    code: string; chapter: string; cost: string; variant: string; coverage: string; perArea: string;
    assumption: string; estimate: string;
  };
}

// ── Defensive readers ────────────────────────────────────────────────────────

/** The value when it is a string, else ''. Never "[object Object]". */
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** An own property of an untrusted object, or undefined. Never throws. */
function field(obj: unknown, key: string): unknown {
  try {
    if (typeof obj !== 'object' || obj === null) return undefined;
    return Object.prototype.hasOwnProperty.call(obj, key) ? (obj as Record<string, unknown>)[key] : undefined;
  } catch {
    return undefined;
  }
}

/** An http(s) URL, or null. Anything else (javascript:, data:, relative, …) is not a link. */
export function safeHttpUrl(v: unknown): string | null {
  const s = str(v).trim();
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? s : null;
  } catch {
    return null;
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Sum of the factors of the calculated stages, or null when any is absent. */
function factorSum(trace: CarbonLeafResult['trace'], stages: readonly CarbonStage[]): number | null {
  if (stages.length === 0) return null;
  let sum = 0;
  for (const stage of stages) {
    const f = trace.factors[stage];
    if (typeof f !== 'number') return null;
    sum += f;
  }
  return sum;
}

/** A sum that is not a finite number (overflow): an error, never an empty "complete" cell. */
const NON_FINITE: CarbonReportFigure = Object.freeze({ tag: 'error', value: '' }) as CarbonReportFigure;

/** A container or estimate value as a figure. Partial always carries its tag. */
export function aggregateFigure(a: CarbonAggregate, format: (kg: number) => string = formatCarbonKg): CarbonReportFigure {
  switch (a.status) {
    case 'complete': return Number.isFinite(a.kgCO2e) ? { tag: null, value: format(a.kgCO2e) } : { ...NON_FINITE };
    case 'partial': return Number.isFinite(a.partialKgCO2e) ? { tag: 'partial', value: format(a.partialKgCO2e) } : { ...NON_FINITE };
    case 'missing': {
      const allErrors = a.coverage.errors > 0 && a.coverage.missing === 0;
      return { tag: allErrors ? 'error' : 'missing', value: '' };
    }
    default: return { tag: null, value: '' };
  }
}

function perAreaFigure(result: CarbonResult): CarbonReportFigure {
  const p = result.perArea;
  if (!p) return { tag: null, value: '' };
  const value = p.status === 'complete' ? p.kgCO2ePerM2 : p.partialKgCO2ePerM2;
  if (!Number.isFinite(value)) return { ...NON_FINITE };
  return { tag: p.status === 'complete' ? null : 'partial', value: formatCarbonPerArea(value) };
}

/** The estimate total excluding VAT, as the workspace header shows it ("Estimate · excl. VAT"). */
export function estimateExclVat(items: readonly CostItem[], schedule: CostSchedule): number {
  const calculated = variantCalculatedItems(items as CostItem[], schedule);
  const breakdown = getStaartBreakdown(calculated);
  return breakdown.aanneemsom + breakdown.afronding;
}

// ── Variants (section 6) ─────────────────────────────────────────────────────

export interface CarbonVariantData {
  branchId: string;
  name: string;
  active: boolean;
  /** Estimate excl. VAT over the rows of this variant (variantCalculatedItems). */
  costExclVat: number;
  /** Carbon over the same rows (calculateCarbonForBranch). */
  carbon: CarbonResult;
}

/** Id of the app's root branch (costScheduleSlice creates it); left out of a child's path. */
const MAIN_BRANCH_ID = 'main';

/**
 * A variant's name as the path of branch names through every ancestor that
 * can be resolved ("Option set 1 / Option A"). Only the app's root branch
 * (`main`) is left out of a child's path; a second root or a set whose own
 * parent is missing keeps its name. `main` on its own keeps its name. Names
 * that are not strings fall back to the id. Cycles are cut.
 */
export function variantPathName(branchId: string, branches: ReadonlyArray<{ id: unknown; name?: unknown; parentId?: unknown }>): string {
  const byId = new Map<string, { id: unknown; name?: unknown; parentId?: unknown }>();
  for (const b of branches) if (b && typeof b.id === 'string' && !byId.has(b.id)) byId.set(b.id, b);
  const label = (id: string) => str(byId.get(id)?.name).trim() || id;
  if (!byId.has(branchId)) return branchId;
  const names: string[] = [];
  const seen = new Set<string>();
  let id: string | null = branchId;
  while (id !== null && byId.has(id) && !seen.has(id)) {
    seen.add(id);
    if (id !== MAIN_BRANCH_ID || id === branchId) names.unshift(label(id));
    const parent: unknown = byId.get(id)!.parentId;
    id = typeof parent === 'string' ? parent : null;
  }
  return names.join(' / ');
}

/**
 * One entry per variant, or null when variants are off. Cost and carbon are
 * both filtered by `variantItems` with the same `activeBranchId`, so they
 * cover the same rows. The active variant is calculated last, so the shared
 * cost cache of `variantCalculatedItems` ends on the grid's own selection.
 */
export function computeCarbonVariants(items: readonly CostItem[], schedule: CostSchedule): CarbonVariantData[] | null {
  if (!schedule.branchesEnabled) return null;
  const all = Array.isArray(schedule.branches) ? schedule.branches.filter((b) => b && typeof b.id === 'string') : [];
  const branches = all.filter((b, i) => all.findIndex((o) => o.id === b.id) === i);
  if (branches.length === 0) return null;
  const order = [...branches.filter((b) => b.id !== schedule.activeBranchId), ...branches.filter((b) => b.id === schedule.activeBranchId)];
  const byId = new Map<string, CarbonVariantData>();
  for (const b of order) {
    const scope: CostSchedule = { ...schedule, activeBranchId: b.id };
    byId.set(b.id, {
      branchId: b.id,
      name: variantPathName(b.id, all),
      active: b.id === schedule.activeBranchId,
      costExclVat: estimateExclVat(items, scope),
      carbon: calculateCarbonForBranch(items, schedule, b.id),
    });
  }
  return branches.map((b) => byId.get(b.id)!);
}

function variantRows(data: CarbonVariantData[], f: CarbonReportFormatters): CarbonReportVariantRow[] {
  return data.map((v) => ({
    branchId: v.branchId,
    name: v.name,
    active: v.active,
    cost: f.money(v.costExclVat),
    carbon: aggregateFigure(v.carbon.total),
    // '' when nothing in the variant is applicable, as its kg cell.
    coverage: v.carbon.total.coverage.applicable === 0
      ? ''
      : f.t('summary.coverage', { covered: v.carbon.total.coverage.covered, applicable: v.carbon.total.coverage.applicable }),
    perArea: perAreaFigure(v.carbon),
  }));
}

// ── The report ───────────────────────────────────────────────────────────────

function labels(t: CarbonReportT): CarbonReportLabels {
  return {
    tag: { partial: t('tag.partial'), missing: t('tag.missing'), error: t('tag.error') },
    summary: t('report.summary'),
    total: t('report.total'),
    coverage: t('report.coverage'),
    cost: t('report.cost'),
    chapters: t('report.chapters'),
    variants: t('report.variants'),
    factors: t('report.factors'),
    assumptions: t('report.assumptions'),
    gaps: t('report.gaps'),
    notCounted: t('report.notCounted'),
    active: t('report.active'),
    col: {
      nr: t('report.col.nr'),
      description: t('report.col.description'),
      quantity: t('report.col.quantity'),
      unit: t('report.col.unit'),
      factor: t('report.col.factor'),
      per: t('report.col.per'),
      conversion: t('report.col.conversion'),
      kg: t('report.col.kg'),
      dataType: t('report.col.dataType'),
      source: t('report.col.source'),
      note: t('report.col.note'),
      reason: t('report.col.reason'),
      code: t('report.col.code'),
      chapter: t('report.col.chapter'),
      cost: t('report.col.cost'),
      variant: t('report.col.variant'),
      coverage: t('report.col.coverage'),
      perArea: t('report.col.perM2'),
      assumption: t('report.col.assumption'),
      estimate: t('report.col.estimate'),
    },
  };
}

function indicatorLabel(label: string, t: CarbonReportT): string {
  if (label === 'unspecified') return t('card.indicatorUnset');
  if (label === 'unrecognised') return t('report.indicatorUnrecognised');
  return label;
}

/** Key of the reason text per error code. */
const ERROR_REASON: Record<CarbonErrorCode, string> = {
  'unit-mismatch': 'report.reason.unit',
  'stale-conversion': 'report.reason.staleConversion',
  'invalid-assignment': 'report.reason.invalid',
  'invalid-quantity': 'report.reason.quantity',
  'non-finite-result': 'report.reason.nonFinite',
};

/** Key of the reason text per missing reason. */
const MISSING_REASON: Record<CarbonLeafMissingReason, string> = {
  'no-factor': 'report.reason.missing',
  'stage-missing': 'report.reason.stage',
};

function gapReason(r: CarbonItemResult, t: CarbonReportT): string {
  if (r.kind === 'container') return r.barePost ? t('report.reason.barePost') : t('report.reason.missing');
  if (r.kind === 'leaf' && r.status === 'error') return t(ERROR_REASON[r.error] ?? 'report.reason.invalid');
  if (r.kind === 'leaf' && r.status === 'missing') return t(MISSING_REASON[r.reason] ?? 'report.reason.missing');
  return t('report.reason.missing');
}

/**
 * The report's data. `items` and `schedule` are the store's (all variants);
 * `result` is `calculateCarbon(items, schedule)` (the shared result). Nothing
 * is mutated; frozen inputs are fine.
 */
export function buildCarbonReportModel(
  items: readonly CostItem[],
  schedule: CostSchedule,
  result: CarbonResult,
  f: CarbonReportFormatters,
  variants: CarbonVariantData[] | null = null,
): CarbonReportModel {
  const { t } = f;
  const byId = new Map<string, CostItem>();
  for (const item of items) if (item && !byId.has(item.id)) byId.set(item.id, item);
  // The rows as the grid shows them for this variant: recalculateItems (via
  // variantCalculatedItems) assigns the hierarchical number `nr` ("21.01.01")
  // that the grid's "No." column displays, and the totals of the variant.
  const calculated = variantCalculatedItems(items as CostItem[], schedule);
  const calculatedById = new Map<string, CostItem>();
  for (const item of calculated) if (item && !calculatedById.has(item.id)) calculatedById.set(item.id, item);
  /** The grid's row number (`nr`), the same the grid's "No." column shows; '' for text rows. */
  const nr = (id: string) => str(calculatedById.get(id)?.nr ?? byId.get(id)?.nr);
  const description = (id: string) => str(byId.get(id)?.description);
  /** "3 of 5 rows", or '' when nothing below is applicable (as its kg cell, which is empty then). */
  const coverageText = (cov: { applicable: number; covered: number }) =>
    (cov.applicable === 0 ? '' : t('summary.coverage', { covered: cov.covered, applicable: cov.applicable }));

  // Header facts.
  const activeId = str(result.activeBranchId);
  const activeName = activeId
    ? variantPathName(activeId, Array.isArray(schedule.branches) ? schedule.branches : [])
    : '';
  const header = {
    projectName: str(schedule.projectName) || str(schedule.name),
    projectNumber: str(schedule.projectNumber),
    variant: activeName ? t('report.variant', { name: activeName }) : schedule.branchesEnabled ? t('summary.allVariants') : '',
    date: str(f.date),
  };

  // Summary.
  const total = result.total;
  const totalKg = total.status === 'complete' ? total.kgCO2e : total.status === 'partial' ? total.partialKgCO2e : null;
  const summaryText = totalKg === null ? null : formatCarbonSummary(totalKg);
  const totalFigure = aggregateFigure(total, (kg) => formatCarbonSummary(kg).value);
  const c = total.coverage;
  const perArea = result.perArea
    ? {
      label: t('report.perArea', { area: str(result.perArea.area.propertyName), value: formatCarbonConversion(result.perArea.area.area) }),
      figure: perAreaFigure(result),
      unit: t('unit.perM2'),
    }
    : null;

  // Chapters: the root containers, with their cost over the same variant.
  const costById = new Map<string, number>();
  for (const [id, item] of calculatedById) costById.set(id, item.total);
  const chapters: CarbonReportChapterRow[] = [];
  // Root rows that are not containers (resource or text rows outside any chapter) are summed into one last row.
  const outside = { any: false, cost: 0, kg: 0, coverage: { applicable: 0, covered: 0, missing: 0, errors: 0 } };
  for (const row of result.rows) {
    if (row.depth !== 0) continue;
    const r = result.items.get(row.id);
    if (r && r.kind === 'leaf') {
      if (r.rowType === 'regel') outside.any = true;
      const cost = costById.get(row.id);
      if (typeof cost === 'number' && Number.isFinite(cost)) outside.cost += cost;
      outside.coverage.applicable += r.coverage.applicable;
      outside.coverage.covered += r.coverage.covered;
      outside.coverage.missing += r.coverage.missing;
      outside.coverage.errors += r.coverage.errors;
      if (r.status === 'covered') outside.kg += r.kgCO2e;
      continue;
    }
    if (!r || r.kind !== 'container') continue;
    const cost = costById.get(row.id);
    chapters.push({
      id: row.id,
      // The chapter's own code when it has one, else the grid's number.
      code: str(byId.get(row.id)?.code).trim() || nr(row.id),
      name: description(row.id),
      cost: f.money(typeof cost === 'number' && Number.isFinite(cost) ? cost : 0),
      carbon: aggregateFigure(r),
      coverage: coverageText(r.coverage),
    });
  }
  if (outside.any) {
    const oc = outside.coverage;
    const agg: CarbonAggregate = oc.applicable === 0
      ? { status: 'not-applicable', kgCO2e: null, perStage: null, partialKgCO2e: null, partialPerStage: null, coverage: oc }
      : oc.covered === 0
        ? { status: 'missing', kgCO2e: null, perStage: null, partialKgCO2e: null, partialPerStage: null, coverage: oc }
        : oc.covered === oc.applicable
          ? { status: 'complete', kgCO2e: outside.kg, perStage: {}, partialKgCO2e: null, partialPerStage: null, coverage: oc }
          : { status: 'partial', kgCO2e: null, perStage: null, partialKgCO2e: outside.kg, partialPerStage: {}, coverage: oc };
    chapters.push({
      id: OUTSIDE_CHAPTERS_ID,
      code: '',
      name: t('report.outsideChapters'),
      cost: f.money(outside.cost),
      carbon: aggregateFigure(agg),
      coverage: coverageText(oc),
    });
  }

  // Factors and sources, assumptions, not counted: over the leaf rows in tree order.
  const factors: CarbonReportFactorRow[] = [];
  const assumptions: CarbonReportAssumptionRow[] = [];
  let notCountedCount = 0;
  for (const id of result.leafRowIds) {
    const r = result.items.get(id);
    if (!r || r.kind !== 'leaf') continue;
    if (r.status === 'not-applicable' && (r.reason === 'labour' || r.reason === 'equipment')) notCountedCount += 1;
    if (r.status !== 'covered') continue;
    const carbon: unknown = byId.get(id)?.carbon;
    const factor = factorSum(r.trace, result.stages);
    const route = r.trace.conversion;
    const conversion = route && route.route !== 'none'
      ? `1 ${f.unit(route.fromUnit)} = ${formatCarbonConversion(route.factor)} ${f.unit(route.toUnit)}`
      : '';
    const dataTypeRaw = field(carbon, 'dataType');
    const dataType = (CARBON_DATA_TYPES as readonly unknown[]).includes(dataTypeRaw) ? t(`dataType.${dataTypeRaw as string}`) : '—';
    const source = str(field(carbon, 'source')).trim();
    const sourceParts = [source || t('report.sourceMissing'), str(field(carbon, 'sourceVersion')).trim(), str(field(carbon, 'sourceDate')).trim()]
      .filter((p) => p !== '');
    const note = str(field(carbon, 'note'));
    factors.push({
      id,
      nr: nr(id),
      description: description(id),
      quantity: r.trace.quantity === null ? '' : formatCarbonQuantity(r.trace.quantity),
      unit: f.unit(r.trace.rowUnit),
      factor: factor === null ? '' : formatCarbonFactor(factor),
      per: f.unit(r.trace.declaredUnit),
      conversion,
      kg: formatCarbonKg(r.kgCO2e),
      dataType,
      source: sourceParts.join(', '),
      sourceUrl: safeHttpUrl(field(carbon, 'sourceUrl')),
      note,
    });

    const base = { id, nr: nr(id), description: description(id) };
    if (dataTypeRaw === 'own') assumptions.push({ ...base, assumption: t('report.assumption.own'), basis: note });
    if (factor === 0) assumptions.push({ ...base, assumption: t('report.assumption.zero'), basis: note });
    if (route && route.route === 'explicit') {
      const convNote = str(field(field(carbon, 'conversion'), 'note')).trim();
      assumptions.push({
        ...base,
        assumption: t('report.assumption.conversion', { from: f.unit(route.fromUnit), to: f.unit(route.toUnit) }),
        basis: convNote ? `${conversion} (${convNote})` : conversion,
      });
    }
  }

  // Missing and errors, in tree order.
  const gapIds = new Set([...result.missingIds, ...result.errorIds]);
  const gaps: CarbonReportGapRow[] = [];
  for (const row of result.rows) {
    if (!gapIds.has(row.id)) continue;
    const r = result.items.get(row.id);
    if (!r) continue;
    gaps.push({ id: row.id, nr: nr(row.id), description: description(row.id), reason: gapReason(r, t) });
  }

  const mixedIndicatorNotice = result.mixedIndicators
    ? t('report.mixedIndicators', { list: result.indicators.map((l) => indicatorLabel(l, t)).join(', ') })
    : null;

  return {
    title: t('report.title'),
    headerLine: [header.projectName, header.projectNumber, header.variant, header.date].filter((p) => p !== '').join(' · '),
    header,
    scopeHeading: t('report.scopeHeading'),
    scope: t('report.scope'),
    empty: c.covered === 0,
    emptyText: t('report.empty'),
    summary: {
      total: { ...totalFigure, unit: t(summaryText?.unitKey ?? 'unit.kg') },
      // No applicable row at all: the empty-state text instead of "0 of 0 rows".
      coverageLine: c.applicable === 0
        ? t('summary.empty')
        : t('report.coverageLine', { covered: c.covered, applicable: c.applicable, missing: c.missing, errors: c.errors }),
      perArea,
      cost: f.money(estimateExclVat(items, schedule)),
    },
    chapters,
    factors,
    assumptions,
    gaps,
    notCountedCount,
    notCountedLine: t('report.notCountedLine', { count: notCountedCount }),
    mixedIndicatorNotice,
    variants: variants ? variantRows(variants, f) : null,
    labels: labels(t),
  };
}

// ── Copy table ───────────────────────────────────────────────────────────────

/** Leading characters a spreadsheet may skip or strip before it reads a formula: whitespace, control characters, quotes. */
const LEADING_SKIPPED = /^[\s\u0000-\u001f\u007f-\u009f\u200b-\u200d\u2060\ufeff"'\u201c\u201d\u2018\u2019]*/;
/** Formula starts, including the full-width forms. */
const FORMULA_CHARS = /^[=+\-@\uff1d\uff0b\uff0d\uff20]/;

/**
 * A spreadsheet cell for tab-separated text. A cell is neutralised with a
 * leading apostrophe when its first character is a quote, or when its first
 * character after any leading whitespace, control characters and quotes is
 * =, +, -, @ (or their full-width forms). Tabs, line breaks, NUL, VT and FF inside become
 * spaces, so every line keeps its cell count. `numeric` cells (formatter
 * output from a number) are not guarded, so a negative number stays a number.
 */
export function tsvCell(value: string, numeric = false): string {
  let out = str(value);
  if (!numeric) {
    const rest = out.replace(LEADING_SKIPPED, '');
    if (out.startsWith('"') || FORMULA_CHARS.test(rest)) out = `'${out}`;
  }
  return out.replace(/[\t\r\n\u0000\u000b\u000c\u2028\u2029]+/g, ' ');
}

/** The factors-and-sources table as tab-separated text, with a header row. */
export function factorsTableTsv(model: CarbonReportModel): string {
  const l = model.labels.col;
  const head = [l.nr, l.description, l.quantity, l.unit, l.factor, l.per, l.conversion, l.kg, l.dataType, l.source, l.note];
  // Columns filled only by the number formatters (genuine numbers, possibly negative).
  const numeric = [false, false, true, false, true, false, false, true, false, false, false];
  const lines = [head.map((h) => tsvCell(h)).join('\t')];
  for (const r of model.factors) {
    const cells = [r.nr, r.description, r.quantity, r.unit, r.factor, r.per, r.conversion, r.kg, r.dataType, r.source, r.note];
    lines.push(cells.map((v, i) => tsvCell(v, numeric[i])).join('\t'));
  }
  return lines.join('\n');
}
