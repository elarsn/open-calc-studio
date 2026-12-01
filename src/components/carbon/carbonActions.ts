// Store writes and pure helpers for the carbon card, the on/off switch and the
// area choice (Stadsverkstad fork). UI-SPEC-KLIMAT.md sections 2 and 4.
//
// Row data: every committed change is ONE undo step: `pushHistory` with the
// items before the change, then `updateItem(id, 'carbon', next)`. updateItem
// spreads the new value onto a copy of the row, recalculates (price fields are
// untouched, so every total stays the same), and marks the document modified.
// 'carbon' is not a tracked field of the per-row change history
// (itemHistory.TRACKED_FIELDS), so carbon edits are not recorded there.
//
// An existing `item.carbon` is never mutated (it can be a frozen object from a
// library article): every helper returns a new object.
//
// Settings: written with the existing `setSchedule` + `updateDocument`, as the
// Project details dialog does; no undo step, like the Variants toggle.
import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { isStagartRowType, type CostItem, type CostUnit, type ProjectProperty } from '@/types/costModel';
import { CARBON_DATA_TYPES, CARBON_INDICATORS, CARBON_STAGES, type CarbonAssignment, type CarbonDataType, type CarbonIndicator, type CarbonSettings } from '@/types/carbonModel';
import { checkCarbonAssignment } from '@/services/carbon/carbonAssignmentCheck';
import { DEFAULT_CARBON_STAGES, type CarbonItemResult } from '@/services/carbon/carbonCalculation';
import { isCarbonEnabled } from '@/services/carbon/carbonSettings';
import { normaliseCarbonUnit } from '@/services/carbon/carbonUnits';
import { getCarbonResult } from '@/hooks/useCarbon';
import { decimalSeparator } from '@/utils/formatting';
import { useCarbonUiStore } from './carbonUiStore';

/** The one stage the card edits in step 1. */
export const CARD_STAGE = 'A1-A3' as const;

/** Units a factor can be declared per, in display order (the CostUnit list without '%' and 'pm'). */
export const CARBON_DECLARED_UNITS: readonly CostUnit[] = ['st', 'm', 'm²', 'm³', 'kg', 'ton', 'uur', 'dgn', 'km', 'keer', 'ls', 'week', 'mnd', 'post'];

// ── Parsing and formatting for the fields ──────────────────────────────────

/**
 * A number typed (or pasted) by the user. Never guesses, never truncates:
 *  - the number locale's own decimal separator is always the decimal separator;
 *  - spaces (normal U+0020, no-break U+00A0, narrow no-break U+202F, thin
 *    U+2009) group digits only as a head of 1-3 digits that does not start
 *    with 0, followed by groups of exactly three (`2 400`, `12 345 678`,
 *    `2 400,5`); any other space between digits (`10 20`, `1 0000`, `0 125`,
 *    `012 345`) rejects the whole text. Ungrouped leading zeros (`007`) are fine;
 *  - the OTHER separator ('.' in a comma locale, ',' in a point locale) is a
 *    decimal separator only when that is unambiguous: not exactly three digits
 *    after it; or an integer part of zeros (`0.125`, `00.125`) or none (`.125`);
 *    or an ungrouped integer part of four or more digits (`1234.567`, which
 *    cannot be grouping);
 *  - the ambiguous form (`1.234`, `2,400` with the other separator, or a
 *    separator used as thousands grouping: `1.234,5`, `1,234.5`, `1.234.567`)
 *    is rejected with reason 'ambiguous'; anything else that is not such a
 *    number (a trailing separator `5.`, exponent notation, a unit, non-ASCII
 *    digits, a lone sign) with reason 'invalid'; empty text with 'empty'.
 * A leading '+', '-' or U+2212 minus is allowed. Explicit 0 is 0.
 */
export type CarbonNumberParse =
  | { value: number; reason: null }
  | { value: null; reason: 'empty' | 'ambiguous' | 'invalid' };

const GROUP_SPACE = '[ \u00a0\u202f\u2009]';
const NUMBER_RE = new RegExp(`^([+-]?)((?:[1-9][0-9]{0,2}(?:${GROUP_SPACE}[0-9]{3})+)|[0-9]*)(?:([.,])([0-9]+))?$`);
/** Digits grouped by '.' or ',' (head 1-3 digits, not starting with 0), optionally followed by the other separator and decimals. */
const SEPARATOR_GROUPING_RE = /^[+-]?[1-9][0-9]{0,2}(?:(?:\.[0-9]{3})+(?:,[0-9]+)?|(?:,[0-9]{3})+(?:\.[0-9]+)?)$/;

