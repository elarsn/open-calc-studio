// Carbon estimate report model, print HTML and copied table
// (UI-SPEC-KLIMAT.md sections 5 and 6, package C).
import { beforeEach, describe, expect, it } from 'vitest';
import i18next from '@/i18n/config';
import { recalculateItems, getStaartBreakdown, getKostprijs } from '@/services/calculation/calculator';
import { calculateCarbon, calculateCarbonForBranch } from '@/services/carbon/carbonCalculation';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { formatUnit } from '@/i18n/formatUnit';
import { formatMoneyKeepZero } from '@/utils/formatting';
import type { CostItem, CostSchedule } from '@/types/costModel';
import type { CarbonAssignment } from '@/types/carbonModel';
import {
  buildCarbonReportModel,
  computeCarbonVariants,
  estimateExclVat,
  factorsTableTsv,
  tsvCell,
  safeHttpUrl,
  variantPathName,
  OUTSIDE_CHAPTERS_ID,
  type CarbonReportModel,
  type CarbonReportT,
} from '@/components/carbon/carbonReportModel';
import { buildCarbonReportHtml } from '@/components/carbon/carbonReportPrint';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'st', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'regel', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

const assignment = (factor: number, declaredUnit: CarbonAssignment['declaredUnit'], extra: Partial<CarbonAssignment> = {}): CarbonAssignment => ({
  factors: { 'A1-A3': factor }, declaredUnit, dataType: 'generic', source: '', sourceVersion: '', sourceDate: null, ...extra,
});

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

/**
 * h1 "Structure" complete: p1 with r1 (m³ → kg explicit conversion, own value,
 * empty source), r0 (explicit zero), rb (kg → ton built-in, with URL), labour,
 * equipment and a markup row.
 * h2 "Finishes" partial: p2 (r2 covered, r3 missing, r4 unit error), p3 bare post.
 */
function fixture(): CostItem[] {
  let order = 0;
  const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
  return recalculateItems([
    row({ id: 'h1', code: '10', rowType: 'chapter', description: 'Structure' }),
    row({ id: 'p1', parentId: 'h1', depth: 1, code: '10.1', rowType: 'begrotingspost', description: 'Slab', quantity: 1 }),
    row({ id: 'r1', parentId: 'p1', depth: 2, code: '10.1.1', description: 'Concrete', unit: 'm³', quantity: 14, materialPrice: 100, resourceType: 'materiaal',
      carbon: assignment(0.12, 'kg', { dataType: 'own', conversion: { fromUnit: 'm³', factor: 2400, note: 'density C30/37' } }) }),
    row({ id: 'r0', parentId: 'p1', depth: 2, code: '10.1.2', description: 'Reused bricks', unit: 'kg', quantity: 5, materialPrice: 1, resourceType: 'materiaal',
      carbon: assignment(0, 'kg', { source: 'Generic DB', note: 'reused, no new production' }) }),
    row({ id: 'rb', parentId: 'p1', depth: 2, code: '10.1.3', description: 'Rebar', unit: 'kg', quantity: 2000, materialPrice: 1, resourceType: 'materiaal',
      carbon: assignment(500, 'ton', { dataType: 'specific', source: 'Steel EPD', sourceVersion: 'v2', sourceDate: '2024-05-01', sourceUrl: 'https://example.org/epd' }) }),
    row({ id: 'rl', parentId: 'p1', depth: 2, code: '10.1.4', description: 'Labour', unit: 'uur', quantity: 8, laborPrice: 50, resourceType: 'arbeid' }),
    row({ id: 'rm', parentId: 'p1', depth: 2, code: '10.1.5', description: 'Crane', unit: 'dgn', quantity: 2, materialPrice: 300, resourceType: 'materieel' }),
    row({ id: 'rp', parentId: 'p1', depth: 2, code: '10.1.6', description: 'Site costs', unit: '%', quantity: 1, normQuantity: 0.05, percentageBase: 'running', resourceType: 'overig' }),
    row({ id: 'h2', code: '20', rowType: 'chapter', description: 'Finishes' }),
    row({ id: 'p2', parentId: 'h2', depth: 1, code: '20.1', rowType: 'begrotingspost', description: 'Cladding', quantity: 1 }),
    row({ id: 'r2', parentId: 'p2', depth: 2, code: '20.1.1', description: 'Steel sheet', unit: 'kg', quantity: 10, materialPrice: 4, resourceType: 'materiaal',
      carbon: assignment(2, 'kg', { source: 'Sheet EPD' }) }),
    row({ id: 'r3', parentId: 'p2', depth: 2, code: '20.1.2', description: 'Sealant', unit: 'kg', quantity: 3, materialPrice: 9, resourceType: 'materiaal' }),
    row({ id: 'r4', parentId: 'p2', depth: 2, code: '20.1.3', description: 'Panels', unit: 'm²', quantity: 2, materialPrice: 30, resourceType: 'materiaal', carbon: assignment(5, 'kg') }),
    row({ id: 'p3', parentId: 'h2', depth: 1, code: '20.2', rowType: 'begrotingspost', description: 'Lump sum', quantity: 1, normUnitPrice: 100 }),
  ]);
}

function schedule(extra: Partial<CostSchedule> = {}): CostSchedule {
  return {
    name: 'Demo', projectName: 'Demo house', projectNumber: 'EX-1', currency: 'EUR',
    carbon: { enabled: true },
    projectProperties: [{ id: 'bvo', name: 'BVO', value: 100, unit: 'm²' }],
    ...extra,
  } as unknown as CostSchedule;
}

const nb = (s: string) => s.replace(/[  ]/g, ' ');

function build(items: CostItem[], sched: CostSchedule, variants = computeCarbonVariants(items, sched)): CarbonReportModel {
  const t = i18next.getFixedT('en', 'carbon') as unknown as CarbonReportT;
  const tLang = i18next.getFixedT('en');
  return buildCarbonReportModel(items, sched, calculateCarbon(items, sched), {
    t, unit: (c) => formatUnit(c, tLang), money: (v) => formatMoneyKeepZero(v, 'EUR'), date: '2026-11-30',
  }, variants);
}

beforeEach(async () => { await i18next.changeLanguage('en'); });

