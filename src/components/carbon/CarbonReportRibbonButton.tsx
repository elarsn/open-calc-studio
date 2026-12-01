// "Carbon" button, last in the Reporting group of the Reporting ribbon tab
// (Stadsverkstad fork), UI-SPEC-KLIMAT.md section 5. Opens the carbon
// estimate dialog. Renders nothing while the feature is off.
import { useTranslation } from 'react-i18next';
import RibbonButton from '@/components/ribbon/RibbonButton';
import { useCarbonEnabled } from '@/hooks/useCarbon';
import { useCarbonUiStore } from './carbonUiStore';

/**
 * A report document (the same 16 × 18 rounded sheet, stroke 2, as the other
 * report icons of the Reporting group in ribbon/icons.ts) with three circles
 * in a row inside it, the middle one largest (O–C–O). The sheet's inner edge
 * is x 5–19; the circles (stroke 1.25) leave about 0.5 between each other and
 * the sheet, so they never touch at ribbon size.
 */
const carbonReportIcon = `<svg aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2" stroke-width="2"/><circle cx="7.25" cy="12" r="1.1" stroke-width="1.25"/><circle cx="12" cy="12" r="1.9" stroke-width="1.25"/><circle cx="16.75" cy="12" r="1.1" stroke-width="1.25"/></svg>`;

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
