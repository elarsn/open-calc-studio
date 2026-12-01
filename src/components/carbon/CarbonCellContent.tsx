// Content of the carbon grid cells (Stadsverkstad fork), per
// docs/stadsverkstad/UI-SPEC-KLIMAT.md section 1 ("Cellinnehåll").
//
// GridRow is memoised on `item` identity, and a parent's item does not change
// when a child gets a factor. So the cell content subscribes to the shared
// carbon result itself (useCarbon), instead of relying on its parent.
//
// States are carried by words in a small frame (the tags), never by colour
// alone. A tag is a real button: a click asks the carbon card to take focus
// for the row (carbonUiStore). A missing factor is never shown as 0.
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { CostItem } from '@/types/costModel';
import type { CarbonItemResult, CarbonCoverage, CarbonLeafResult, CarbonResult } from '@/services/carbon/carbonCalculation';
import type { CarbonStage } from '@/types/carbonModel';
import { useCarbon } from '@/hooks/useCarbon';
import { useAppStore } from '@/state/appStore';
import { isColumnHidden } from '@/components/grid/gridConstants';
import { formatUnit } from '@/i18n/formatUnit';
import { formatCarbonConversion, formatCarbonFactor, formatCarbonFactorPrecise, formatCarbonKg, formatCarbonQuantity } from '@/utils/carbonFormat';
import { CARBON_FACTOR_COLUMN, isCarbonColumnKey, type CarbonColumnKey } from './carbonColumns';
import { hasCarbonCard, requestCarbonCardFocus } from './carbonUiStore';
import './carbonGrid.css';

export type CarbonTagKind = 'missing' | 'partial' | 'error';

/** What a carbon cell shows. `tag` null and `value` '' = an empty cell. */
export interface CarbonCellView {
  tag: CarbonTagKind | null;
  /** The number (already formatted), or ''. */
  value: string;
  /** Full sentence for the cell's tooltip and the tag's accessible name; '' = none. */
  title: string;
}

const EMPTY: CarbonCellView = { tag: null, value: '', title: '' };

const FOOTER_PREFIX = 'footer:';

/** "{{covered}} of {{applicable}} rows have a factor. {{missing}} without a factor, {{errors}} with an error." */
function coverageSentence(c: CarbonCoverage, t: TFunction, partial: boolean): string {
  const head = partial
    ? t('cell.partial', { covered: c.covered, applicable: c.applicable })
    : `${t('card.coverage', { covered: c.covered, applicable: c.applicable })}.`;
  return `${head} ${t('cell.partialBreakdown', { missing: c.missing, errors: c.errors })}`;
}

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

/**
 * Whether the factor cell shows "/declared unit": decided by the calculation's
 * route, not by comparing unit strings ('m2' and 'm²' are the same unit for
 * the calculation). Without a route (a unit error) the units do differ.
 */
function declaredUnitDiffers(r: CarbonLeafResult): boolean {
  const route = r.trace.conversion?.route;
  if (route) return route !== 'none';
  return r.status === 'error' && (r.error === 'unit-mismatch' || r.error === 'stale-conversion');
}

/** The calculation as a sentence: "14,00 m³ × 2 400 kg/m³ × 0,12 kg CO₂e/kg = 4 032 kg CO₂e". */
function formula(r: CarbonLeafResult & { status: 'covered' }, stages: readonly CarbonStage[], t: TFunction): string {
  const { quantity, rowUnit, declaredUnit, conversion } = r.trace;
  const factor = factorSum(r.trace, stages);
  if (quantity === null || declaredUnit === null || factor === null) return '';
  const params = {
    qty: formatCarbonQuantity(quantity),
    unit: formatUnit(rowUnit, t),
    declaredUnit: formatUnit(declaredUnit, t),
    // Full precision here, so the multiplication shown reproduces the result.
    factor: formatCarbonFactorPrecise(factor),
    result: formatCarbonKg(r.kgCO2e),
  };
  if (!conversion || conversion.route === 'none') return t('cell.formula', params);
  return t('cell.formulaConv', { ...params, conv: formatCarbonConversion(conversion.factor) });
}

