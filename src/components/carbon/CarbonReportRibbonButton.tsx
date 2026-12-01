// "Carbon" button, last in the Reporting group of the Reporting ribbon tab
// (Stadsverkstad fork), UI-SPEC-KLIMAT.md section 5. Opens the carbon
// estimate dialog. Renders nothing while the feature is off.
import { useTranslation } from 'react-i18next';
import RibbonButton from '@/components/ribbon/RibbonButton';
import { useCarbonEnabled } from '@/hooks/useCarbon';
import { useCarbonUiStore } from './carbonUiStore';

/** Three circles in a row, the middle one largest (O–C–O), in the line style of the other ribbon icons. */
const carbonReportIcon = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle cx="4.5" cy="12" r="2.5" stroke-width="2"/><circle cx="12" cy="12" r="4" stroke-width="2"/><circle cx="19.5" cy="12" r="2.5" stroke-width="2"/></svg>`;

export function CarbonReportRibbonButton() {
  const enabled = useCarbonEnabled();
  const open = useCarbonUiStore((s) => s.openReport);
  const reportOpen = useCarbonUiStore((s) => s.reportOpen);
  const { t } = useTranslation('carbon');
  if (!enabled) return null;
  return (
    <RibbonButton
      icon={carbonReportIcon}
      label={t('ribbon.report')}
      title={`${t('ribbon.reportTitle')}\n${t('scope.short')}`}
      onClick={open}
      active={reportOpen}
    />
  );
}

export default CarbonReportRibbonButton;