describe('carbon report model', () => {
  it('header, scope and summary; the partial total and per m² carry the partial tag', () => {
    const items = fixture();
    const m = build(items, schedule());
    expect(m.title).toBe('Carbon estimate');
    expect(m.headerLine).toBe('Demo house · EX-1 · 2026-11-30');
    expect(m.scopeHeading).toBe('Scope');
    expect(m.scope).toMatch(/^This is a carbon estimate for early design stages\./);
    expect(m.empty).toBe(false);
    expect(m.summary.total.tag).toBe('partial');
    expect(nb(m.summary.total.value)).toBe('5,052');
    expect(nb(m.summary.total.unit)).toBe('kg CO₂e');
    expect(nb(m.summary.coverageLine)).toBe('4 of 7 rows have a factor · 2 missing · 1 with an error');
    expect(nb(m.summary.perArea!.label)).toBe('Per m² (BVO, 100 m²)');
    expect(m.summary.perArea!.figure).toEqual({ tag: 'partial', value: '50.5' });
    expect(m.summary.cost).toBe(formatMoneyKeepZero(getStaartBreakdown(items).aanneemsom + getStaartBreakdown(items).afronding, 'EUR'));
    expect(m.mixedIndicatorNotice).toBeNull();
    expect(m.variants).toBeNull();
  });

  it('per chapter: code, name, cost, carbon (partial tagged, never bare) and coverage', () => {
    const items = fixture();
    const m = build(items, schedule());
    const total = (id: string) => formatMoneyKeepZero(items.find((i) => i.id === id)!.total, 'EUR');
    expect(m.chapters.map((c) => ({ ...c, coverage: nb(c.coverage) }))).toEqual([
      { id: 'h1', code: '10', name: 'Structure', cost: total('h1'), carbon: { tag: null, value: '5,032' }, coverage: '3 of 3 rows' },
      { id: 'h2', code: '20', name: 'Finishes', cost: total('h2'), carbon: { tag: 'partial', value: '20' }, coverage: '1 of 4 rows' },
    ]);
    expect(items.find((i) => i.id === 'h1')!.total).toBeGreaterThan(0);
  });

  it('factors and sources: one line per covered row in tree order, "source missing" for an empty source', () => {
    const m = build(fixture(), schedule());
    expect(m.factors.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' ? nb(v) : v])))).toEqual([
      { id: 'r1', nr: '10.01.01', description: 'Concrete', quantity: '14.00', unit: 'm³', factor: '0.12', per: 'kg', conversion: '1 m³ = 2,400 kg', kg: '4,032', dataType: 'Own value', source: 'source missing', sourceUrl: null, note: '' },
      { id: 'r0', nr: '10.01.02', description: 'Reused bricks', quantity: '5.00', unit: 'kg', factor: '0', per: 'kg', conversion: '', kg: '0', dataType: 'Generic', source: 'Generic DB', sourceUrl: null, note: 'reused, no new production' },
      { id: 'rb', nr: '10.01.03', description: 'Rebar', quantity: '2,000.00', unit: 'kg', factor: '500', per: 'ton', conversion: '1 kg = 0.001 ton', kg: '1,000', dataType: 'Product-specific', source: 'Steel EPD, v2, 2024-05-01', sourceUrl: 'https://example.org/epd', note: '' },
      { id: 'r2', nr: '20.01.01', description: 'Steel sheet', quantity: '10.00', unit: 'kg', factor: '2', per: 'kg', conversion: '', kg: '20', dataType: 'Generic', source: 'Sheet EPD', sourceUrl: null, note: '' },
    ]);
  });

  it('assumptions: own values, explicit zero factors and explicit conversions with their basis (built-in pairs are not assumptions)', () => {
    const m = build(fixture(), schedule());
    expect(m.assumptions.map((a) => [a.id, nb(a.assumption), nb(a.basis)])).toEqual([
      ['r1', 'Own value', ''],
      ['r1', 'Conversion m³ → kg', '1 m³ = 2,400 kg (density C30/37)'],
      ['r0', 'Factor 0', 'reused, no new production'],
    ]);
  });

  it('missing and errors with reasons, in tree order; not counted = labour and equipment rows', () => {
    const m = build(fixture(), schedule());
    expect(m.gaps).toEqual([
      { id: 'r3', nr: '20.01.02', description: 'Sealant', reason: 'no factor' },
      { id: 'r4', nr: '20.01.03', description: 'Panels', reason: 'unit cannot be converted' },
      { id: 'p3', nr: '20.02', description: 'Lump sum', reason: 'cost but no resource rows' },
    ]);
    expect(m.notCountedCount).toBe(2);
    expect(m.notCountedLine).toBe('2 labour and equipment rows (outside A1–A3), markups, VAT and rounding.');
  });

  it('mixed indicators give a notice; no factor at all marks the report empty', () => {
    const items = fixture().map((i) => (i.id === 'r2' ? { ...i, carbon: { ...i.carbon!, indicator: 'GWP-total' as const } } : i));
    expect(build(items, schedule()).mixedIndicatorNotice).toBe('The factors use different indicators (Not stated, GWP-total). The sum mixes them and should be read with care.');
    const odd = items.map((i) => (i.id === 'r0' ? { ...i, carbon: { ...i.carbon!, indicator: 'GWP-xyz' as never } } : i));
    expect(build(odd, schedule()).mixedIndicatorNotice).toBe('The factors use different indicators (Not stated, unknown indicator, GWP-total). The sum mixes them and should be read with care.');
    const none = fixture().map((i) => ({ ...i, carbon: undefined }));
    const m = build(none, schedule());
    expect(m.empty).toBe(true);
    expect(m.summary.total.tag).toBe('missing');
    expect(m.summary.total.value).toBe('');
    expect(m.emptyText).toMatch(/^No row has carbon data yet/);
  });

  it('untrusted provenance of the wrong types does not throw and never renders [object Object]', () => {
    const hostile = {
      factors: { 'A1-A3': 2 }, declaredUnit: 'kg', dataType: 5, source: { evil: true }, sourceVersion: null, sourceDate: 20240101,
      note: ['x'], sourceUrl: { href: 'https://x' }, sourceItemId: 7, conversion: null, indicator: 'GWP-GHG',
    };
    const items = fixture().map((i) => (i.id === 'r2' ? { ...i, carbon: hostile as unknown as CarbonAssignment } : i));
    const m = build(items, schedule());
    const row = m.factors.find((r) => r.id === 'r2')!;
    expect(row).toMatchObject({ dataType: '—', source: 'source missing', note: '', sourceUrl: null, kg: '20' });
    expect(JSON.stringify(m)).not.toContain('[object Object]');
    expect(buildCarbonReportHtml(m)).not.toContain('[object Object]');
    expect(factorsTableTsv(m)).not.toContain('[object Object]');
    // A whole carbon field of the wrong type is an error row, not a crash.
    const broken = fixture().map((i) => (i.id === 'r2' ? { ...i, carbon: 'nonsense' as unknown as CarbonAssignment } : i));
    expect(build(broken, schedule()).gaps.find((g) => g.id === 'r2')!.reason).toBe('carbon data cannot be read');
  });

  it('monetary invariance: deep-frozen inputs, every total and unit price unchanged', () => {
    const items = fixture();
    const before = items.map((i) => [i.id, i.total, i.unitPrice]);
    const sched = schedule({ branchesEnabled: true, branches: [{ id: 'main', name: 'main', parentId: null }], activeBranchId: 'main' });
    deepFreeze(items); deepFreeze(sched);
    expect(() => build(items, sched)).not.toThrow();
    expect(items.map((i) => [i.id, i.total, i.unitPrice])).toEqual(before);
  });
});