export function parseCarbonNumberDetailed(text: string, decimal: ',' | '.' = decimalSeparator()): CarbonNumberParse {
  const s = text.trim().replace(/\u2212/g, '-');
  if (s === '') return { value: null, reason: 'empty' };
  const m = NUMBER_RE.exec(s);
  if (!m) return { value: null, reason: SEPARATOR_GROUPING_RE.test(s) ? 'ambiguous' : 'invalid' };
  const [, sign, intRaw, sep, frac] = m;
  if (intRaw === '' && !sep) return { value: null, reason: 'invalid' }; // a lone sign
  const grouped = /[^0-9]/.test(intRaw);
  const intDigits = intRaw.replace(/[^0-9]/g, '');
  if (sep && sep !== decimal && frac.length === 3) {
    const zeroOrNone = /^0*$/.test(intDigits);
    const longUngrouped = !grouped && intDigits.length >= 4;
    // `1.234` in a comma locale could be 1234 (grouping) or 1.234: rejected, nothing guessed.
    if (!zeroOrNone && !longUngrouped) return { value: null, reason: 'ambiguous' };
  }
  const n = Number(`${sign === '-' ? '-' : ''}${intDigits || '0'}${sep ? `.${frac}` : ''}`);
  return Number.isFinite(n) ? { value: n, reason: null } : { value: null, reason: 'invalid' };
}

/** The number, or null when the text is not one (see parseCarbonNumberDetailed for the rules). */
export function parseCarbonNumber(text: string, decimal: ',' | '.' = decimalSeparator()): number | null {
  return parseCarbonNumberDetailed(text, decimal).value;
}

/** A number as edit text in the app's notation. Unlike formatNumberForEdit, 0 is "0". */
export function carbonEditText(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value).replace('.', decimalSeparator()) : '';
}

/** True for exactly YYYY-MM-DD that is a real calendar date. */
export function isIsoCalendarDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** Only http and https links are accepted and rendered as links (the value can come from an untrusted file). */
export function isHttpUrl(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  try { const url = new URL(v.trim()); return url.protocol === 'http:' || url.protocol === 'https:'; } catch { return false; }
}

// ── Pure assignment builders (never mutate their input) ─────────────────────

/** A new assignment from a factor: the only mandatory field. */
export function newCarbonAssignment(factor: number, declaredUnit: CostUnit, appliedAt: string): CarbonAssignment {
  return { factors: { [CARD_STAGE]: factor }, declaredUnit, dataType: 'own', source: '', sourceVersion: '', sourceDate: null, appliedAt };
}

/**
 * The factor changed by hand. On an assignment whose data type is not 'own',
 * the data type becomes 'own' (the source would otherwise vouch for a number
 * it does not contain); `flippedToOwn` says so.
 */
export function withFactor(current: CarbonAssignment, factor: number): { next: CarbonAssignment; flippedToOwn: boolean } {
  const factors = { ...(current.factors ?? {}), [CARD_STAGE]: factor };
  const changed = current.factors?.[CARD_STAGE] !== factor;
  const flippedToOwn = changed && current.dataType !== 'own';
  return { next: { ...current, factors, ...(flippedToOwn ? { dataType: 'own' as const } : {}) }, flippedToOwn };
}

/** Copy without the given keys. */
function without<T extends object>(obj: T, ...keys: (keyof T)[]): T {
  const copy = { ...obj };
  for (const k of keys) delete copy[k];
  return copy;
}

/**
 * Another declared unit. A stored conversion is removed: it gave declared
 * units per row unit, so it no longer means the same thing (and is never
 * needed when the units now match or form a built-in pair). The user is then
 * asked for the conversion again where one is needed; nothing is guessed.
 * As for the factor, a hand change on an assignment whose data type is not
 * 'own' makes it 'own': a source's number per kg is not its number per m³.
 */
