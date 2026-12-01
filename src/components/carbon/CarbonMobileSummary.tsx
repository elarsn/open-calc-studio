// Read-only carbon line under the cost total in the mobile workspace
// (Stadsverkstad fork), UI-SPEC-KLIMAT.md section 7. Same class as the cost
// line. No editing of carbon data on mobile.
import { useTranslation } from 'react-i18next';
import { useCarbon } from '@/hooks/useCarbon';
import { carbonSummaryView, useCarbonAllVariants } from './CarbonHeaderTotal';
import './carbonGrid.css';
import './carbonCard.css';

export function CarbonMobileSummary() {
  const { t } = useTranslation('carbon');
  const result = useCarbon();
  const allVariants = useCarbonAllVariants();
  if (!result) return null;
  const view = carbonSummaryView(result, t, allVariants);
  const label = allVariants ? `${t('mobile.summary')} · ${t('summary.allVariants')}` : t('mobile.summary');
  return (
    <div className="mobile-summary carbon-mobile-summary" aria-label={view.aria} role="group" title={t('scope.short')}>
      <span>{label}</span>
      <strong>
        {view.tag && <span className={`carbon-tag carbon-tag--${view.tag === 'error' ? 'error' : 'warning'} carbon-tag--static`}>{t(`tag.${view.tag}`)}</span>}
        {view.value && <span className="carbon-mobile-value">{view.value}</span>}
      </strong>
    </div>
  );
}