describe('variant rows', () => {
  function variantFixture(): CostItem[] {
    let order = 0;
    const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
    return recalculateItems([
      row({ id: 'h', code: '1', rowType: 'chapter', description: 'Chapter' }),
      row({ id: 'p', parentId: 'h', depth: 1, rowType: 'begrotingspost', description: 'Post', quantity: 1 }),
      row({ id: 'rm', parentId: 'p', depth: 2, description: 'Base', unit: 'kg', quantity: 10, normUnitPrice: 1, resourceType: 'materiaal', carbon: assignment(1, 'kg', { source: 'S' }) }),
      row({ id: 'ra', parentId: 'p', depth: 2, description: 'Option A', unit: 'kg', quantity: 10, normUnitPrice: 5, resourceType: 'materiaal', branchId: 'A', carbon: assignment(2, 'kg', { source: 'S' }) }),
      row({ id: 'rb', parentId: 'p', depth: 2, description: 'Option B', unit: 'kg', quantity: 10, normUnitPrice: 7, resourceType: 'materiaal', branchId: 'B' }),
    ]);
  }
  const branches = [{ id: 'main', name: 'main', parentId: null }, { id: 'A', name: 'Option A', parentId: 'main' }, { id: 'B', name: 'Option B', parentId: 'main' }];

  it('cost from variantCalculatedItems and carbon from calculateCarbonForBranch, per variant; the active one is marked', () => {
    const items = variantFixture();
    const sched = schedule({ branchesEnabled: true, branches, activeBranchId: 'A' });
    const data = computeCarbonVariants(items, sched)!;
    expect(data.map((d) => d.branchId)).toEqual(['main', 'A', 'B']);
    for (const d of data) {
      const calc = variantCalculatedItems(items, { ...sched, activeBranchId: d.branchId });
      const b = getStaartBreakdown(calc);
      expect(d.costExclVat).toBe(b.aanneemsom + b.afronding);
      expect(d.costExclVat).toBe(estimateExclVat(items, { ...sched, activeBranchId: d.branchId }));
      expect(d.carbon.total).toEqual(calculateCarbonForBranch(items, sched, d.branchId).total);
    }
    expect(data.map((d) => d.costExclVat)).toEqual([10, 60, 80]);
    const m = build(items, sched, data);
    expect(m.variants!.map((v) => [v.name, v.active, v.carbon, nb(v.coverage)])).toEqual([
      ['main', false, { tag: null, value: '10' }, '1 of 1 rows'],
      ['Option A', true, { tag: null, value: '30' }, '2 of 2 rows'],
      ['Option B', false, { tag: 'partial', value: '10' }, '1 of 2 rows'],
    ]);
    expect(m.variants![1].perArea).toEqual({ tag: null, value: '0.3' });
    expect(m.variants![2].perArea.tag).toBe('partial');
    expect(m.headerLine).toBe('Demo house · EX-1 · variant Option A · 2026-11-30');
    const html = buildCarbonReportHtml(m);
    expect(html).toContain('<strong>Option A (active)</strong>');
  });

  it('hidden when variants are off', () => {
    const items = variantFixture();
    const sched = schedule({ branchesEnabled: false, branches, activeBranchId: 'A' });
    expect(computeCarbonVariants(items, sched)).toBeNull();
    expect(build(items, sched).variants).toBeNull();
    expect(buildCarbonReportHtml(build(items, sched))).not.toContain('Variants');
  });
});

describe('print HTML and copied table', () => {
  const evil = (items: CostItem[]) => items.map((i) => (i.id === 'r2'
    ? { ...i, description: '<script>alert(1)</script> "A" & B', carbon: { ...i.carbon!, source: '<img src=x onerror=alert(1)> & "src"', note: '=HYPERLINK("http://x")', sourceUrl: 'javascript:alert(1)' } }
    : i.id === 'rb' ? { ...i, description: '+cmd', carbon: { ...i.carbon!, note: '@SUM(A1)' } }
      : i.id === 'r0' ? { ...i, description: '-2+3' } : i));

  it('escapes every untrusted value; a javascript: URL is not a link; the scope text is always printed', () => {
    const m = build(evil(fixture()), schedule());
    const html = buildCarbonReportHtml(m);
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &quot;A&quot; &amp; B');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;src&quot;');
    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/href="javascript/i);
    expect(html).toContain('<a class="url" href="https://example.org/epd">');
    expect(html).toContain(m.scope);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('script')).toHaveLength(0);
    expect(doc.querySelectorAll('a')).toHaveLength(1);
    expect(doc.querySelectorAll('table caption').length).toBeGreaterThanOrEqual(5);
    expect(doc.querySelector('th[scope="col"]')).not.toBeNull();
    // The partial total is printed with its tag.
    expect(doc.querySelector('table.summary td')!.textContent).toMatch(/^partial 5,052/);
  });

  it('copied cells starting with =, +, -, @ are neutralised; formatted numbers are not', () => {
    const m = build(evil(fixture()), schedule());
    const lines = factorsTableTsv(m).split('\n').map((l) => l.split('\t'));
    expect(lines[0]).toEqual(['No.', 'Description', 'Quantity', 'Unit', 'Factor', 'per', 'Conversion', 'kg CO₂e', 'Data type', 'Source, version, date', 'Note']);
    const byNr = Object.fromEntries(lines.slice(1).map((l) => [l[0], l]));
    expect(byNr['20.01.01'][10]).toBe(`'=HYPERLINK("http://x")`);
    expect(byNr['10.01.03'][1]).toBe("'+cmd");
    expect(byNr['10.01.03'][10]).toBe("'@SUM(A1)");
    expect(byNr['10.01.02'][1]).toBe("'-2+3");
    expect(lines).toHaveLength(5);
    expect(tsvCell('-0.5', true)).toBe('-0.5');
    expect(tsvCell('-0.5')).toBe("'-0.5");
    expect(tsvCell('\tx')).toBe(' x'); // whitespace before a non-formula character is not a formula
    expect(tsvCell('a\tb\nc')).toBe('a b c');
  });
});