export function withDeclaredUnit(current: CarbonAssignment, declaredUnit: CostUnit): { next: CarbonAssignment; flippedToOwn: boolean } {
  if (current.declaredUnit === declaredUnit) return { next: current, flippedToOwn: false };
  const flippedToOwn = current.dataType !== 'own';
  return { next: { ...without(current, 'conversion'), declaredUnit, ...(flippedToOwn ? { dataType: 'own' as const } : {}) }, flippedToOwn };
}

/**
 * A conversion from the row's current unit. Null when the row unit is not a
 * carbon unit or equals the declared unit (such a conversion is never stored).
 * The note is kept when the conversion was already from the same unit.
 */
export function withConversion(current: CarbonAssignment, rowUnit: unknown, factor: number): CarbonAssignment | null {
  const fromUnit = normaliseCarbonUnit(rowUnit);
  if (fromUnit === null || fromUnit === current.declaredUnit || !(factor > 0) || !Number.isFinite(factor)) return null;
  const old = current.conversion;
  const note = old && old.fromUnit === fromUnit && typeof old.note === 'string' && old.note !== '' ? old.note : undefined;
  return { ...current, conversion: { fromUnit, factor, ...(note !== undefined ? { note } : {}) } };
}

/** The note of the stored conversion; empty removes it. Unchanged when there is no conversion. */
export function withConversionNote(current: CarbonAssignment, note: string): CarbonAssignment {
  const conv = current.conversion;
  if (!conv) return current;
  const text = note.trim();
  const nextConv = text ? { ...conv, note: text } : without(conv, 'note');
  return { ...current, conversion: nextConv };
}

type OptionalStringKey = 'sourceItemId' | 'sourceUrl' | 'note';

/** Set an optional text field; empty text removes the key. */
export function withOptionalText(current: CarbonAssignment, key: OptionalStringKey, text: string): CarbonAssignment {
  const value = key === 'note' ? text : text.trim();
  if (value.trim() === '') return without(current, key);
  return { ...current, [key]: value };
}

/** Set any other field (source, sourceVersion, sourceDate, dataType, indicator). Undefined removes the key. */
export function withField<K extends 'source' | 'sourceVersion' | 'sourceDate' | 'dataType' | 'indicator'>(
  current: CarbonAssignment, key: K, value: CarbonAssignment[K] | undefined,
): CarbonAssignment {
  if (value === undefined) return without(current, key);
  return { ...current, [key]: value };
}

// ── Normalising an untrusted assignment for the card ────────────────────────

const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})/;

/**
 * The assignment the card edits: what checkCarbonAssignment accepts for the
 * default stages (exactly what the calculation counts) is editable; anything
 * it rejects (`invalid-assignment`) returns null and gets the generic error
 * with "remove" only. Provenance fields of the wrong type or null are dropped
 * here and shown as empty (data type and indicator as "not set"), so every
 * write from the card produces a clean object:
 *  - factors: the known stages with a finite number (an `A4: null` is dropped);
 *  - declaredUnit and conversion as checked (spelling normalised), the
 *    conversion note only when it is a non-empty string;
 *  - dataType and indicator only when they are one of the known values;
 *  - source and sourceVersion: the string, or '' when absent or not a string;
 *  - sourceDate: YYYY-MM-DD (also the date part of a date-time that starts
 *    with a real date), else null;
 *  - the optional strings only when they are non-empty strings; locked only
 *    when boolean.
 * Never throws; never writes to `raw` (it can be frozen).
 */
