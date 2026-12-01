// "Carbon" on/off in the Project group of the ribbon, next to Variants and
// with the same on/off look (Stadsverkstad fork). UI-SPEC-KLIMAT.md section 4.
import { useTranslation } from 'react-i18next';
import RibbonButton from '@/components/ribbon/RibbonButton';
import { useCarbonEnabled } from '@/hooks/useCarbon';
import { carbonIcon } from './carbonIcons';
import { toggleCarbonEnabled } from './carbonActions';

export function CarbonRibbonToggle() {
  const { t } = useTranslation('carbon');
  const on = useCarbonEnabled();
  return (
    <RibbonButton
      icon={carbonIcon}
      label={t('ribbon.toggle')}
      title={on ? t('ribbon.toggleOn') : t('ribbon.toggleOff')}
      active={on}
      onClick={toggleCarbonEnabled}
    />
  );
}