describe('copy guard (formula injection)', () => {
  it('neutralises formula starts after leading whitespace, control characters and quotes, and a leading quote', () => {
    const guarded: Array<[string, string]> = [
      ['=1+1', "'=1+1"],
      ['+1', "'+1"],
      ['-1', "'-1"],
      ['@SUM(A1)', "'@SUM(A1)"],
      ['"=HYPERLINK(""http://x"",""y"")"', `'"=HYPERLINK(""http://x"",""y"")"`],
      ['"abc', `'"abc`],
      ['"plain text"', `'"plain text"`],
      ['   =1', "'   =1"],
      ['\n=1', "' =1"],
      ['\r\n+1', "' +1"],
      ['\t@x', "' @x"],
      ['\u0007=1', "'\u0007=1"],
      ['\u00a0=1', "'\u00a0=1"],
      ["'=1", "''=1"],
      [' "=1', `' "=1`],
      ['\uff1d1', "'\uff1d1"],
      ['\uff0b1', "'\uff0b1"],
      ['\uff0d1', "'\uff0d1"],
      ['\uff20x', "'\uff20x"],
      [' \uff1d1', "' \uff1d1"],
      ['"\tx', `'" x`],
    ];
    for (const [input, expected] of guarded) expect([input, tsvCell(input)]).toEqual([input, expected]);
    for (const plain of ['plain', '1-2', 'a=b', 'Steel EPD, v2', '']) expect(tsvCell(plain)).toBe(plain);
  });

  it('leaves genuine formatter numbers in numeric columns untouched', () => {
    expect(tsvCell('-1,234', true)).toBe('-1,234');
    expect(tsvCell('-0.5', true)).toBe('-0.5');
    const items = fixture().map((i) => (i.id === 'r2' ? { ...i, carbon: { ...i.carbon!, factors: { 'A1-A3': -2 } } } : i));
    const line = factorsTableTsv(build(items, schedule())).split('\n').find((l) => l.startsWith('20.01.01'))!.split('\t');
    expect(line[4]).toBe('-2');
    expect(line[7]).toBe('-20');
  });

  it('tabs and line breaks in real row values keep every copied line at the same cell count', () => {
    const items = fixture().map((i) => (i.id === 'r2'
      ? { ...i, description: 'two\tcolumns\nand lines', carbon: { ...i.carbon!, note: 'a\r\nb\tc', source: 'src\tx' } }
      : i));
    const lines = factorsTableTsv(build(items, schedule())).split('\n');
    expect(lines).toHaveLength(5);
    for (const line of lines) expect(line.split('\t')).toHaveLength(11);
  });
});

describe('print HTML escaping (attribute contexts)', () => {
  it('a data: URL is not a link; a quote in an http URL cannot leave the href; the lang attribute cannot be broken out of', () => {
    expect(safeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeHttpUrl(' JavaScript:alert(1)')).toBeNull();
    const items = fixture().map((i) => (i.id === 'r2' ? { ...i, carbon: { ...i.carbon!, sourceUrl: 'data:text/html,<b>x</b>' } }
      : i.id === 'rb' ? { ...i, carbon: { ...i.carbon!, sourceUrl: 'https://example.org/a"onmouseover="alert(1)' } } : i));
    const html = buildCarbonReportHtml(build(items, schedule()), 'sv" onload="alert(1)');
    expect(html).not.toMatch(/href="data:/i);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.documentElement.getAttributeNames()).toEqual(['lang']);
    expect(doc.documentElement.getAttribute('lang')).toBe('sv" onload="alert(1)');
    const links = [...doc.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0].getAttributeNames()).toEqual(['class', 'href']);
    expect(links[0].getAttribute('href')).toBe('https://example.org/a"onmouseover="alert(1)');
    expect(doc.querySelectorAll('[onmouseover], [onload], script')).toHaveLength(0);
  });
});

describe('variant names and untrusted values outside item.carbon', () => {
  const branches = [
    { id: 'main', name: 'main', parentId: null },
    { id: 's1', name: 'Optionsgrupp 1', parentId: 'main' },
    { id: 'a1', name: 'Option A', parentId: 's1' },
    { id: 's2', name: 'Optionsgrupp 2', parentId: 'main' },
    { id: 'a2', name: 'Option A', parentId: 's2' },
    { id: 'x', name: { evil: 1 }, parentId: 'main' },
  ];

  it('the name is the path from below the root; the root keeps its own name', () => {
    expect(variantPathName('main', branches)).toBe('main');
    expect(variantPathName('s1', branches)).toBe('Optionsgrupp 1');
    expect(variantPathName('a1', branches)).toBe('Optionsgrupp 1 / Option A');
    expect(variantPathName('a2', branches)).toBe('Optionsgrupp 2 / Option A');
    expect(variantPathName('x', branches)).toBe('x');
    expect(variantPathName('loop', [{ id: 'loop', name: 'L', parentId: 'loop2' }, { id: 'loop2', name: 'M', parentId: 'loop' }])).toMatch(/L/);
    const sched = schedule({ branchesEnabled: true, branches: branches as never, activeBranchId: 'a1' });
    const m = build(fixture(), sched);
    expect(m.variants!.map((v) => v.name)).toEqual(['main', 'Optionsgrupp 1', 'Optionsgrupp 1 / Option A', 'Optionsgrupp 2', 'Optionsgrupp 2 / Option A', 'x']);
    expect(m.headerLine).toBe('Demo house · EX-1 · variant Optionsgrupp 1 / Option A · 2026-11-30');
  });

  it('an object as area name, active variant id, project name or branch name never shows as [object Object]', () => {
    const sched = schedule({
      projectName: { a: 1 } as never, projectNumber: ['x'] as never, name: 'Fallback',
      branchesEnabled: true, branches: branches as never, activeBranchId: { id: 'a1' } as never,
      carbon: { enabled: true, areaPropertyId: 'bvo' },
      projectProperties: [{ id: 'bvo', name: { n: 'BVO' }, value: 100, unit: 'm²' }] as never,
    });
    const m = build(fixture(), sched);
    expect(nb(m.summary.perArea!.label)).toBe('Per m² (, 100 m²)');
    expect(m.headerLine).toBe('Fallback · all variants · 2026-11-30'); // an unusable active id reads as no variant chosen
    const html = buildCarbonReportHtml(m);
    for (const out of [JSON.stringify(m), html, factorsTableTsv(m)]) expect(out).not.toContain('[object');
  });
});