export function normaliseCarbonForEdit(raw: unknown): CarbonAssignment | null {
  try {
    const checked = checkCarbonAssignment(raw, DEFAULT_CARBON_STAGES);
    if (!checked) return null;
    const c = raw as Record<string, unknown>;
    const own = (key: string): unknown => (Object.prototype.hasOwnProperty.call(c, key) ? c[key] : undefined);
    const rawFactors = own('factors') as Record<string, unknown>;
    const factors: CarbonAssignment['factors'] = {};
    for (const stage of CARBON_STAGES) {
      const v = Object.prototype.hasOwnProperty.call(rawFactors, stage) ? rawFactors[stage] : undefined;
      if (typeof v === 'number' && Number.isFinite(v)) factors[stage] = v;
    }
    const str = (key: string): string | undefined => {
      const v = own(key);
      return typeof v === 'string' && v !== '' ? v : undefined;
    };
    const rawConv = own('conversion') as Record<string, unknown> | null | undefined;
    const convNote = rawConv && typeof rawConv.note === 'string' && rawConv.note !== '' ? rawConv.note : undefined;
    const dataType = own('dataType');
    const indicator = own('indicator');
    const date = own('sourceDate');
    const datePart = typeof date === 'string' ? DATE_PREFIX.exec(date)?.[1] : undefined;
    const locked = own('locked');
    const optional = (key: string) => { const v = str(key); return v !== undefined ? { [key]: v } : {}; };
    return {
      factors,
      declaredUnit: checked.declaredUnit,
      ...(checked.conversion ? { conversion: { ...checked.conversion, ...(convNote !== undefined ? { note: convNote } : {}) } } : {}),
      // The model requires a data type; an unknown one is left out (shown as "not set") rather than guessed.
      ...((CARBON_DATA_TYPES as readonly unknown[]).includes(dataType) ? { dataType: dataType as CarbonDataType } : {}),
      source: typeof own('source') === 'string' ? own('source') as string : '',
      sourceVersion: typeof own('sourceVersion') === 'string' ? own('sourceVersion') as string : '',
      sourceDate: datePart && isIsoCalendarDate(datePart) ? datePart : null,
      ...optional('sourceItemId'),
      ...optional('sourceUrl'),
      ...optional('catalogueId'),
      ...optional('libraryItemId'),
      ...optional('catalogueVersion'),
      ...((CARBON_INDICATORS as readonly unknown[]).includes(indicator) ? { indicator: indicator as CarbonIndicator } : {}),
      ...optional('note'),
      ...optional('appliedAt'),
      ...(typeof locked === 'boolean' ? { locked } : {}),
    } as CarbonAssignment;
  } catch {
    return null;
  }
}

// ── Store writes ────────────────────────────────────────────────────────────

const sameJson = (a: unknown, b: unknown) => {
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
};

type UpdateValue = Parameters<ReturnType<typeof useAppStore.getState>['updateItem']>[2];

/**
 * Write a row's carbon assignment (undefined removes it) as one undo step.
 * Nothing happens (no undo step, document not marked) when the value is the
 * same as stored. Returns whether it wrote.
 */
export function writeCarbon(itemId: string, next: CarbonAssignment | undefined): boolean {
  const s = useAppStore.getState();
  const item = s.items.find((i) => i.id === itemId);
  if (!item) return false;
  const current: unknown = (item as { carbon?: unknown }).carbon;
  if (next === undefined ? current === undefined : sameJson(current, next)) return false;
  s.pushHistory(s.items, i18next.t('carbon:card.undoLabel'));
  // updateItem's value type predates `carbon`; it spreads any value onto the row.
  // Undefined leaves `carbon: undefined` on the row, which is "no carbon" and is
  // not written to the file (JSON drops undefined).
  s.updateItem(itemId, 'carbon', next as unknown as UpdateValue);
  return true;
}

/** Mark the active document as modified (as the Project details dialog does). */
function markDocumentModified(): void {
  const s = useAppStore.getState();
  if (s.activeDocumentId) s.updateDocument(s.activeDocumentId, { isModified: true });
}

/**
 * Switch the feature on or off. The first switch-on creates
 * `{ enabled: true }`; off sets `enabled: false` and keeps everything else
 * (row data and area choice). Switching off an estimate that never had the
 * feature on writes nothing.
 */
export function setCarbonEnabled(enabled: boolean): void {
  const s = useAppStore.getState();
  const current = s.schedule.carbon;
  if (!current && !enabled) return;
  if (current?.enabled === enabled) return;
  const next: CarbonSettings = current ? { ...current, enabled } : { enabled: true };
  s.setSchedule({ carbon: next });
  markDocumentModified();
}

export function toggleCarbonEnabled(): void {
  setCarbonEnabled(!isCarbonEnabled(useAppStore.getState().schedule));
}

/** The reference area: a property id, or null for "none". Only while the feature has settings. */
export function setCarbonAreaProperty(areaPropertyId: string | null): void {
  const s = useAppStore.getState();
  const current = s.schedule.carbon;
  if (!current) return;
  if (current.areaPropertyId === areaPropertyId) return;
  s.setSchedule({ carbon: { ...current, areaPropertyId } });
  markDocumentModified();
}