/** The stored conversion's unit, read defensively (the field may come from an untrusted file). */
function storedConversionUnit(item: CostItem | undefined): string | null {
  const conversion = (item?.carbon as { conversion?: unknown } | undefined)?.conversion;
  const from = (conversion as { fromUnit?: unknown } | null | undefined)?.fromUnit;
  return typeof from === 'string' && from.trim() !== '' ? from : null;
}

function errorSentence(r: CarbonLeafResult & { status: 'error' }, item: CostItem | undefined, t: TFunction): string {
  const { rowUnit, declaredUnit } = r.trace;
  if (r.error === 'unit-mismatch' && rowUnit && declaredUnit) {
    return t('error.unitMismatch', { rowUnit: formatUnit(rowUnit, t), declaredUnit: formatUnit(declaredUnit, t) });
  }
  const fromUnit = storedConversionUnit(item);
  if (r.error === 'stale-conversion' && rowUnit && fromUnit) {
    return t('error.staleConversion', { fromUnit: formatUnit(fromUnit, t), rowUnit: formatUnit(rowUnit, t) });
  }
  return t('error.generic');
}

/**
 * What a carbon cell shows for a row's result (pure apart from `t`).
 * `item` is only read for the stored conversion unit in a tooltip.
 */
export function carbonCellView(
  columnKey: CarbonColumnKey,
  r: CarbonItemResult | undefined,
  stages: readonly CarbonStage[],
  t: TFunction,
  item?: CostItem,
): CarbonCellView {
  if (!r || r.kind === 'excluded') return EMPTY;

  if (columnKey === CARBON_FACTOR_COLUMN) {
    if (r.kind !== 'leaf' || r.status === 'not-applicable') return EMPTY;
    const factor = factorSum(r.trace, stages);
    if (factor === null) return EMPTY;
    const { declaredUnit } = r.trace;
    const per = declaredUnit && declaredUnitDiffers(r) ? `\u00a0/${formatUnit(declaredUnit, t)}` : '';
    return { tag: null, value: `${formatCarbonFactor(factor)}${per}`, title: r.status === 'covered' ? formula(r, stages, t) : '' };
  }

  if (r.kind === 'leaf') {
    switch (r.status) {
      case 'covered': return { tag: null, value: formatCarbonKg(r.kgCO2e), title: formula(r, stages, t) };
      case 'missing': return { tag: 'missing', value: '', title: t('cell.missing') };
      case 'error': return { tag: 'error', value: '', title: errorSentence(r, item, t) };
      default: return EMPTY;
    }
  }

  // Container (chapter, post, or a root row rolled up like one).
  switch (r.status) {
    case 'complete':
      return { tag: null, value: formatCarbonKg(r.kgCO2e), title: t('card.coverage', { covered: r.coverage.covered, applicable: r.coverage.applicable }) };
    case 'partial':
      return { tag: 'partial', value: formatCarbonKg(r.partialKgCO2e), title: coverageSentence(r.coverage, t, true) };
    case 'missing': {
      if (r.barePost) return { tag: 'missing', value: '', title: t('card.barePost') };
      // Every applicable row below is in error and none lacks a factor: say "error", not "missing".
      const allErrors = r.coverage.errors > 0 && r.coverage.missing === 0;
      return { tag: allErrors ? 'error' : 'missing', value: '', title: coverageSentence(r.coverage, t, false) };
    }
    default:
      return EMPTY;
  }
}

interface TagProps {
  kind: CarbonTagKind;
  /** Full sentence; becomes the accessible name together with the action text. */
  sentence: string;
  onActivate: () => void;
  /** Key in the `carbon` namespace for the action text. Default 'cell.open' ("Open carbon data"). */
  actionKey?: string;
  /**
   * False for a row without a carbon card (e.g. a rolled-up root text row):
   * the word is then a plain framed label, not a button and not focusable,
   * and its accessible name is the sentence without the action. Default true.
   */
  interactive?: boolean;
}

