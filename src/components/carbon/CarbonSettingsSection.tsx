// The "Carbon" box in the Project details dialog (Stadsverkstad fork), below
// the project key figures: the on/off switch and the reference area for
// kg CO₂e/m². UI-SPEC-KLIMAT.md section 4.
//
// areaPropertyId: a string = that property; null = "none" (no per-m² figure);
// absent = the default (the property named BVO, when it has m² and a value).
import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { isCarbonEnabled, resolveReferenceArea } from '@/services/carbon/carbonSettings';
import { formatCarbonConversion } from '@/utils/carbonFormat';
import { clearCarbonAreaProperty, setCarbonAreaProperty, setCarbonEnabled, usableAreaProperties } from './carbonActions';

const NONE = '__none';
const AUTO = '__auto';

const box: React.CSSProperties = {
  border: '1px solid var(--theme-border)',
  borderRadius: 6,
  padding: '10px 12px',
  marginBottom: 12,
  display: 'grid',
  gap: 8,
  // The box sits outside the dialog's 12 px wrapper; match ProjectInfoSettings.
  fontSize: 12,
};

export function CarbonSettingsSection() {
  const { t } = useTranslation('carbon');
  const uid = useId();
  const schedule = useAppStore((s) => s.schedule);
  const on = isCarbonEnabled(schedule);
  const chosen = schedule.carbon?.areaPropertyId;
  const usable = usableAreaProperties(schedule.projectProperties);

  // Three states: unset = "Automatic" (the BVO default, if one resolves), null =
  // "None", a string = that property. A chosen property that is no longer usable
  // shows a blank "—" until something else is chosen.
  let value: string;
  if (chosen === null) value = NONE;
  else if (typeof chosen === 'string') value = usable.some((p) => p.id === chosen) ? chosen : '';
  else value = AUTO;
  const { areaPropertyId: _ignored, ...unsetCarbon } = schedule.carbon ?? { enabled: false };
  const automatic = resolveReferenceArea({ ...schedule, carbon: unsetCarbon });

  return (
    <div style={box} className="carbon-settings">
      <div className="prop-label" style={{ fontWeight: 600 }}>{t('settings.title')}</div>
      <label className="oa-check">
        <input type="checkbox" checked={on} onChange={(e) => setCarbonEnabled(e.target.checked)} aria-describedby={`${uid}-help`} />
        <span>{t('settings.enable')}</span>
      </label>
      <div id={`${uid}-help`} style={{ color: 'var(--theme-text-secondary)', fontSize: 11 }}>{t('settings.enableHelp')}</div>
      <div style={{ display: 'grid', gap: 4 }}>
        <label className="prop-label" htmlFor={`${uid}-area`}>{t('settings.area')}</label>
        {usable.length === 0 ? (
          <div role="note" style={{ color: 'var(--theme-text-secondary)', fontSize: 11 }}>{t('settings.areaEmpty')}</div>
        ) : (
          <select
            id={`${uid}-area`}
            className="prop-input"
            value={value}
            disabled={!on}
            onChange={(e) => {
              const v = e.target.value;
              if (v === AUTO) clearCarbonAreaProperty();
              else setCarbonAreaProperty(v === NONE ? null : v);
            }}
          >
            {value === '' && <option value="" disabled>—</option>}
            <option value={AUTO}>{automatic ? t('settings.areaAuto', { name: automatic.propertyName }) : t('settings.areaAutoNone')}</option>
            {usable.map((p) => (
              <option key={p.id} value={p.id}>{t('settings.areaOption', { name: p.name, value: formatCarbonConversion(p.value as number) })}</option>
            ))}
            <option value={NONE}>{t('settings.areaNone')}</option>
          </select>
        )}
      </div>
    </div>
  );
}
