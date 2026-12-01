// Embodied carbon data model (Stadsverkstad fork).
//
// A cost row (or a library article) can carry one CarbonAssignment: emission
// factors in kg CO2e per declared unit, per lifecycle stage, plus where the
// factors came from. The result is an estimate of embodied carbon next to the
// cost estimate; it is not a certified LCA and not a climate declaration.
import type { CostUnit } from './costModel';

/** Lifecycle stages covered: product stage (A1-A3), transport to site (A4), construction/installation (A5). */
export type CarbonStage = 'A1-A3' | 'A4' | 'A5';

/** Kind of data: a generic (database average) value, a product-specific value (e.g. from an EPD), or the user's own value. */
export type CarbonDataType = 'generic' | 'specific' | 'own';

/** Global warming potential indicator the factors are expressed in. */
export type CarbonIndicator = 'GWP-GHG' | 'GWP-total' | 'GWP-fossil';

/** Runtime list of the lifecycle stages, in display order. */
export const CARBON_STAGES: readonly CarbonStage[] = ['A1-A3', 'A4', 'A5'];

/** Runtime list of the data types. */
export const CARBON_DATA_TYPES: readonly CarbonDataType[] = ['generic', 'specific', 'own'];

/** Runtime list of the indicators. */
export const CARBON_INDICATORS: readonly CarbonIndicator[] = ['GWP-GHG', 'GWP-total', 'GWP-fossil'];

/**
 * Conversion from the row's unit to the declared unit of the factors, for when
 * they differ (e.g. a row in m³ with factors per kg).
 */
export interface CarbonUnitConversion {
  /** The row's (or library article's) unit when the conversion was entered. */
  fromUnit: CostUnit;
  /** Declared units per 1 row unit, e.g. 2400 (kg per m³). */
  factor: number;
  /** Free text explaining the factor, e.g. "density concrete C30/37". */
  note?: string;
}

/**
 * Emission factors assigned to one cost row or library article, with their
 * provenance. The row keeps its own self-contained copy, so the estimate stays
 * traceable when the source library changes or is gone.
 */
export interface CarbonAssignment {
  /** kg CO2e per declared unit, per lifecycle stage. A stage that is absent has no factor (not zero). Negative values are allowed. */
  factors: Partial<Record<CarbonStage, number>>;
  /** Unit the factors are declared per. */
  declaredUnit: CostUnit;
  /** Conversion from the row unit to the declared unit; absent or null when no conversion is needed. */
  conversion?: CarbonUnitConversion | null;
  /** Kind of data the factors are. */
  dataType: CarbonDataType;
  /** Name of the source dataset or document. */
  source: string;
  /** Version of the source; may be empty when the source has none. */
  sourceVersion: string;
  /** Date of the source data (ISO date), or null when unknown. */
  sourceDate: string | null;
  /** Identifier of the item in the source dataset (e.g. an EPD registration number). */
  sourceItemId?: string;
  /** Link to the source item or document. */
  sourceUrl?: string;
  /** Catalogue ID of the library the factors were taken from. */
  catalogueId?: string;
  /** Id of the library article (ResourceLibraryItem.id) the factors were taken from; the link for a later update from the library, like PriceOrigin.itemId. */
  libraryItemId?: string;
  /** Version of that library when the factors were taken, like PriceOrigin.catalogueVersion. */
  catalogueVersion?: string;
  /** Indicator the factors are expressed in. */
  indicator?: CarbonIndicator;
  /** Free-text note. */
  note?: string;
  /** ISO time the assignment was applied to the row. */
  appliedAt?: string;
  /** When true, library updates must not replace this assignment. */
  locked?: boolean;
}

/** Project-level carbon settings. */
export interface CarbonSettings {
  /** Whether the carbon feature is on for this estimate. */
  enabled: boolean;
  /** Id of the ProjectProperty used as reference area for kg CO2e/m². */
  areaPropertyId?: string | null;
}