describe('figures without a number, in the model and the print HTML', () => {
  /** E: only an error row (plus a covered row in variant A); N: only labour; M: only a missing row. */
  function gFixture(): CostItem[] {
    let order = 0;
    const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
    return recalculateItems([
      row({ id: 'hE', code: 'E', rowType: 'chapter', description: 'Errors only' }),
      row({ id: 'pE', parentId: 'hE', depth: 1, rowType: 'begrotingspost', description: 'Post E', quantity: 1 }),
      row({ id: 'rE', parentId: 'pE', depth: 2, description: 'Panel', unit: 'm²', quantity: 2, normUnitPrice: 3, resourceType: 'materiaal', carbon: assignment(5, 'kg') }),
      row({ id: 'rA', parentId: 'pE', depth: 2, description: 'Option row', unit: 'kg', quantity: 5, normUnitPrice: 1, resourceType: 'materiaal', branchId: 'A', carbon: assignment(1, 'kg', { source: 'S' }) }),
      row({ id: 'hN', code: 'N', rowType: 'chapter', description: 'Nothing applicable' }),
      row({ id: 'pN', parentId: 'hN', depth: 1, rowType: 'begrotingspost', description: 'Post N', quantity: 1 }),
      row({ id: 'rL', parentId: 'pN', depth: 2, description: 'Labour', unit: 'uur', quantity: 4, laborPrice: 50, resourceType: 'arbeid' }),
      row({ id: 'hM', code: 'M', rowType: 'chapter', description: 'Missing only' }),
      row({ id: 'pM', parentId: 'hM', depth: 1, rowType: 'begrotingspost', description: 'Post M', quantity: 1 }),
      row({ id: 'rM', parentId: 'pM', depth: 2, description: 'Sealant', unit: 'kg', quantity: 1, normUnitPrice: 2, resourceType: 'materiaal' }),
    ]);
  }
  const gSchedule = () => schedule({ branchesEnabled: true, branches: [{ id: 'main', name: 'main', parentId: null }, { id: 'A', name: 'Option A', parentId: 'main' }], activeBranchId: 'main' });

  it('error-only chapter: error tag, no digit; nothing applicable: empty; nothing covered: missing tag; partial variant: tag and figure', () => {
    const m = build(gFixture(), gSchedule());
    expect(m.chapters.map((c) => [c.code, c.carbon])).toEqual([
      ['E', { tag: 'error', value: '' }],
      ['N', { tag: null, value: '' }],
      ['M', { tag: 'missing', value: '' }],
    ]);
    expect(m.summary.total).toMatchObject({ tag: 'missing', value: '' });
    expect(m.variants!.find((v) => v.branchId === 'A')!.carbon).toEqual({ tag: 'partial', value: '5' });

    const doc = new DOMParser().parseFromString(buildCarbonReportHtml(m), 'text/html');
    const table = (caption: string) => [...doc.querySelectorAll('table')].find((t) => t.querySelector('caption')?.textContent === caption)!;
    const kgCell = (code: string) => [...table('By chapter').querySelectorAll('tbody tr')].find((tr) => tr.firstElementChild!.textContent === code)!.children[3];
    expect(kgCell('E').innerHTML).toBe('<span class="tag">error</span>');
    expect(kgCell('N').innerHTML).toBe('');
    expect(kgCell('M').innerHTML).toBe('<span class="tag">missing</span>');
    const total = table('Summary').querySelector('td')!;
    expect(total.innerHTML).toBe('<span class="tag">missing</span>');
    expect(total.textContent).not.toMatch(/\d/);
    // The coverage sentence is ordinary text, not a right-aligned number cell.
    expect(table('Summary').querySelectorAll('td')[1].className).toBe('');
    const variantA = [...table('Variants').querySelectorAll('tbody tr')].find((tr) => tr.textContent!.startsWith('Option A'))!;
    expect(nb(variantA.children[2].textContent!)).toBe('partial 5');
  });
});

