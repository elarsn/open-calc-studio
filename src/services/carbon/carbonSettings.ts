// Project-level carbon settings helpers (Stadsverkstad fork).
// Pure functions: no React, no store, no i18n.
import type { CostSchedule, ProjectProperty } from '@/types/costModel';

/** Whether the carbon feature is on for this estimate. Absent settings mean off. */
export function isCarbonEnabled(schedule: Pick<CostSchedule, 'carbon'>): boolean {
  return schedule.carbon?.enabled === true;
}

/** The project property used as reference area for kg CO2e per m². */
export interface CarbonReferenceArea {
  /** Area in m², finite and > 0. */
  area: number;
  propertyId: string;
  propertyName: string;
}

/** Name of the default reference-area property (gross floor area). */
export const DEFAULT_AREA_PROPERTY_NAME = 'BVO';

function isSquareMetre(unit: unknown): boolean {
  if (typeof unit !== 'string') return false;
  const u = unit.trim().toLowerCase();
  return u === 'm²' || u === 'm2';
}

function usableArea(p: ProjectProperty | undefined): CarbonReferenceArea | null {
  if (!p || typeof p !== 'object') return null;
  const value: unknown = p.value;
  if (!isSquareMetre(p.unit) || typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return { area: value, propertyId: p.id, propertyName: p.name };
}

/**
 * The reference area for kg CO2e per m²:
 *  - `areaPropertyId === null`: none (the user chose "no area");
 *  - a string: that property, if its unit is m² and its value a finite number > 0;
 *  - undefined (or no carbon settings): the first property named "BVO" that
 *    has unit m² and a value > 0.
 * Otherwise null. Never falls back from a chosen property to BVO.
 */
export function resolveReferenceArea(schedule: Pick<CostSchedule, 'carbon' | 'projectProperties'>): CarbonReferenceArea | null {
  const chosen = schedule.carbon?.areaPropertyId;
  const properties = Array.isArray(schedule.projectProperties) ? schedule.projectProperties : [];
  if (chosen === null) return null;
  if (typeof chosen === 'string') return usableArea(properties.find(p => p?.id === chosen));
  if (chosen !== undefined) return null;
  for (const p of properties) {
    if (typeof p?.name === 'string' && p.name.trim() === DEFAULT_AREA_PROPERTY_NAME) {
      const area = usableArea(p);
      if (area) return area;
    }
  }
  return null;
}
