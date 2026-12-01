// The carbon figure in the grid's total row (Stadsverkstad fork), per
// docs/stadsverkstad/UI-SPEC-KLIMAT.md section 1 ("Totalraden").
// carbonTotal: the estimate's sum in bold, with the partial tag when it is
// incomplete; carbonFactor: empty. A tag here opens the carbon report (there
// is no single row whose card could take focus).
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { CarbonAggregate } from '@/services/carbon/carbonCalculation';
import { useCarbon } from '@/hooks/useCarbon';
import { useAppStore } from '@/state/appStore';
import { isColumnHidden } from '@/components/grid/gridConstants';
import { formatCarbonKg } from '@/utils/carbonFormat';
import { CARBON_TOTAL_COLUMN } from './carbonColumns';
import { CarbonValue, type CarbonCellView } from './CarbonCellContent';
import { useCarbonUiStore } from './carbonUiStore';

/** What the total row shows for the estimate as a whole. */
export function carbonTotalView(total: CarbonAggregate, t: TFunction): CarbonCellView {
  const title = t('cell.grandTotal');
  const c = total.coverage;
  switch (total.status) {
    case 'complete': return { tag: null, value: formatCarbonKg(total.kgCO2e), title };
    case 'partial': return {
      tag: 'partial',
      value: formatCarbonKg(total.partialKgCO2e),
      title: `${title} ${t('cell.partial', { covered: c.covered, applicable: c.applicable })} ${t('cell.partialBreakdown', { missing: c.missing, errors: c.errors })}`,
    };
    case 'missing': return {
      tag: c.errors > 0 && c.missing === 0 ? 'error' : 'missing',
      value: '',
      title: `${title} ${t('card.coverage', { covered: c.covered, applicable: c.applicable })}. ${t('cell.partialBreakdown', { missing: c.missing, errors: c.errors })}`,
    };
    default: return { tag: null, value: '', title: '' };
  }
}

/** Content of the total-row cell for the carbonTotal column. Renders nothing when the feature is off. */
export const CarbonTotalCell: React.FC = () => {
  const { t } = useTranslation('carbon');
  const result = useCarbon();
  const hidden = useAppStore((s) => isColumnHidden(s.hiddenColumns, s.gridView, CARBON_TOTAL_COLUMN));
  if (!result || hidden) return null;
  const view = carbonTotalView(result.total, t);
  return <CarbonValue view={view} className="carbon-total" actionKey="cell.openReport" onActivate={() => useCarbonUiStore.getState().openReport()} />;
};

/** The hook for the total row in CostGrid: the carbon total for the carbonTotal column, else null. */
export function carbonTotalCell(columnKey: string): React.ReactNode | null {
  return columnKey === CARBON_TOTAL_COLUMN ? <CarbonTotalCell /> : null;
}