describe('integration round: texts, rows outside chapters, odd variant trees, overflow', () => {
  it('one reason per error code and per missing reason', () => {
    const extra = (p: Partial<CostItem> & { id: string }) => mkItem({ parentId: 'p2', depth: 2, resourceType: 'materiaal', unit: 'kg', quantity: 1, ...p });
    const items = recalculateItems([
      ...fixture(),
      extra({ id: 'xs', code: 'S', unit: 'm²', carbon: assignment(1, 'kg', { conversion: { fromUnit: 'm³', factor: 2 } }) }),
      extra({ id: 'xq', code: 'Q', quantity: '3' as never, carbon: assignment(1, 'kg') }),
      extra({ id: 'xn', code: 'N', quantity: 1e308, carbon: assignment(1e10, 'kg') }),
      extra({ id: 'xg', code: 'G', carbon: { ...assignment(1, 'kg'), factors: { A4: 1 } } }),
      extra({ id: 'xi', code: 'I', carbon: 'nonsense' as never }),
    ]);
    const reasons = Object.fromEntries(build(items, schedule()).gaps.map((g) => [g.id, g.reason]));
    expect(reasons).toEqual({
      r3: 'no factor',
      r4: 'unit cannot be converted',
      xs: 'the conversion was entered for another unit',
      xq: "the row's quantity or price is not a number",
      xn: 'the result is too large to show',
      xg: 'no factor for the stage',
      xi: 'carbon data cannot be read',
      p3: 'cost but no resource rows',
    });
  });

  it('column headers come from the report.col keys', () => {
    const l = build(fixture(), schedule()).labels.col;
    expect([l.kg, l.dataType, l.coverage, l.perArea, l.assumption, l.estimate])
      .toEqual(['kg\u00a0CO₂e', 'Data type', 'Coverage', 'kg\u00a0CO₂e/m²', 'Assumption', 'Estimate excl. VAT']);
    const html = buildCarbonReportHtml(build(fixture(), schedule({ branchesEnabled: true, branches: [{ id: 'main', name: 'main', parentId: null }] })));
    expect(html).toContain('<th scope="col" class="num">Estimate excl. VAT</th>');
    expect(html).toContain('<th scope="col">Assumption</th>');
  });

  function withRootRows(extra: Array<Partial<CostItem> & { id: string }>): CostItem[] {
    let order = 100;
    return recalculateItems([...fixture(), ...extra.map((p) => mkItem({ sortOrder: order++, resourceType: 'materiaal', unit: 'kg', ...p }))]);
  }

  it('"Rows outside chapters": one last row so the chapter rows add up to the summary (carbon and direct cost)', () => {
    const items = withRootRows([
      { id: 'x1', code: 'X1', description: 'Loose steel', quantity: 3, normUnitPrice: 10, carbon: assignment(2, 'kg', { source: 'S' }) },
      { id: 'x2', code: 'X2', description: 'Loose sealant', quantity: 2, normUnitPrice: 5 },
      { id: 'xt', rowType: 'tekstregel', description: 'A note' },
    ]);
    const m = build(items, schedule());
    expect(m.chapters.map((c) => c.id)).toEqual(['h1', 'h2', OUTSIDE_CHAPTERS_ID]);
    const out = m.chapters[2];
    const cost = (id: string) => items.find((i) => i.id === id)!.total;
    expect({ ...out, coverage: nb(out.coverage) }).toEqual({
      id: OUTSIDE_CHAPTERS_ID, code: '', name: 'Rows outside chapters',
      cost: formatMoneyKeepZero(cost('x1') + cost('x2'), 'EUR'),
      carbon: { tag: 'partial', value: '6' }, coverage: '1 of 2 rows',
    });
    expect(cost('x1')).toBe(30);
    // Carbon: 5,032 + 20 + 6 = the partial total 5,058.
    expect(m.summary.total).toMatchObject({ tag: 'partial', value: '5,058' });
    // Direct cost: the chapter rows sum to the root rows' cost (getKostprijs).
    expect(cost('h1') + cost('h2') + cost('x1') + cost('x2')).toBe(getKostprijs(items));
    expect(nb(m.summary.coverageLine)).toBe('5 of 9 rows have a factor · 3 missing · 1 with an error');
    const doc = new DOMParser().parseFromString(buildCarbonReportHtml(m), 'text/html');
    const last = [...doc.querySelectorAll('table')].find((t) => t.querySelector('caption')?.textContent === 'By chapter')!.querySelector('tbody tr:last-child')!;
    expect(nb(last.textContent!)).toContain('Rows outside chapters');
    expect(last.children[3].innerHTML).toBe('<span class="tag">partial</span> 6');
  });

  it('"Rows outside chapters" follows the tagging rules and is absent without root resource rows', () => {
    expect(build(fixture(), schedule()).chapters.map((c) => c.id)).toEqual(['h1', 'h2']);
    expect(build(withRootRows([{ id: 'xt', rowType: 'tekstregel', description: 'Only text' }]), schedule()).chapters.map((c) => c.id)).toEqual(['h1', 'h2']);
    const complete = build(withRootRows([{ id: 'x1', quantity: 3, carbon: assignment(2, 'kg', { source: 'S' }) }]), schedule()).chapters[2];
    expect(complete.carbon).toEqual({ tag: null, value: '6' });
    const missing = build(withRootRows([{ id: 'x2', quantity: 2 }]), schedule()).chapters[2];
    expect(missing.carbon).toEqual({ tag: 'missing', value: '' });
    const error = build(withRootRows([{ id: 'x3', unit: 'm²', quantity: 2, carbon: assignment(2, 'kg') }]), schedule()).chapters[2];
    expect(error.carbon).toEqual({ tag: 'error', value: '' });
    const labour = build(withRootRows([{ id: 'x4', quantity: 2, laborPrice: 10, resourceType: 'arbeid', unit: 'uur' }]), schedule()).chapters[2];
    expect(labour.carbon).toEqual({ tag: null, value: '' });
    expect(labour.coverage).toBe(''); // nothing applicable: no "0 of 0 rows"
  });

  it('variant paths through every resolvable ancestor; only "main" is left out', () => {
    const branches = [
      { id: 'main', name: 'main', parentId: null },
      { id: 'a', name: 'Option A', parentId: 'main' },
      { id: 'r2', name: 'Second root', parentId: null },
      { id: 'c2', name: 'Child', parentId: 'r2' },
      { id: 's3', name: 'Orphan set', parentId: 'gone' },
      { id: 'c3', name: 'Opt', parentId: 's3' },
      { id: 'g3', name: 'Deep', parentId: 'c3' },
    ];
    expect(variantPathName('main', branches)).toBe('main');
    expect(variantPathName('a', branches)).toBe('Option A');
    expect(variantPathName('r2', branches)).toBe('Second root');
    expect(variantPathName('c2', branches)).toBe('Second root / Child');
    expect(variantPathName('s3', branches)).toBe('Orphan set');
    expect(variantPathName('c3', branches)).toBe('Orphan set / Opt');
    expect(variantPathName('g3', branches)).toBe('Orphan set / Opt / Deep');
    expect(variantPathName('unknown', branches)).toBe('unknown');
    expect(variantPathName('l1', [{ id: 'l1', name: 'L1', parentId: 'l2' }, { id: 'l2', name: 'L2', parentId: 'l1' }])).toBe('L2 / L1');
  });

  it('copy guard: NUL, VT and FF inside a cell become spaces, and do not hide a formula start', () => {
    const [NUL, VT, FF] = [0, 11, 12].map((c) => String.fromCharCode(c));
    expect(tsvCell(`a${NUL}b${VT}c${FF}d`)).toBe('a b c d');
    expect(tsvCell(`${NUL}=1`)).toBe("' =1");
    expect(tsvCell(`${VT}${FF}+1`)).toBe("' +1");
    const items = fixture().map((i) => (i.id === 'r2' ? { ...i, description: `x${NUL}y${VT}z${FF}w` } : i));
    for (const line of factorsTableTsv(build(items, schedule())).split('\n')) {
      expect(line.split('\t')).toHaveLength(11);
      expect(line).not.toMatch(/[\u0000\u000b\u000c]/);
    }
  });

  it('an aggregate whose sum overflows shows the error tag and no number, in the model and the print', () => {
    let order = 0;
    const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
    const items = recalculateItems([
      row({ id: 'h', code: 'H', rowType: 'chapter', description: 'Huge' }),
      row({ id: 'p', parentId: 'h', depth: 1, rowType: 'begrotingspost', description: 'Post', quantity: 1 }),
      row({ id: 'a', parentId: 'p', depth: 2, unit: 'kg', quantity: 1e308, resourceType: 'materiaal', carbon: assignment(1, 'kg', { source: 'S' }) }),
      row({ id: 'b', parentId: 'p', depth: 2, unit: 'kg', quantity: 1e308, resourceType: 'materiaal', carbon: assignment(1, 'kg', { source: 'S' }) }),
    ]);
    const result = calculateCarbon(items, schedule());
    expect(result.total.status).toBe('complete');
    expect(result.total.kgCO2e).toBe(Infinity);
    const m = build(items, schedule());
    expect(m.chapters[0].carbon).toEqual({ tag: 'error', value: '' });
    expect(m.summary.total).toMatchObject({ tag: 'error', value: '' });
    expect(m.summary.perArea!.figure).toEqual({ tag: 'error', value: '' });
    const doc = new DOMParser().parseFromString(buildCarbonReportHtml(m), 'text/html');
    const tables = [...doc.querySelectorAll('table')];
    const summary = tables.find((t) => t.querySelector('caption')?.textContent === 'Summary')!;
    expect(summary.querySelector('td')!.innerHTML).toBe('<span class="tag">error</span>');
    const chapterKg = tables.find((t) => t.querySelector('caption')?.textContent === 'By chapter')!.querySelector('tbody tr')!.children[3];
    expect(chapterKg.innerHTML).toBe('<span class="tag">error</span>');
    expect(doc.body.textContent).not.toMatch(/∞|Infinity|NaN/);
  });
});

