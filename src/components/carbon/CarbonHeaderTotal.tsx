// The carbon block next to the cost total in the workspace header
// (Stadsverkstad fork), UI-SPEC-KLIMAT.md section 3. Same class as the cost
// block (`workspace-total`): label, number, and a third line with the
// coverage as counts (never a percentage) and kg CO₂e/m². A partial sum is
// never shown without its tag. The block is a button that opens the carbon
// report.
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useCarbon } from '@/hooks/useCarbon';
import { useAppStore } from '@/state/appStore';
import type { CarbonResult } from '@/services/carbon/carbonCalculation';
import { formatCarbonPerArea, formatCarbonSummary } from '@/utils/carbonFormat';
import { useCarbonUiStore } from './carbonUiStore';
import './carbonGrid.css';
import './carbonCard.css';

/** What the summary shows; shared by the header block and the mobile line. */
export interface CarbonSummaryView {
  /** 'missing' (or 'error' when every applicable row is in error) when there is no figure at all: the tag replaces the number. */
  tag: 'partial' | 'missing' | 'error' | null;
  /** Number with unit, e.g. "12.5 t CO₂e"; '' when there is no figure. */
  value: string;
  /** Third line: coverage (and per m²), or the no-data sentence. */
  detail: string;
  /** Accessible name of the block. */
  aria: string;
}

/**
 * `allVariants`: no variant is active while variants are on, so the sum (like
 * the cost next to it) covers every variant; the label and the accessible
 * name say so.
 */
export function carbonSummaryView(result: CarbonResult, t: TFunction, allVariants = false): CarbonSummaryView {
  const { total, perArea } = result;
  const c = total.coverage;
  const scope = (v: string) => (allVariants ? `${v}, ${t('summary.allVariants')}` : v);
  const kg = total.status === 'complete' ? total.kgCO2e : total.status === 'partial' ? total.partialKgCO2e : null;
  if (kg === null) {
    // Nothing covered: no number. "No data yet" unless rows already carry data that is in error;
    // when every applicable row is in error (none lacks a factor) the word is "error", as in the grid.
    const tag = c.errors > 0 && c.missing === 0 ? 'error' : 'missing';
    const detail = c.errors > 0 ? t('summary.coverage', { covered: c.covered, applicable: c.applicable }) : t('summary.empty');
    const coverage = c.errors > 0 ? t('card.coverage', { covered: c.covered, applicable: c.applicable }) : t('summary.empty');
    return { tag, value: '', detail, aria: t('summary.aria', { value: scope(t(`tag.${tag}`)), coverage }) };
  }
  const s = formatCarbonSummary(kg);
  const value = `${s.value} ${t(s.unitKey)}`;
  const parts = [t('summary.coverage', { covered: c.covered, applicable: c.applicable })];
  if (perArea) {
    const per = perArea.status === 'complete' ? perArea.kgCO2ePerM2 : perArea.partialKgCO2ePerM2;
    parts.push(t('summary.perArea', { value: formatCarbonPerArea(per), area: perArea.area.propertyName }));
  }
  const partial = total.status === 'partial';
  return {
    tag: partial ? 'partial' : null,
    value,
    detail: parts.join(' · '),
    aria: t('summary.aria', {
      value: scope(partial ? `${t('summary.ariaPartial')}, ${value}` : value),
      coverage: t('card.coverage', { covered: c.covered, applicable: c.applicable }),
    }),
  };
}

/** True when variants are on and none is active (the "(all)" mode). */
export function useCarbonAllVariants(): boolean {
  return useAppStore((s) => !!s.schedule.branchesEnabled && !s.schedule.activeBranchId);
}

export function CarbonHeaderTotal() {
  const { t } = useTranslation('carbon');
  const result = useCarbon();
  const allVariants = useCarbonAllVariants();
  if (!result) return null;
  const view = carbonSummaryView(result, t, allVariants);
  const label = allVariants ? `${t('summary.label')} · ${t('summary.allVariants')}` : t('summary.label');
  return (
    <button
      type="button"
      className="workspace-total carbon-header-total"
      aria-label={view.aria}
      title={t('scope.short')}
      onClick={() => useCarbonUiStore.getState().openReport()}
    >
      <span className="oa-mono-label">{label}</span>
      <strong className="oa-number">
        {view.tag && <span className={`carbon-tag carbon-tag--${view.tag === 'error' ? 'error' : 'warning'} carbon-tag--static`}>{t(`tag.${view.tag}`)}</span>}
        {view.value && <span>{view.value}</span>}
      </strong>
      <span className="carbon-header-detail" title={view.detail}>{view.detail}</span>
    </button>
  );
}
