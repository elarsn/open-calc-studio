// The carbon card in the properties panel (Stadsverkstad fork), per
// docs/stadsverkstad/UI-SPEC-KLIMAT.md section 2.
//
// Editable on resource rows; read-only on chapters and posts (coverage and the
// rows to complete), on bare posts and on labour/equipment; no card on markup,
// text and blank rows. Every committed field is one undo step (carbonActions).
// A missing factor is never shown as 0, and a partial sum always carries its tag.
import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { CostItem, CostUnit } from '@/types/costModel';
import { CARBON_DATA_TYPES, CARBON_INDICATORS, type CarbonAssignment, type CarbonDataType, type CarbonIndicator } from '@/types/carbonModel';
import type { CarbonContainerResult, CarbonItemResult, CarbonResult } from '@/services/carbon/carbonCalculation';
import { normaliseCarbonUnit, resolveCarbonUnitRoute } from '@/services/carbon/carbonUnits';
import { useCarbon } from '@/hooks/useCarbon';
import { useAppStore } from '@/state/appStore';
import { formatUnit } from '@/i18n/formatUnit';
import { formatCarbonConversion, formatCarbonKg } from '@/utils/carbonFormat';
import { decimalSeparator } from '@/utils/formatting';
import { carbonCellView } from './CarbonCellContent';
import { useCarbonUiStore, requestCarbonCardFocus } from './carbonUiStore';
import {
  CARBON_DECLARED_UNITS, CARD_STAGE, carbonCardKind, carbonEditText, focusGrid, installCarbonFocusRouter,
  normaliseCarbonForEdit, isHttpUrl, isIsoCalendarDate, newCarbonAssignment, parseCarbonNumberDetailed, withConversion, withConversionNote,
  withDeclaredUnit, withFactor, withField, withOptionalText, writeCarbon,
} from './carbonActions';
import '@/components/common/QuantityOriginCard.css';
import './carbonGrid.css';
import './carbonCard.css';

installCarbonFocusRouter();

// ── A text field that commits on Enter or when it is left ───────────────────

interface CommitFieldProps {
  id: string;
  value: string;
  onCommit: (text: string) => void;
  /** Called on every keystroke (e.g. to drop a pending value the user is changing). */
  onDraftChange?: (text: string) => void;
  ariaLabel?: string;
  inputRef?: React.Ref<HTMLInputElement & HTMLTextAreaElement>;
  type?: 'text' | 'date';
  multiline?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  placeholder?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  className?: string;
}

const CommitField: React.FC<CommitFieldProps> = ({ id, value, onCommit, onDraftChange, ariaLabel, inputRef, type = 'text', multiline, disabled, invalid, describedBy, placeholder, inputMode, className }) => {
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  useEffect(() => { setDraft(value); }, [value]);
  const commit = () => {
    if (cancelled.current) { cancelled.current = false; return; }
    if (draft !== value) onCommit(draft);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !multiline) { e.preventDefault(); commit(); }
    // Esc drops the draft; the card then hands focus back to the grid (and the blur must not commit).
    if (e.key === 'Escape') { cancelled.current = true; setDraft(value); }
  };
  const common = {
    id, disabled, placeholder,
    className: `oa-field${multiline ? '' : ' oa-field--compact'}${className ? ` ${className}` : ''}`,
    'aria-invalid': invalid || undefined,
    'aria-describedby': describedBy || undefined,
    'aria-label': ariaLabel,
    onBlur: commit,
    onKeyDown,
  };
  const change = (text: string) => { cancelled.current = false; setDraft(text); onDraftChange?.(text); };
  if (multiline) {
    return <textarea {...common} ref={inputRef} value={draft} rows={2} onChange={(e) => change(e.target.value)} />;
  }
  return <input {...common} ref={inputRef} type={type} inputMode={inputMode} value={draft} onChange={(e) => change(e.target.value)} />;
};

// ── Shared pieces ───────────────────────────────────────────────────────────

const kgText = (kg: number, t: TFunction) => `${formatCarbonKg(kg)} ${t('unit.kg')}`;