describe('row numbers as the grid shows them, and empty coverage when nothing is applicable', () => {
  /** Two chapters (one with its own code, one without), nested posts, a text row; resource rows without codes. */
  function numbered(): CostItem[] {
    let order = 0;
    const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, resourceType: 'materiaal', unit: 'kg', ...p });
    return recalculateItems([
      row({ id: 'hA', code: '21', rowType: 'chapter', description: 'Shell' }),
      row({ id: 'pA', parentId: 'hA', depth: 1, rowType: 'begrotingspost', description: 'Walls', quantity: 1 }),
      row({ id: 'pAA', parentId: 'pA', depth: 2, rowType: 'begrotingspost', description: 'Inner walls', quantity: 1 }),
      row({ id: 'rA1', parentId: 'pAA', depth: 3, description: 'Concrete C25/30, delivered', quantity: 2, carbon: assignment(3, 'kg', { source: 'S' }) }),
      row({ id: 'rA2', parentId: 'pA', depth: 2, description: 'Sealant', quantity: 1 }),
      row({ id: 'tA', parentId: 'pA', depth: 2, rowType: 'tekstregel', description: 'A note' }),
      row({ id: 'rA3', parentId: 'pA', depth: 2, description: 'Own estimate', quantity: 1, carbon: assignment(4, 'kg', { dataType: 'own', source: 'Own' }) }),
      row({ id: 'hB', rowType: 'chapter', description: 'Finishes' }),
      row({ id: 'pB', parentId: 'hB', depth: 1, rowType: 'begrotingspost', description: 'Floors', quantity: 1 }),
      row({ id: 'rB1', parentId: 'pB', depth: 2, description: 'Tiles', unit: 'm²', quantity: 1, carbon: assignment(5, 'kg') }),
      row({ id: 'hL', code: '99', rowType: 'chapter', description: 'Labour only' }),
      row({ id: 'pL', parentId: 'hL', depth: 1, rowType: 'begrotingspost', description: 'Work', quantity: 1 }),
      row({ id: 'rL', parentId: 'pL', depth: 2, description: 'Fitter', unit: 'uur', quantity: 3, laborPrice: 40, resourceType: 'arbeid' }),
    ]);
  }

  it('uses the grid\'s number (recalculateItems `nr`) in every table, the chapter code where the chapter has one', () => {
    const items = numbered();
    // What the grid's "No." column shows (GridCell: item.nr).
    expect(Object.fromEntries(items.map((i) => [i.id, i.nr]))).toEqual({
      hA: '21', pA: '21.01', pAA: '21.01.01', rA1: '21.01.01.01', rA2: '21.01.02', tA: '', rA3: '21.01.03',
      hB: '02', pB: '02.01', rB1: '02.01.01', hL: '99', pL: '99.01', rL: '99.01.01',
    });
    const m = build(items, schedule());
    expect(m.chapters.map((c) => [c.id, c.code])).toEqual([['hA', '21'], ['hB', '02'], ['hL', '99']]);
    expect(m.factors.map((r) => [r.nr, r.description])).toEqual([['21.01.01.01', 'Concrete C25/30, delivered'], ['21.01.03', 'Own estimate']]);
    expect(m.assumptions.map((a) => [a.nr, a.assumption])).toEqual([['21.01.03', 'Own value']]);
    expect(m.gaps.map((g) => [g.nr, g.reason])).toEqual([['21.01.02', 'no factor'], ['02.01.01', 'unit cannot be converted']]);

    const tsv = factorsTableTsv(m).split('\n').slice(1).map((l) => l.split('\t').slice(0, 2));
    expect(tsv).toEqual([['21.01.01.01', 'Concrete C25/30, delivered'], ['21.01.03', 'Own estimate']]);
    const doc = new DOMParser().parseFromString(buildCarbonReportHtml(m), 'text/html');
    const firstCells = (caption: string) => [...[...doc.querySelectorAll('table')].find((t) => t.querySelector('caption')?.textContent === caption)!
      .querySelectorAll('tbody tr')].map((tr) => tr.children[0].textContent);
    expect(firstCells('By chapter')).toEqual(['21', '02', '99']);
    expect(firstCells('Factors and sources')).toEqual(['21.01.01.01', '21.01.03']);
    expect(firstCells('Assumptions')).toEqual(['21.01.03']);
    expect(firstCells('Missing and errors')).toEqual(['21.01.02', '02.01.01']);
  });

  it('under a variant the number is the variant\'s, as the grid shows it', () => {
    let order = 0;
    const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, resourceType: 'materiaal', unit: 'kg', ...p });
    const items = recalculateItems([
      row({ id: 'h', code: '1', rowType: 'chapter', description: 'C' }),
      row({ id: 'p', parentId: 'h', depth: 1, rowType: 'begrotingspost', description: 'P', quantity: 1 }),
      row({ id: 'rB', parentId: 'p', depth: 2, description: 'Only in B', quantity: 1, branchId: 'B', carbon: assignment(1, 'kg', { source: 'S' }) }),
      row({ id: 'rA', parentId: 'p', depth: 2, description: 'Only in A', quantity: 1, branchId: 'A', carbon: assignment(1, 'kg', { source: 'S' }) }),
    ]);
    expect(items.find((i) => i.id === 'rA')!.nr).toBe('1.01.02');
    const sched = schedule({ branchesEnabled: true, branches: [{ id: 'main', name: 'main', parentId: null }, { id: 'A', name: 'A', parentId: 'main' }, { id: 'B', name: 'B', parentId: 'main' }], activeBranchId: 'A' });
    expect(variantCalculatedItems(items, sched).find((i) => i.id === 'rA')!.nr).toBe('1.01.01');
    expect(build(items, sched).factors.map((r) => r.nr)).toEqual(['1.01.01']);
  });

  it('nothing applicable: an empty coverage cell (chapter, rows outside chapters, variant) and the empty-state text in the summary', () => {
    const m = build(numbered(), schedule());
    expect(m.chapters.map((c) => [c.id, nb(c.coverage)])).toEqual([['hA', '2 of 3 rows'], ['hB', '0 of 1 rows'], ['hL', '']]);
    expect(m.chapters[2].carbon).toEqual({ tag: null, value: '' });
    const doc = new DOMParser().parseFromString(buildCarbonReportHtml(m), 'text/html');
    const chapterRow = (code: string) => [...[...doc.querySelectorAll('table')].find((t) => t.querySelector('caption')?.textContent === 'By chapter')!
      .querySelectorAll('tbody tr')].find((tr) => tr.children[0].textContent === code)!;
    expect(chapterRow('99').children[4].innerHTML).toBe('');
    expect(chapterRow('99').children[3].innerHTML).toBe('');
    expect(nb(chapterRow('21').children[4].textContent!)).toBe('2 of 3 rows');

    // Only labour, at the root as well, in a variant with nothing applicable.
    let order = 0;
    const row = (p: Partial<CostItem> & { id: string }) => mkItem({ sortOrder: order++, ...p });
    const labour = recalculateItems([
      row({ id: 'h', code: '1', rowType: 'chapter', description: 'Work' }),
      row({ id: 'p', parentId: 'h', depth: 1, rowType: 'begrotingspost', description: 'P', quantity: 1 }),
      row({ id: 'r', parentId: 'p', depth: 2, unit: 'uur', quantity: 2, laborPrice: 30, resourceType: 'arbeid' }),
      row({ id: 'x', unit: 'dgn', quantity: 1, materialPrice: 10, resourceType: 'materieel' }),
    ]);
    const sched = schedule({ branchesEnabled: true, branches: [{ id: 'main', name: 'main', parentId: null }], activeBranchId: 'main' });
    const lm = build(labour, sched);
    expect(lm.summary.coverageLine).toBe('No rows with carbon data yet');
    expect(lm.chapters.map((c) => [c.id, c.coverage, c.carbon])).toEqual([
      ['h', '', { tag: null, value: '' }],
      [OUTSIDE_CHAPTERS_ID, '', { tag: null, value: '' }],
    ]);
    expect(lm.variants!.map((v) => [v.name, v.coverage, v.carbon])).toEqual([['main', '', { tag: null, value: '' }]]);
    const ldoc = new DOMParser().parseFromString(buildCarbonReportHtml(lm), 'text/html');
    const tables = [...ldoc.querySelectorAll('table')];
    const summary = tables.find((t) => t.querySelector('caption')?.textContent === 'Summary')!;
    expect(summary.querySelectorAll('td')[1].textContent).toBe('No rows with carbon data yet');
    expect(ldoc.body.textContent).not.toContain('0 of 0');
    expect(tables.find((t) => t.querySelector('caption')?.textContent === 'Variants')!.querySelector('tbody tr')!.children[3].innerHTML).toBe('');
  });
});

