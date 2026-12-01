// Variant comparison of the carbon estimate (Stadsverkstad fork),
// UI-SPEC-KLIMAT.md section 6: one row per variant with the estimate excl.
// VAT, kg CO2e (partial tag when incomplete), coverage and kg CO2e/m². The
// active variant is in bold with "(active)". No charts, no delta columns.
// The rows come from `computeCarbonVariants` (cost via variantCalculatedItems,
// carbon via calculateCarbonForBranch, one variant at a time, same rows).
import React from 'react';
import type { CarbonReportFigure, CarbonReportLabels, CarbonReportVariantRow } from './carbonReportModel';

/** A figure: the state word in a frame (not a button here), then the number. */
export const CarbonReportFigureView: React.FC<{ figure: CarbonReportFigure; labels: CarbonReportLabels; unit?: string }> = ({ figure, labels, unit }) => (
  <>
    {figure.tag && (
      <span className={`carbon-tag carbon-tag--${figure.tag === 'error' ? 'error' : 'warning'}`} data-carbon-tag={figure.tag}>
        {labels.tag[figure.tag]}
      </span>
    )}
    {figure.tag && figure.value ? ' ' : null}
    {figure.value && <span className="carbon-report-number">{figure.value}{unit ? ` ${unit}` : ''}</span>}
  </>
);

interface Props {
  rows: CarbonReportVariantRow[] | null;
  labels: CarbonReportLabels;
}

export const CarbonVariantTable: React.FC<Props> = ({ rows, labels }) => {
  if (!rows) return null;
  return (
    <table className="carbon-report-table" data-carbon-report="variants">
      <caption>{labels.variants}</caption>
      <thead>
        <tr>
          <th scope="col">{labels.col.variant}</th>
          <th scope="col" className="num">{labels.col.estimate}</th>
          <th scope="col" className="num">{labels.col.kg}</th>
          <th scope="col">{labels.col.coverage}</th>
          <th scope="col" className="num">{labels.col.perArea}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((v) => (
          <tr key={v.branchId} data-branch-id={v.branchId} aria-current={v.active || undefined}>
            <th scope="row">{v.active ? <strong>{v.name} {labels.active}</strong> : v.name}</th>
            <td className="num">{v.cost}</td>
            <td className="num"><CarbonReportFigureView figure={v.carbon} labels={labels} /></td>
            <td>{v.coverage}</td>
            <td className="num"><CarbonReportFigureView figure={v.perArea} labels={labels} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export default CarbonVariantTable;