/** A state word in a frame, as in the grid; not a button here. */
const TagWord: React.FC<{ kind: 'missing' | 'partial' | 'error' }> = ({ kind }) => {
  const { t } = useTranslation('carbon');
  return <span className={`carbon-tag carbon-tag--${kind === 'error' ? 'error' : 'warning'} carbon-tag--static`}>{t(`tag.${kind}`)}</span>;
};

const Chip: React.FC<{ tone?: 'warning' | 'error'; children: React.ReactNode }> = ({ tone, children }) => (
  <span className={`oa-chip${tone ? ` oa-chip--${tone}` : ''}`}>{children}</span>
);

/** Focus handling shared by every card variant: take a request for this row, scroll into view, focus, clear. */
function useCardFocus(itemId: string, target: () => HTMLElement | null | undefined, sectionRef: React.RefObject<HTMLElement | null>) {
  const request = useCarbonUiStore((s) => (s.cardFocusRequest?.itemId === itemId ? s.cardFocusRequest : null));
  useEffect(() => {
    if (!request) return;
    const section = sectionRef.current;
    section?.scrollIntoView?.({ block: 'nearest' });
    const el = target() ?? section;
    el?.focus();
    useCarbonUiStore.getState().clearCardFocusRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.seq]);
}

/** A button that can take focus, or null (a disabled one cannot; the card itself takes it then). */
const enabledButton = (b: HTMLButtonElement | null | undefined): HTMLButtonElement | null => (b && !b.disabled ? b : null);

const onCardKeyDown = (e: React.KeyboardEvent) => {
  if (e.key === 'Escape') { e.stopPropagation(); focusGrid(); }
};

/**
 * "Next row without a factor": the next row with [missing] or [error] after
 * this one in tree order (wrapping around), via the focus request, so its
 * card takes focus. Every card that can be reached this way has the control,
 * so the chain never dead-ends.
 */
function useNextMissing(itemId: string, result: CarbonResult) {
  const flagged = new Set([...result.missingIds, ...result.errorIds]);
  const order = result.rows.map((row) => row.id).filter((id) => flagged.has(id) && id !== itemId);
  const go = () => {
    if (order.length === 0) return;
    const position = result.rows.findIndex((row) => row.id === itemId);
    const indexOf = new Map(result.rows.map((row, i) => [row.id, i]));
    requestCarbonCardFocus(order.find((id) => (indexOf.get(id) ?? -1) > position) ?? order[0]);
  };
  /** No other row to go to: the button is disabled. */
  const disabled = order.length === 0;
  /** Nothing is missing anywhere (this row included): the button says why it is disabled. */
  const allDone = flagged.size === 0;
  return { go, disabled, allDone };
}

/**
 * The button, disabled when there is no other row to go to. When nothing is
 * missing anywhere, the "every row has one" sentence stands next to it and is
 * its description for assistive technology.
 */
const NextMissingButton: React.FC<{ next: ReturnType<typeof useNextMissing>; buttonRef?: React.Ref<HTMLButtonElement> }> = ({ next, buttonRef }) => {
  const { t } = useTranslation('carbon');
  const uid = useId();
  return (
    <>
      <button
        type="button" ref={buttonRef} className="oa-button oa-button--compact" onClick={next.go}
        disabled={next.disabled} aria-describedby={next.allDone ? `${uid}-done` : undefined}
      >
        {t('card.nextMissing')}
      </button>
      {next.allDone && <span id={`${uid}-done`} className="oa-secondary carbon-card-done">{t('card.noneMissing')}</span>}
    </>
  );
};

// ── Card ────────────────────────────────────────────────────────────────────

/** The carbon card for the selected row. Renders nothing when the feature is off. */
export const CarbonCard: React.FC<{ item: CostItem }> = ({ item }) => {
  const result = useCarbon();
  if (!result) return null;
  const r = result.items.get(item.id);
  const kind = carbonCardKind(item, r);
  if (kind === 'container') return r?.kind === 'container' ? <ContainerCard item={item} r={r} result={result} /> : null;
  if (kind === 'labour') return <LabourCard item={item} />;
  if (kind === 'resource') return <ResourceCard item={item} r={r} result={result} />;
  return null;
};