/** A framed state word ("missing", "partial", "error"); a real button unless `interactive` is false. */
export const CarbonTag: React.FC<TagProps> = ({ kind, sentence, onActivate, actionKey = 'cell.open', interactive = true }) => {
  const { t } = useTranslation('carbon');
  const open = t(actionKey);
  const className = `carbon-tag carbon-tag--${kind === 'error' ? 'error' : 'warning'}`;
  if (!interactive) {
    return (
      <span className={`${className} carbon-tag--static`} data-carbon-tag={kind} role="note"
        aria-label={sentence || undefined} title={sentence || undefined}>
        {t(`tag.${kind}`)}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={className}
      data-carbon-tag={kind}
      aria-label={sentence ? `${sentence} ${open}` : open}
      title={sentence ? `${sentence}\n${open}` : open}
      onDoubleClick={(e) => e.stopPropagation()}
      // Enter and Space are handled here: bubbling to the grid would act on
      // the ACTIVE cell (open its editor, or type a space into it).
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        onActivate();
      }}
      onKeyUp={(e) => { if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); } }}
      // A mouse click (detail ≥ 1) bubbles, so the grid selects the tag's
      // cell. A click without a pointer (detail 0: keyboard, script) does not
      // move the active cell.
      onClick={(e) => { if (e.detail === 0) e.stopPropagation(); onActivate(); }}
    >
      {t(`tag.${kind}`)}
    </button>
  );
};

/** Tag (if any) before the number, so digits keep lining up at the right edge. */
export const CarbonValue: React.FC<{ view: CarbonCellView; onActivate: () => void; className?: string; actionKey?: string; interactive?: boolean }> = ({ view, onActivate, className, actionKey, interactive }) => {
  if (!view.tag && !view.value) return null;
  return (
    <span className={`carbon-cell${className ? ` ${className}` : ''}`} title={view.title || undefined}>
      {view.tag && <CarbonTag kind={view.tag} sentence={view.title} onActivate={onActivate} actionKey={actionKey} interactive={interactive} />}
      {view.value && <span className="carbon-cell-value">{view.value}</span>}
    </span>
  );
};

interface Props {
  columnKey: CarbonColumnKey;
  item: CostItem;
  isChapterFooter?: boolean;
}

/** The content of one carbon cell. Subscribes to the shared result itself. */
export const CarbonCellContent: React.FC<Props> = ({ columnKey, item, isChapterFooter }) => {
  const { t } = useTranslation('carbon');
  const result: CarbonResult | null = useCarbon();
  const gridView = useAppStore((s) => s.gridView);
  // A hidden (0 px) column keeps no content, so no focusable tag either.
  const hidden = useAppStore((s) => isColumnHidden(s.hiddenColumns, s.gridView, columnKey));
  const footer = !!isChapterFooter || item.id.startsWith(FOOTER_PREFIX);
  // UI-2: the chapter sum stands on the chapter's footer ("+") row; the chapter row itself is empty, as for amounts.
  if (!result || hidden || (!footer && item.rowType === 'chapter' && gridView === 'wpcalc')) return null;
  const rowId = footer ? item.id.slice(FOOTER_PREFIX.length) : item.id;
  const r = result.items.get(rowId);
  if (footer && (columnKey === CARBON_FACTOR_COLUMN || r?.kind !== 'container')) return null;
  const view = carbonCellView(columnKey, r, result.stages, t, footer ? undefined : item);
  // A footer row stands for its chapter, which has a card.
  const interactive = footer || hasCarbonCard(item.rowType);
  return <CarbonValue view={view} interactive={interactive} onActivate={() => requestCarbonCardFocus(rowId)} />;
};

/**
 * The hook for GridCell: the carbon content for a carbon column, or null for
 * every other column (then GridCell renders its own value).
 */
export function carbonCellContent(columnKey: string, item: CostItem, isChapterFooter?: boolean): React.ReactNode | null {
  if (!isCarbonColumnKey(columnKey)) return null;
  return <CarbonCellContent columnKey={columnKey} item={item} isChapterFooter={isChapterFooter} />;
}
