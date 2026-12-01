// The carbon estimate dialog (Stadsverkstad fork), UI-SPEC-KLIMAT.md section 5.
// Opened through `reportOpen` in carbonUiStore (ribbon button, header block).
//
// With the feature off nothing renders and nothing is calculated. While the
// dialog is closed its body is not mounted, so nothing subscribes to the rows
// and the variants are not calculated. The model is built once per change of
// its inputs (useMemo), not per render. The report only reads: no row, total
// or price is written.
//
// Content language follows the report-language setting, like the existing
// reports (resolveReportLanguage); the buttons follow the interface language.
import React, { useEffect, useMemo, useState } from 'react';
import i18next from 'i18next';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import { useAppStore } from '@/state/appStore';
import { useCarbon, useCarbonEnabled } from '@/hooks/useCarbon';
import { loadLocale } from '@/i18n/config';
import { resolveReportLanguage } from '@/i18n/reportI18n';
import type { CostSchedule } from '@/types/costModel';
import { formatUnit } from '@/i18n/formatUnit';
import { formatMoneyKeepZero } from '@/utils/formatting';
import { useCarbonUiStore } from './carbonUiStore';
import { buildCarbonReportModel, computeCarbonVariants, type CarbonReportModel, type CarbonReportT } from './carbonReportModel';
import { copyCarbonFactorsTable, printCarbonReport } from './carbonReportPrint';
import { CarbonReportFigureView, CarbonVariantTable } from './CarbonVariantTable';
import './carbonGrid.css';
import './carbonReport.css';

/**
 * The report language and whether its texts are in. `ready` is false until
 * the language's bundles have loaded, so the report is never built (shown,
 * copied or printed) with the fallback language's texts. It turns true once
 * loadLocale has finished for this language (all namespaces, units
 * included); for a bundled language that is the next microtask.
 */
function useReportLanguage(): { lang: string; ready: boolean } {
  const reportLocale = useAppStore((s) => s.settings?.reportLocale);
  const { i18n } = useTranslation('carbon');
  const requested = resolveReportLanguage(reportLocale);
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const done = () => { if (alive) setLoaded(requested); };
    void loadLocale(requested).then(done, done);
    return () => { alive = false; };
  }, [requested, i18n.language]);
  const ready = loaded === requested;
  // Once loading has finished, name the language whose texts are actually used.
  return { lang: ready ? reportTextLanguage(requested) : requested, ready };
}

/** The i18next fallback language (config.ts `fallbackLng`). */
const FALLBACK_LANGUAGE = 'en';

/**
 * The language the report's texts actually come from: the requested one when
 * its `carbon` texts are there and are its own, else the fallback. A failed
 * load leaves no bundle; most locales carry an English copy of the
 * namespace. Either way the text is English, so the document must say "en".
 */
export function reportTextLanguage(requested: string): string {
  if (requested === FALLBACK_LANGUAGE) return requested;
  if (!i18next.hasResourceBundle(requested, 'carbon')) return FALLBACK_LANGUAGE;
  const own = i18next.getResourceBundle(requested, 'carbon') as unknown;
  const fallback = i18next.getResourceBundle(FALLBACK_LANGUAGE, 'carbon') as unknown;
  return JSON.stringify(own) === JSON.stringify(fallback) ? FALLBACK_LANGUAGE : requested;
}

/** At most this many rows of "Factors and sources" and of "Missing and errors" are rendered in the dialog; print and copy have all. */
export const CARBON_REPORT_ROW_CAP = 1000;

/** Today as YYYY-MM-DD (local time), the same in every language. */
function isoToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const Th: React.FC<{ children: React.ReactNode; num?: boolean }> = ({ children, num }) => (
  <th scope="col" className={num ? 'num' : undefined}>{children}</th>
);