describe('print layout (design review)', () => {
  it('prints in landscape; numeric columns never wrap, description and source take the width, only the URL may break anywhere', () => {
    const html = buildCarbonReportHtml(build(fixture(), schedule()));
    expect(html).toContain('@page { size: A4 landscape; margin: 12mm; }');
    expect(html).toContain('.carbon-print a.url { overflow-wrap: anywhere; }');
    expect(html).toContain('.carbon-print .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; width: 1%; }');
    expect(html).toContain('.carbon-print .wide { width: 30%; }');
    // N4: Description 22 %, Source 22 %, Note 16 %; text wraps between words, never hyphenated.
    expect(html).toContain('.carbon-print .desc { width: 22%; }');
    expect(html).toContain('.carbon-print .src { width: 22%; }');
    expect(html).toContain('.carbon-print .note { width: 16%; }');
    expect(html).toContain('.carbon-print .wide, .carbon-print .desc, .carbon-print .src, .carbon-print .note { hyphens: manual; overflow-wrap: break-word; word-break: normal; }');
    // N3: the summary is sized to its content; no percentage width on its cells.
    expect(html).toContain('.carbon-print table.summary { width: auto; max-width: 100%; }');
    expect(html).toContain('.carbon-print table.summary th, .carbon-print table.summary td { width: auto; }');
    expect(html).not.toContain('break-all');
    expect(html).not.toMatch(/hyphens:\s*auto/);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const summary = [...doc.querySelectorAll('table')].find((t) => t.querySelector('caption')?.textContent === 'Summary')!;
    expect(summary.className).toBe('summary');
    // Values right-aligned (num), the coverage sentence an ordinary cell.
    expect([...summary.querySelectorAll('td')].map((c) => c.className)).toEqual(['num', '', 'num', 'num']);
    const factors = [...doc.querySelectorAll('table')].find((t) => t.querySelector('caption')?.textContent === 'Factors and sources')!;
    const classes = (sel: string) => [...factors.querySelectorAll(sel)].map((c) => c.className);
    const expected = ['tight', 'desc', 'num', 'tight', 'num', 'tight', '', 'num', 'tight', 'src', 'note'];
    expect(classes('thead th')).toEqual(expected);
    for (const tr of factors.querySelectorAll('tbody tr')) expect([...tr.children].map((c) => c.className)).toEqual(expected);
    // The URL is the only element with the anywhere-break class.
    expect([...doc.querySelectorAll('.url')].map((a) => a.getAttribute('href'))).toEqual(['https://example.org/epd']);
  });
});