/** Back to the automatic area (the BVO default): removes `areaPropertyId`, touches nothing else. */
export function clearCarbonAreaProperty(): void {
  const s = useAppStore.getState();
  const current = s.schedule.carbon;
  if (!current || !Object.prototype.hasOwnProperty.call(current, 'areaPropertyId')) return;
  const { areaPropertyId: _removed, ...rest } = current;
  s.setSchedule({ carbon: rest });
  markDocumentModified();
}

/** Project properties usable as a reference area: unit m² and a finite value > 0 (as resolveReferenceArea). */
export function usableAreaProperties(properties: unknown): ProjectProperty[] {
  if (!Array.isArray(properties)) return [];
  return properties.filter((p): p is ProjectProperty => {
    if (!p || typeof p !== 'object') return false;
    const unit = typeof p.unit === 'string' ? p.unit.trim().toLowerCase() : '';
    return (unit === 'm²' || unit === 'm2') && typeof p.value === 'number' && Number.isFinite(p.value) && p.value > 0;
  });
}

// ── Which card a row gets ───────────────────────────────────────────────────

/**
 * - 'resource': editable card (resource row; also labour/equipment that already carry carbon);
 * - 'labour': read-only "outside A1–A3" (labour or equipment without carbon);
 * - 'container': read-only summary (chapter, post, or a root row rolled up like one);
 * - null: no card (markup rows inside a post, text and blank rows, staart rows).
 */
export type CarbonCardKind = 'resource' | 'labour' | 'container' | null;

const CONTAINER_TYPES = new Set(['chapter', 'begrotingspost', 'bewakingspost']);

export function carbonCardKind(item: CostItem, r: CarbonItemResult | undefined): CarbonCardKind {
  if (isStagartRowType(item.rowType)) return null;
  if (r?.kind === 'container' || CONTAINER_TYPES.has(item.rowType)) return 'container';
  if (item.rowType !== 'regel') return null;
  if (item.percentageBase) return null;
  const hasCarbon = (item as { carbon?: unknown }).carbon != null;
  if (!hasCarbon && (item.resourceType === 'arbeid' || item.resourceType === 'materieel')) return 'labour';
  return 'resource';
}

// ── Focus requests from the grid ────────────────────────────────────────────

const clearRequest = () => useCarbonUiStore.getState().clearCardFocusRequest();

/**
 * Make sure a card can take a focus request: select the row if it is not the
 * active one (the request may carry a chapter id from a footer row, which the
 * grid cannot select), so the properties panel shows its card. Requests no
 * card can serve are cleared here; the card itself clears the rest once it
 * has taken focus.
 */
export function routeCardFocusRequest(itemId: string): void {
  const s = useAppStore.getState();
  if (!isCarbonEnabled(s.schedule)) return clearRequest();
  const item = s.items.find((i) => i.id === itemId);
  if (!item) return clearRequest();
  const r = getCarbonResult(s.items, s.schedule)?.items.get(itemId);
  const kind = carbonCardKind(item, r);
  if (!kind || (kind === 'container' && r?.kind !== 'container')) return clearRequest();
  if (s.activeItemId !== itemId && !s.revealItem(itemId)) return clearRequest();
  // A mounted card takes the request on its next render. If none does (panel
  // not shown, another workspace), drop it, so it cannot steal focus later.
  const seq = useCarbonUiStore.getState().cardFocusRequest?.seq;
  setTimeout(() => {
    if (useCarbonUiStore.getState().cardFocusRequest?.seq === seq) clearRequest();
  }, UNSERVED_REQUEST_MS);
}

/** How long a routed focus request may wait for its card before it is dropped. */
export const UNSERVED_REQUEST_MS = 250;

let routerInstalled = false;

/** Route every new focus request (installed once, by the card module). */
export function installCarbonFocusRouter(): void {
  if (routerInstalled) return;
  routerInstalled = true;
  useCarbonUiStore.subscribe((state, prev) => {
    const req = state.cardFocusRequest;
    if (req && req !== prev.cardFocusRequest) routeCardFocusRequest(req.itemId);
  });
}

/** Give the keyboard focus back to the grid (Esc in the card). */
export function focusGrid(): void {
  document.querySelector<HTMLElement>('.cost-grid')?.focus();
}