/** The tables. Memoised on the model, so button state (Copied, print error) does not re-render the rows. */
const ReportBody = React.memo(function ReportBody({ model, lang }: { model: CarbonReportModel; lang: string }) {
  const l = model.labels;
  let n = 3;
  // A view concern: the model keeps every row (print and copy use them all); the dialog renders at most the cap.
  const factors = model.factors.slice(0, CARBON_REPORT_ROW_CAP);
  const gaps = model.gaps.slice(0, CARBON_REPORT_ROW_CAP);
  const truncated = (shown: number, total: number) => (shown < total
    ? <p className="carbon-report-notice" role="note" data-carbon-report="truncated">{i18next.getFixedT(lang, 'carbon')('report.truncated', { shown, total })}</p>
    : null);
  return (
    <>
      <section className="carbon-report-scope" data-carbon-report="scope" aria-labelledby="carbon-report-scope-h">
        <h3 id="carbon-report-scope-h">{model.scopeHeading}</h3>
        <p>{model.scope}</p>
      </section>

      {model.empty && <p className="carbon-report-notice" role="status">{model.emptyText}</p>}

      <section className="carbon-report-section" data-carbon-report="summary">
        <h3>1 {l.summary}</h3>
        <table className="carbon-report-table carbon-report-table--summary">
          <caption>{l.summary}</caption>
          <tbody>
            <tr><th scope="row">{l.total}</th><td className="num"><CarbonReportFigureView figure={model.summary.total} labels={l} unit={model.summary.total.value ? model.summary.total.unit : undefined} /></td></tr>
            <tr><th scope="row">{l.coverage}</th><td>{model.summary.coverageLine}</td></tr>
            {model.summary.perArea && (
              <tr><th scope="row">{model.summary.perArea.label}</th><td className="num"><CarbonReportFigureView figure={model.summary.perArea.figure} labels={l} unit={model.summary.perArea.unit} /></td></tr>
            )}
            <tr><th scope="row">{l.cost}</th><td className="num">{model.summary.cost}</td></tr>
          </tbody>
        </table>
        {model.mixedIndicatorNotice && <p className="carbon-report-notice" data-carbon-report="mixed-indicators">{model.mixedIndicatorNotice}</p>}
      </section>

      <section className="carbon-report-section" data-carbon-report="chapters">
        <h3>2 {l.chapters}</h3>
        <table className="carbon-report-table">
          <caption>{l.chapters}</caption>
          <thead><tr><Th>{l.col.code}</Th><Th>{l.col.chapter}</Th><Th num>{l.col.cost}</Th><Th num>{l.col.kg}</Th><Th>{l.col.coverage}</Th></tr></thead>
          <tbody>
            {model.chapters.map((c) => (
              <tr key={c.id}>
                <td>{c.code}</td>
                <th scope="row">{c.name}</th>
                <td className="num">{c.cost}</td>
                <td className="num"><CarbonReportFigureView figure={c.carbon} labels={l} /></td>
                <td>{c.coverage}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {model.variants && (
        <section className="carbon-report-section" data-carbon-report="variants-section">
          <h3>{n++} {l.variants}</h3>
          <CarbonVariantTable rows={model.variants} labels={l} />
        </section>
      )}

      <section className="carbon-report-section" data-carbon-report="factors">
        <h3>{n++} {l.factors}</h3>
        {truncated(factors.length, model.factors.length)}
        <table className="carbon-report-table">
          <caption>{l.factors}</caption>
          <thead>
            <tr>
              <Th>{l.col.nr}</Th><Th>{l.col.description}</Th><Th num>{l.col.quantity}</Th><Th>{l.col.unit}</Th>
              <Th num>{l.col.factor}</Th><Th>{l.col.per}</Th><Th>{l.col.conversion}</Th><Th num>{l.col.kg}</Th>
              <Th>{l.col.dataType}</Th><Th>{l.col.source}</Th><Th>{l.col.note}</Th>
            </tr>
          </thead>
          <tbody>
            {factors.map((r) => (
              <tr key={r.id}>
                <td>{r.nr}</td>
                <th scope="row">{r.description}</th>
                <td className="num">{r.quantity}</td>
                <td>{r.unit}</td>
                <td className="num">{r.factor}</td>
                <td>{r.per}</td>
                <td>{r.conversion}</td>
                <td className="num">{r.kg}</td>
                <td>{r.dataType}</td>
                <td>
                  {r.source}
                  {r.sourceUrl && <>{' '}<a href={r.sourceUrl} target="_blank" rel="noopener noreferrer">{r.sourceUrl}</a></>}
                </td>
                <td>{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="carbon-report-section" data-carbon-report="assumptions">
        <h3>{n++} {l.assumptions}</h3>
        <table className="carbon-report-table">
          <caption>{l.assumptions}</caption>
          <thead><tr><Th>{l.col.nr}</Th><Th>{l.col.description}</Th><Th>{l.col.assumption}</Th><Th>{l.col.note}</Th></tr></thead>
          <tbody>
            {model.assumptions.map((a, i) => (
              <tr key={`${a.id}:${i}`}><td>{a.nr}</td><th scope="row">{a.description}</th><td>{a.assumption}</td><td>{a.basis}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="carbon-report-section" data-carbon-report="gaps">
        <h3>{n++} {l.gaps}</h3>
        {truncated(gaps.length, model.gaps.length)}
        <table className="carbon-report-table">
          <caption>{l.gaps}</caption>
          <thead><tr><Th>{l.col.nr}</Th><Th>{l.col.description}</Th><Th>{l.col.reason}</Th></tr></thead>
          <tbody>
            {gaps.map((g) => (
              <tr key={g.id}><td>{g.nr}</td><th scope="row">{g.description}</th><td>{g.reason}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="carbon-report-section" data-carbon-report="not-counted">
        <h3>{n++} {l.notCounted}</h3>
        <p className="carbon-report-notice">{model.notCountedLine}</p>
      </section>
    </>
  );
});

/** The open dialog's content: subscribes to the rows and builds the model. */
function CarbonReportContent({ onTitle }: { onTitle: (title: string) => void }) {
  const { t: tUi } = useTranslation('common');
  const { t: tCarbon } = useTranslation('carbon');
  const result = useCarbon();
  const items = useAppStore((s) => s.items);
  // Only the schedule fields the model, the variants and the cost read; other schedule edits do not rebuild.
  const projectName = useAppStore((s) => s.schedule.projectName);
  const name = useAppStore((s) => s.schedule.name);
  const projectNumber = useAppStore((s) => s.schedule.projectNumber);
  const currency = useAppStore((s) => s.schedule.currency);
  const branchesEnabled = useAppStore((s) => s.schedule.branchesEnabled);
  const branches = useAppStore((s) => s.schedule.branches);
  const activeBranchId = useAppStore((s) => s.schedule.activeBranchId);
  const priceRounding = useAppStore((s) => s.schedule.priceRounding);
  const carbon = useAppStore((s) => s.schedule.carbon);
  const projectProperties = useAppStore((s) => s.schedule.projectProperties);
  const { lang, ready } = useReportLanguage();
  const [copied, setCopied] = useState(false);
  const [printError, setPrintError] = useState('');

  const schedule = useMemo(
    () => ({ projectName, name, projectNumber, currency, branchesEnabled, branches, activeBranchId, priceRounding, carbon, projectProperties }) as CostSchedule,
    [projectName, name, projectNumber, currency, branchesEnabled, branches, activeBranchId, priceRounding, carbon, projectProperties],
  );

  // Variants: calculated only while the dialog is open, once per change of the rows or the fields above.
  const variants = useMemo(() => computeCarbonVariants(items, schedule), [items, schedule]);

  const model = useMemo(() => {
    if (!result || !ready) return null;
    const t = i18next.getFixedT(lang, 'carbon') as unknown as CarbonReportT;
    const tLang = i18next.getFixedT(lang);
    return buildCarbonReportModel(items, schedule, result, {
      t,
      unit: (code) => formatUnit(code, tLang),
      money: (v) => formatMoneyKeepZero(v, schedule.currency),
      date: isoToday(),
    }, variants);
    // Built once `ready` turns true (every bundle of the language is in), never before.
  }, [result, items, schedule, variants, lang, ready]);

  useEffect(() => { if (model) onTitle(model.title); }, [model, onTitle]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!result) return null;
  if (!model) {
    return <p className="carbon-report-notice" role="status" data-carbon-report="loading">{tCarbon('report.loading')}</p>;
  }

  const copy = async () => { setCopied(await copyCarbonFactorsTable(model)); };
  const print = async () => {
    setPrintError('');
    try { await printCarbonReport(model, lang); } catch (e) { setPrintError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div className="carbon-report" lang={lang}>
      <div className="carbon-report-toolbar">
        <p className="carbon-report-meta">{model.headerLine}</p>
        <div className="carbon-report-actions">
          <span className="carbon-report-status" role="status">{copied ? tCarbon('report.copied') : ''}</span>
          <button type="button" className="oa-button" data-carbon-action="copy" onClick={() => void copy()}>{tCarbon('report.copy')}</button>
          <button type="button" className="oa-button oa-button--primary" data-carbon-action="print" onClick={() => void print()}>{tUi('print')}</button>
        </div>
      </div>
      {printError && <p className="carbon-report-notice" role="alert">{printError}</p>}
      <ReportBody model={model} lang={lang} />
    </div>
  );
}

/** Mounted once in App (desktop branch). Renders nothing while the feature is off. */
export function CarbonReportDialog() {
  const enabled = useCarbonEnabled();
  const open = useCarbonUiStore((s) => s.reportOpen);
  const close = useCarbonUiStore((s) => s.closeReport);
  const { t } = useTranslation('carbon');
  const [title, setTitle] = useState('');
  // The feature off (or switched off while open) closes the report, so it does not reappear on its own later.
  useEffect(() => { if (!enabled && open) close(); }, [enabled, open, close]);
  if (!enabled) return null;
  return (
    <Modal open={open} onClose={close} title={title || t('report.title')} className="carbon-report-dialog">
      {open && <CarbonReportContent onTitle={setTitle} />}
    </Modal>
  );
}

export default CarbonReportDialog;