// ── Read-only variants ──────────────────────────────────────────────────────

const LabourCard: React.FC<{ item: CostItem }> = ({ item }) => {
  const { t } = useTranslation('carbon');
  const ref = useRef<HTMLElement>(null);
  useCardFocus(item.id, () => null, ref);
  return (
    <section ref={ref} tabIndex={-1} className="quantity-origin-card carbon-card" aria-label={t('card.title')} onKeyDown={onCardKeyDown}>
      <h3 className="oa-heading oa-heading--panel">{t('card.title')}</h3>
      <div className="carbon-card-chips"><Chip>{t('columns.totalAbbr')}</Chip><Chip>{t('tag.notApplicable')}</Chip></div>
      <p>{t('card.labour')}</p>
    </section>
  );
};

function isDescendant(id: string, ancestorId: string, parentOf: Map<string, string | null>): boolean {
  const seen = new Set<string>();
  let p = parentOf.get(id) ?? null;
  while (p && !seen.has(p)) {
    if (p === ancestorId) return true;
    seen.add(p);
    p = parentOf.get(p) ?? null;
  }
  return false;
}

const ContainerCard: React.FC<{ item: CostItem; r: CarbonContainerResult; result: CarbonResult }> = ({ item, r, result }) => {
  const { t } = useTranslation('carbon');
  const items = useAppStore((s) => s.items);
  const ref = useRef<HTMLElement>(null);
  const nextRef = useRef<HTMLDivElement>(null);
  // Focus lands on "next row without a factor", so the chain over a bare post continues from the keyboard.
  useCardFocus(item.id, () => enabledButton(nextRef.current?.querySelector('button')), ref);
  const next = useNextMissing(item.id, result);

  const toFix = (() => {
    if (r.barePost) return [];
    const parentOf = new Map<string, string | null>(items.map((i) => [i.id, i.parentId]));
    const flagged = new Set([...result.missingIds, ...result.errorIds]);
    return result.rows.filter((row) => flagged.has(row.id) && isDescendant(row.id, item.id, parentOf)).map((row) => row.id);
  })();
  const byId = new Map(items.map((i) => [i.id, i]));
  const allErrors = r.coverage.errors > 0 && r.coverage.missing === 0;

  return (
    <section ref={ref} tabIndex={-1} className="quantity-origin-card carbon-card" aria-label={t('card.title')} onKeyDown={onCardKeyDown}>
      <h3 className="oa-heading oa-heading--panel">{t('card.title')}</h3>
      {r.status === 'complete' && <div className="quantity-origin-value oa-number carbon-card-value">{kgText(r.kgCO2e, t)}</div>}
      {r.status === 'partial' && <div className="quantity-origin-value oa-number carbon-card-value"><TagWord kind="partial" />{kgText(r.partialKgCO2e, t)}</div>}
      <div className="carbon-card-chips">
        <Chip>{t('columns.totalAbbr')}</Chip>
        {r.status === 'complete' && <Chip>{t('tag.complete')}</Chip>}
        {r.status === 'missing' && (allErrors && !r.barePost ? <Chip tone="error">{t('tag.error')}</Chip> : <Chip tone="warning">{t('tag.missing')}</Chip>)}
        {r.status === 'not-applicable' && <Chip>{t('tag.notApplicable')}</Chip>}
      </div>
      {r.barePost
        ? <p role="status" className="carbon-card-notice">{t('card.barePost')}</p>
        : r.coverage.applicable > 0 && <p>{t('card.coverage', { covered: r.coverage.covered, applicable: r.coverage.applicable })}</p>}
      {toFix.length > 0 && (
        <details open className="carbon-card-list">
          <summary>{t('card.rowsToFix', { count: toFix.length })}</summary>
          <ul>
            {toFix.map((id) => {
              const row = byId.get(id);
              const status = result.items.get(id)?.status;
              return (
                <li key={id}>
                  <button type="button" className="oa-button oa-button--quiet oa-button--compact carbon-card-jump" onClick={() => requestCarbonCardFocus(id)}>
                    <TagWord kind={status === 'error' ? 'error' : 'missing'} />
                    <span>{[row?.code, row?.description].filter(Boolean).join(' ') || id}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <div className="carbon-card-actions" ref={nextRef}><NextMissingButton next={next} /></div>
    </section>
  );
};

// ── Editable resource card ──────────────────────────────────────────────────

type FieldError = 'factor' | 'factorAmbiguous' | 'unit' | 'conversion' | 'conversionAmbiguous' | 'url' | 'date' | null;

const ResourceCard: React.FC<{ item: CostItem; r: CarbonItemResult | undefined; result: CarbonResult }> = ({ item, r, result }) => {
  const { t } = useTranslation('carbon');
  const uid = useId();
  const fid = (name: string) => `${uid}-${name}`;
  const sectionRef = useRef<HTMLElement>(null);
  const factorRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const conversionRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const unitRef = useRef<HTMLSelectElement>(null);

  const raw: unknown = (item as { carbon?: unknown }).carbon;
  const hasCarbon = raw !== undefined && raw !== null;
  // Untrusted (from a file). Editable exactly when the calculation accepts it;
  // the form and every write work on the normalised copy (clean provenance fields).
  const carbon = hasCarbon ? normaliseCarbonForEdit(raw) : null;
  const checked = carbon;

  // The row's unit as it is now: it can change in the grid while the card is open.
  const rowUnit = normaliseCarbonUnit(item.unit);
  /** A unit the user chose before entering a factor; otherwise the row's current unit is the default. */
  const [declaredChoice, setDeclaredChoice] = useState<CostUnit | null>(null);
  const declaredDraft: CostUnit | '' = declaredChoice ?? rowUnit ?? '';
  const [pendingFactor, setPendingFactor] = useState<number | null>(null);
  const [error, setError] = useState<FieldError>(null);
  const [editedToOwnFlag, setEditedToOwn] = useState(false);
  const next = useNextMissing(item.id, result);

  const declaredUnit: CostUnit | '' = carbon ? checked!.declaredUnit : declaredDraft;
  // Shown only while it is still true (an undo brings the earlier data type back).
  const editedToOwn = editedToOwnFlag && carbon?.dataType === 'own';
  /** The default declared unit read from the store at the moment of writing, never a stale copy. */
  const liveDefaultUnit = (): CostUnit | '' => {
    if (declaredChoice) return declaredChoice;
    const live = useAppStore.getState().items.find((i) => i.id === item.id);
    return normaliseCarbonUnit(live?.unit) ?? '';
  };
  // Route without and with the stored conversion: built-in pairs and same units need none.
  const baseRoute = declaredUnit ? resolveCarbonUnitRoute(item.unit, declaredUnit, null) : null;
  const needsConversion = !!carbon && !!baseRoute && !baseRoute.ok;
  const storedConv = checked?.conversion ?? null;
  const staleConv = needsConversion && !!storedConv && storedConv.fromUnit !== rowUnit;
  const currentConv = needsConversion && storedConv && !staleConv ? storedConv : null;
  const unitError = needsConversion && !currentConv;

  const nextButtonRef = useRef<HTMLButtonElement>(null);
  useCardFocus(item.id, () => (unitError && rowUnit ? conversionRef.current : factorRef.current) ?? enabledButton(nextButtonRef.current), sectionRef);

  /** One undo step per real change: a commit that leaves the (normalised) assignment as it is writes nothing. */
  const write = (next: CarbonAssignment | undefined) => {
    if (next !== undefined && carbon && JSON.stringify(next) === JSON.stringify(carbon)) return;
    writeCarbon(item.id, next);
  };
  /** "Remove carbon data": also back to the row's defaults in this open card. */
  const remove = () => {
    setDeclaredChoice(null); setPendingFactor(null); setError(null); setEditedToOwn(false);
    write(undefined);
  };
  const fu = (u: string | null | undefined) => formatUnit(u ?? '', t);

  const commitFactor = (text: string) => {
    if (text.trim() === '' && !carbon) { setError(null); setPendingFactor(null); return; }
    const parsed = parseCarbonNumberDetailed(text);
    if (parsed.value === null) { setError(parsed.reason === 'ambiguous' ? 'factorAmbiguous' : 'factor'); return; }
    const n = parsed.value;
    if (!carbon) {
      const unit = liveDefaultUnit();
      if (!unit) { setPendingFactor(n); setError('unit'); unitRef.current?.focus(); return; }
      setError(null); setPendingFactor(null);
      write(newCarbonAssignment(n, unit, new Date().toISOString()));
      return;
    }
    setError(null);
    const { next, flippedToOwn } = withFactor(carbon, n);
    write(next);
    if (flippedToOwn) setEditedToOwn(true);
  };

  const changeDeclaredUnit = (value: string) => {
    const unit = (CARBON_DECLARED_UNITS as readonly string[]).includes(value) ? value as CostUnit : null;
    if (!unit) return;
    if (!carbon) {
      setDeclaredChoice(unit);
      if (pendingFactor !== null) {
        setError(null);
        write(newCarbonAssignment(pendingFactor, unit, new Date().toISOString()));
        setPendingFactor(null);
      } else if (error === 'unit') setError(null);
      return;
    }
    const { next: changed, flippedToOwn } = withDeclaredUnit(carbon, unit);
    write(changed);
    if (flippedToOwn) setEditedToOwn(true);
  };

  const commitConversion = (text: string) => {
    if (!carbon) return;
    const parsed = parseCarbonNumberDetailed(text);
    if (parsed.reason === 'ambiguous') { setError('conversionAmbiguous'); return; }
    const n = parsed.value;
    if (n === null || n <= 0) { setError('conversion'); return; }
    const next = withConversion(carbon, item.unit, n);
    if (!next) { setError('conversion'); return; }
    setError(null);
    write(next);
  };

  const commitUrl = (text: string) => {
    if (!carbon) return;
    if (text.trim() !== '' && !isHttpUrl(text)) { setError('url'); return; }
    setError(null);
    write(withOptionalText(carbon, 'sourceUrl', text));
  };

  const commitDate = (text: string) => {
    if (!carbon) return;
    const v = text.trim();
    if (v !== '' && !isIsoCalendarDate(v)) { setError('date'); return; }
    setError(null);
    write(withField(carbon, 'sourceDate', v === '' ? null : v));
  };

  /** Esc: drop the draft (CommitField) and any error it left, then back to the grid. */
  const onResourceKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { setError(null); setPendingFactor(null); }
    onCardKeyDown(e);
  };

  // ── Header: number, chips, formula ──
  const status = r && r.kind === 'leaf' ? r.status : null;
  // Errors other than units (invalid quantity, overflow, …) get the generic text, with or without a stored conversion.
  const nonUnitError = r?.kind === 'leaf' && r.status === 'error' && r.error !== 'unit-mismatch' && r.error !== 'stale-conversion';
  const formula = r ? carbonCellView('carbonTotal', r, result.stages, t, item).title : '';
  const dataType = carbon && (CARBON_DATA_TYPES as readonly unknown[]).includes(carbon.dataType) ? carbon.dataType : '';

  const header = (
    <>
      <h3 className="oa-heading oa-heading--panel">{t('card.title')}</h3>
      {r?.kind === 'leaf' && r.status === 'covered' && <div className="quantity-origin-value oa-number carbon-card-value">{kgText(r.kgCO2e, t)}</div>}
      <div className="carbon-card-chips">
        <Chip>{t('columns.totalAbbr')}</Chip>
        {dataType && <Chip>{t(`dataType.${dataType}`)}</Chip>}
        {status === 'error' && <Chip tone="error">{t('tag.error')}</Chip>}
        {status === 'missing' && <Chip tone="warning">{t('tag.missing')}</Chip>}
      </div>
      {status === 'covered' && formula && <p className="oa-secondary carbon-card-formula">{formula}</p>}
    </>
  );

  // ── Malformed data from a file: say so, offer only removal ──
  if (hasCarbon && !checked) {
    return (
      <section ref={sectionRef} tabIndex={-1} className="quantity-origin-card carbon-card" aria-label={t('card.title')} onKeyDown={onCardKeyDown}>
        {header}
        <p role="alert" className="carbon-card-error">{t('error.generic')}</p>
        <div className="carbon-card-actions">
          <button type="button" className="oa-button oa-button--compact" onClick={remove}>{t('card.remove')}</button>
          <NextMissingButton next={next} buttonRef={nextButtonRef} />
        </div>
      </section>
    );
  }

  const factorValue = carbon ? carbonEditText(carbon.factors?.[CARD_STAGE]) : '';
  const factorNumber = carbon?.factors?.[CARD_STAGE];
  const sourceUrl: unknown = carbon?.sourceUrl;
  const builtIn = carbon && baseRoute?.ok && baseRoute.route.route === 'built-in' ? baseRoute.route : null;
  const errId = fid('error');
  const factorError = error === 'factor' || error === 'factorAmbiguous';
  const conversionError = error === 'conversion' || error === 'conversionAmbiguous';

  return (
    <section ref={sectionRef} tabIndex={-1} className="quantity-origin-card carbon-card" aria-label={t('card.title')} onKeyDown={onResourceKeyDown}>
      {header}

      {/* Errors that are not about units (invalid quantity, malformed numbers, overflow) */}
      {nonUnitError && <p role="alert" className="carbon-card-error">{t('error.generic')}</p>}

      {/* Factor and declared unit */}
      <div className="carbon-card-field">
        <label className="prop-label" htmlFor={fid('factor')}>{t('card.factor')}</label>
        <div className="carbon-card-factor-row">
          <CommitField
            id={fid('factor')} inputRef={factorRef} value={factorValue} onCommit={commitFactor} inputMode="decimal"
            onDraftChange={() => { if (pendingFactor !== null) setPendingFactor(null); }}
            placeholder={t('card.factorPlaceholder')} invalid={factorError} describedBy={factorError ? errId : undefined}
            className="carbon-card-number"
          />
          <label htmlFor={fid('unit')} className="carbon-card-per">{t('card.factorPer')}</label>
          <select
            id={fid('unit')} ref={unitRef} className="oa-field oa-field--compact carbon-card-unit" value={declaredUnit}
            aria-invalid={error === 'unit' || undefined} aria-describedby={error === 'unit' ? errId : undefined}
            onChange={(e) => changeDeclaredUnit(e.target.value)}
          >
            {declaredUnit === '' && <option value="" disabled>—</option>}
            {CARBON_DECLARED_UNITS.map((u) => <option key={u} value={u}>{fu(u)}</option>)}
          </select>
        </div>
        {error === 'factor' && <p role="alert" id={errId} className="carbon-card-error">{t('error.invalidFactor')}</p>}
        {error === 'factorAmbiguous' && <p role="alert" id={errId} className="carbon-card-error">{t('error.ambiguousNumber', { decimal: decimalSeparator() })}</p>}
        {error === 'unit' && <p role="alert" id={errId} className="carbon-card-error">{t('error.chooseUnit')}</p>}
        {editedToOwn && <p role="status" className="carbon-card-notice">{t('warn.editedToOwn')}</p>}
      </div>

      {/* Conversion: hidden for the same unit, read-only for a built-in pair, otherwise asked for */}
      {builtIn && (
        <p className="oa-secondary">{t('card.conversionBuiltIn', { from: fu(builtIn.fromUnit), factor: formatCarbonConversion(builtIn.factor), to: fu(builtIn.toUnit) })}</p>
      )}
      {needsConversion && (
        <div className="carbon-card-field">
          {rowUnit ? (
            <>
              <label className="prop-label" htmlFor={fid('conv')}>{t('card.conversion')}</label>
              <div className="carbon-card-factor-row">
                <span>1&nbsp;{fu(item.unit)} =</span>
                <CommitField
                  id={fid('conv')} inputRef={conversionRef} value={currentConv ? carbonEditText(currentConv.factor) : ''} onCommit={commitConversion}
                  inputMode="decimal" invalid={conversionError || unitError} describedBy={`${fid('convmsg')}`} className="carbon-card-number"
                />
                <span>{fu(declaredUnit)}</span>
              </div>
              <div id={fid('convmsg')}>
                {error === 'conversion' && <p role="alert" className="carbon-card-error">{t('error.invalidConversion')}</p>}
                {error === 'conversionAmbiguous' && <p role="alert" className="carbon-card-error">{t('error.ambiguousNumber', { decimal: decimalSeparator() })}</p>}
                {!conversionError && staleConv && storedConv && (
                  <p role="alert" className="carbon-card-error">
                    {t('error.staleConversion', { fromUnit: fu(storedConv.fromUnit), rowUnit: fu(item.unit) })}
                    <br /><span className="oa-secondary">{t('error.previousConversion', { fromUnit: fu(storedConv.fromUnit), factor: formatCarbonConversion(storedConv.factor), declaredUnit: fu(declaredUnit) })}</span>
                  </p>
                )}
                {!conversionError && !staleConv && !currentConv && (
                  <p role="alert" className="carbon-card-error">{t('error.unitMismatch', { rowUnit: fu(item.unit), declaredUnit: fu(declaredUnit) })}</p>
                )}
              </div>
              <CommitField
                id={fid('convnote')} value={currentConv && typeof carbon?.conversion?.note === 'string' ? carbon.conversion.note : ''}
                onCommit={(text) => carbon && write(withConversionNote(carbon, text))} disabled={!currentConv}
                placeholder={t('card.conversionNote')} ariaLabel={t('card.conversionNote')}
              />
            </>
          ) : (
            // The row's unit is not a physical unit (e.g. %): no conversion can start from it.
            <p role="alert" className="carbon-card-error">{t('error.generic')}</p>
          )}
        </div>
      )}

      {/* Data type */}
      <div className="carbon-card-field">
        <label className="prop-label" htmlFor={fid('dataType')}>{t('card.dataType')}</label>
        <select
          id={fid('dataType')} className="oa-field oa-field--compact" value={dataType} disabled={!carbon} aria-describedby={dataType ? fid('dataTypeHelp') : undefined}
          onChange={(e) => { if (carbon && (CARBON_DATA_TYPES as readonly string[]).includes(e.target.value)) { setEditedToOwn(false); write(withField(carbon, 'dataType', e.target.value as CarbonDataType)); } }}
        >
          {dataType === '' && <option value="" disabled>—</option>}
          {CARBON_DATA_TYPES.map((d) => <option key={d} value={d}>{t(`dataType.${d}`)}</option>)}
        </select>
        {dataType && <p id={fid('dataTypeHelp')} className="oa-secondary carbon-card-help">{t(`dataTypeHelp.${dataType}`)}</p>}
      </div>

      {/* Source, version, date */}
      <div className="carbon-card-field">
        <label className="prop-label" htmlFor={fid('source')}>{t('card.source')}</label>
        <CommitField id={fid('source')} value={typeof carbon?.source === 'string' ? carbon.source : ''} disabled={!carbon} onCommit={(text) => carbon && write(withField(carbon, 'source', text.trim()))} />
      </div>
      <div className="carbon-card-pair">
        <div className="carbon-card-field">
          <label className="prop-label" htmlFor={fid('version')}>{t('card.sourceVersion')}</label>
          <CommitField id={fid('version')} value={typeof carbon?.sourceVersion === 'string' ? carbon.sourceVersion : ''} disabled={!carbon} onCommit={(text) => carbon && write(withField(carbon, 'sourceVersion', text.trim()))} />
        </div>
        <div className="carbon-card-field">
          <label className="prop-label" htmlFor={fid('date')}>{t('card.sourceDate')}</label>
          <CommitField id={fid('date')} type="date" value={typeof carbon?.sourceDate === 'string' ? carbon.sourceDate : ''} disabled={!carbon} invalid={error === 'date'} describedBy={error === 'date' ? fid('datemsg') : undefined} onCommit={commitDate} />
          {error === 'date' && <p role="alert" id={fid('datemsg')} className="carbon-card-error">{t('error.invalidDate')}</p>}
        </div>
      </div>

      {/* Indicator */}
      <div className="carbon-card-field">
        <label className="prop-label" htmlFor={fid('indicator')}>{t('card.indicator')}</label>
        <select
          id={fid('indicator')} className="oa-field oa-field--compact" disabled={!carbon}
          value={carbon && (CARBON_INDICATORS as readonly unknown[]).includes(carbon.indicator) ? carbon.indicator : ''}
          onChange={(e) => {
            if (!carbon) return;
            const v = e.target.value;
            write(withField(carbon, 'indicator', (CARBON_INDICATORS as readonly string[]).includes(v) ? v as CarbonIndicator : undefined));
          }}
        >
          <option value="">{t('card.indicatorUnset')}</option>
          {CARBON_INDICATORS.map((ind) => <option key={ind} value={ind}>{ind}</option>)}
        </select>
      </div>

      {/* More source details */}
      <details className="carbon-card-more">
        <summary>{t('card.more')}</summary>
        <div className="carbon-card-field">
          <label className="prop-label" htmlFor={fid('itemId')}>{t('card.sourceItemId')}</label>
          <CommitField id={fid('itemId')} value={typeof carbon?.sourceItemId === 'string' ? carbon.sourceItemId : ''} disabled={!carbon} onCommit={(text) => carbon && write(withOptionalText(carbon, 'sourceItemId', text))} />
        </div>
        <div className="carbon-card-field">
          <label className="prop-label" htmlFor={fid('url')}>{t('card.sourceUrl')}</label>
          <CommitField id={fid('url')} inputMode="url" value={typeof sourceUrl === 'string' ? sourceUrl : ''} disabled={!carbon} invalid={error === 'url'} describedBy={error === 'url' ? fid('urlmsg') : undefined} onCommit={commitUrl} />
          {error === 'url' && <p role="alert" id={fid('urlmsg')} className="carbon-card-error">{t('error.invalidLink')}</p>}
          {typeof sourceUrl === 'string' && sourceUrl !== '' && (isHttpUrl(sourceUrl)
            ? <a className="carbon-card-link" href={sourceUrl.trim()} target="_blank" rel="noopener noreferrer">{sourceUrl}</a>
            : <span className="oa-secondary carbon-card-link">{sourceUrl}</span>)}
        </div>
      </details>

      {/* Note */}
      <div className="carbon-card-field">
        <label className="prop-label" htmlFor={fid('note')}>{t('card.note')}</label>
        <CommitField id={fid('note')} multiline value={typeof carbon?.note === 'string' ? carbon.note : ''} disabled={!carbon} onCommit={(text) => carbon && write(withOptionalText(carbon, 'note', text))} />
      </div>

      {/* Notices: the row is counted all the same */}
      {carbon && !(typeof carbon.source === 'string' && carbon.source.trim() !== '') && <p role="status" className="carbon-card-notice">{t('warn.noSource')}</p>}
      {carbon && factorNumber === 0 && !(typeof carbon.note === 'string' && carbon.note.trim() !== '') && <p role="status" className="carbon-card-notice">{t('warn.zeroNoNote')}</p>}

      {carbon && typeof carbon.appliedAt === 'string' && !Number.isNaN(Date.parse(carbon.appliedAt)) && (
        <p className="oa-secondary">{t('card.applied', { date: carbon.appliedAt.slice(0, 10) })}</p>
      )}

      <div className="carbon-card-actions">
        {hasCarbon && <button type="button" className="oa-button oa-button--compact" onClick={remove}>{t('card.remove')}</button>}
        <NextMissingButton next={next} buttonRef={nextButtonRef} />
      </div>
    </section>
  );
};
