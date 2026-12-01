// Printout and "Copy table" of the carbon estimate (Stadsverkstad fork),
// UI-SPEC-KLIMAT.md section 5. The printout goes through the existing
// `printHtmlInPage` (the HTML print path of the web reports); nothing in
// printService.ts or src-tauri is touched.
//
// The HTML is built from untrusted strings (descriptions, sources and notes
// from a project file): every value is escaped, and a source URL becomes a
// link only for http/https. The scope text is always in the printout.
import { printFontCss, printHtmlInPage } from '@/services/print/browserPrint';
import { factorsTableTsv, safeHttpUrl, type CarbonReportFigure, type CarbonReportModel } from './carbonReportModel';

export function escapeHtml(value: unknown): string {
  return String(typeof value === 'string' ? value : value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const esc = escapeHtml;

function figure(fig: CarbonReportFigure, model: CarbonReportModel, unit = ''): string {
  const tag = fig.tag ? `<span class="tag">${esc(model.labels.tag[fig.tag])}</span>` : '';
  const value = fig.value ? `${esc(fig.value)}${unit ? `&nbsp;${esc(unit)}` : ''}` : '';
  return tag && value ? `${tag} ${value}` : `${tag}${value}`;
}

/**
 * How a print column is laid out: 'num' right-aligned and never wrapped;
 * 'tight' (numbers, units, short words) as narrow as its content; 'wide'
 * (description, source) takes the remaining width and wraps at word
 * boundaries; '' an ordinary wrapping column.
 */
type ColKind = 'num' | 'tight' | 'wide' | '';

const colClass = (kind: ColKind | undefined) => (kind ? ` class="${kind}"` : '');

function table(caption: string, head: Array<[string, ColKind]>, rows: string[][]): string {
  const th = head.map(([label, kind]) => `<th scope="col"${colClass(kind)}>${esc(label)}</th>`).join('');
  const body = rows.map((cells) => `<tr>${cells.map((cell, i) => `<td${colClass(head[i]?.[1])}>${cell}</td>`).join('')}</tr>`).join('');
  return `<table><caption>${esc(caption)}</caption><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`;
}

function sourceCell(text: string, url: string | null): string {
  const safe = safeHttpUrl(url);
  return safe ? `${esc(text)} <a class="url" href="${esc(safe)}">${esc(safe)}</a>` : esc(text);
}

/** The printable HTML document. */
export function buildCarbonReportHtml(model: CarbonReportModel, lang = 'en'): string {
  const l = model.labels;
  const parts: string[] = [];
  parts.push(`<h1>${esc(model.title)}</h1>`);
  if (model.headerLine) parts.push(`<p class="meta">${esc(model.headerLine)}</p>`);
  parts.push(`<section class="scope"><h2>${esc(model.scopeHeading)}</h2><p>${esc(model.scope)}</p></section>`);
  if (model.empty) parts.push(`<p class="notice">${esc(model.emptyText)}</p>`);

  // [label, value, numeric]: only figures are right-aligned; the coverage sentence is ordinary text.
  const summaryRows: Array<[string, string, boolean]> = [
    [esc(l.total), figure(model.summary.total, model, model.summary.total.value ? model.summary.total.unit : ''), true],
    [esc(l.coverage), esc(model.summary.coverageLine), false],
  ];
  if (model.summary.perArea) summaryRows.push([esc(model.summary.perArea.label), figure(model.summary.perArea.figure, model, model.summary.perArea.unit), true]);
  summaryRows.push([esc(l.cost), esc(model.summary.cost), true]);
  parts.push(`<h2>1 ${esc(l.summary)}</h2><table class="summary"><caption>${esc(l.summary)}</caption><tbody>${summaryRows
    .map(([k, v, num]) => `<tr><th scope="row">${k}</th><td${num ? ' class="num"' : ''}>${v}</td></tr>`).join('')}</tbody></table>`);
  if (model.mixedIndicatorNotice) parts.push(`<p class="notice">${esc(model.mixedIndicatorNotice)}</p>`);

  parts.push(`<h2>2 ${esc(l.chapters)}</h2>`);
  parts.push(table(l.chapters, [[l.col.code, 'tight'], [l.col.chapter, 'wide'], [l.col.cost, 'num'], [l.col.kg, 'num'], [l.col.coverage, '']],
    model.chapters.map((c) => [esc(c.code), esc(c.name), esc(c.cost), figure(c.carbon, model), esc(c.coverage)])));

  let n = 3;
  if (model.variants) {
    parts.push(`<h2>${n++} ${esc(l.variants)}</h2>`);
    parts.push(table(l.variants, [[l.col.variant, 'wide'], [l.col.estimate, 'num'], [l.col.kg, 'num'], [l.col.coverage, ''], [l.col.perArea, 'num']],
      model.variants.map((v) => [
        v.active ? `<strong>${esc(v.name)} ${esc(l.active)}</strong>` : esc(v.name),
        esc(v.cost), figure(v.carbon, model), esc(v.coverage), figure(v.perArea, model),
      ])));
  }

  parts.push(`<h2>${n++} ${esc(l.factors)}</h2>`);
  parts.push(table(l.factors, [
    [l.col.nr, 'tight'], [l.col.description, 'wide'], [l.col.quantity, 'num'], [l.col.unit, 'tight'], [l.col.factor, 'num'], [l.col.per, 'tight'],
    [l.col.conversion, ''], [l.col.kg, 'num'], [l.col.dataType, 'tight'], [l.col.source, 'wide'], [l.col.note, ''],
  ], model.factors.map((r) => [
    esc(r.nr), esc(r.description), esc(r.quantity), esc(r.unit), esc(r.factor), esc(r.per), esc(r.conversion), esc(r.kg),
    esc(r.dataType), sourceCell(r.source, r.sourceUrl), esc(r.note),
  ])));

  parts.push(`<h2>${n++} ${esc(l.assumptions)}</h2>`);
  parts.push(table(l.assumptions, [[l.col.nr, 'tight'], [l.col.description, 'wide'], [l.col.assumption, ''], [l.col.note, 'wide']],
    model.assumptions.map((a) => [esc(a.nr), esc(a.description), esc(a.assumption), esc(a.basis)])));

  parts.push(`<h2>${n++} ${esc(l.gaps)}</h2>`);
  parts.push(table(l.gaps, [[l.col.nr, 'tight'], [l.col.description, 'wide'], [l.col.reason, '']],
    model.gaps.map((g) => [esc(g.nr), esc(g.description), esc(g.reason)])));

  parts.push(`<h2>${n++} ${esc(l.notCounted)}</h2><p>${esc(model.notCountedLine)}</p>`);

  const css = `
    .carbon-print { font-family: 'Inter', sans-serif; font-size: 9pt; color: #000; }
    .carbon-print h1 { font-family: 'Space Grotesk', sans-serif; font-size: 16pt; margin: 0 0 2pt; }
    .carbon-print h2 { font-family: 'Space Grotesk', sans-serif; font-size: 11pt; margin: 12pt 0 4pt; }
    .carbon-print .meta { margin: 0 0 8pt; }
    .carbon-print .scope { border: 1px solid #000; padding: 4pt 8pt; }
    .carbon-print .scope h2 { margin-top: 2pt; }
    .carbon-print table { border-collapse: collapse; width: 100%; page-break-inside: auto; }
    .carbon-print caption { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; border: 0; }
    .carbon-print th, .carbon-print td { border-bottom: 1px solid #999; padding: 2pt 4pt; text-align: left; vertical-align: top; }
    .carbon-print tr { page-break-inside: avoid; }
    .carbon-print .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; width: 1%; }
    .carbon-print .tight { white-space: nowrap; width: 1%; }
    .carbon-print .wide { width: 30%; overflow-wrap: normal; word-break: normal; }
    .carbon-print table.summary { width: auto; }
    .carbon-print .tag { border: 1px solid #000; padding: 0 3pt; font-size: 7pt; text-transform: uppercase; font-weight: 600; }
    .carbon-print a { color: inherit; }
    /* Only a URL may break anywhere: it has no word boundaries. */
    .carbon-print a.url { overflow-wrap: anywhere; }
    /* The factors table has eleven columns: print this document in landscape. */
    @page { size: A4 landscape; margin: 12mm; }`;

  return `<!DOCTYPE html><html lang="${esc(lang)}"><head><meta charset="utf-8"><title>${esc(model.title)}</title>`
    + `<style>${printFontCss()}${css}</style></head><body><div class="carbon-print">${parts.join('\n')}</div></body></html>`;
}

/** Print the report through the existing in-page HTML print path. */
export async function printCarbonReport(model: CarbonReportModel, lang?: string): Promise<void> {
  await printHtmlInPage(buildCarbonReportHtml(model, lang));
}

/** Copy the factors-and-sources table as tab-separated text. Resolves false when the clipboard is unavailable. */
export async function copyCarbonFactorsTable(model: CarbonReportModel): Promise<boolean> {
  const text = factorsTableTsv(model);
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
