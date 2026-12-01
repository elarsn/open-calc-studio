import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNewEstimateSchedule, defaultCurrency } from '@/services/settings/defaultCurrency';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { effectiveTarieven, getGrandTotal, recalculateItems } from '@/services/calculation/calculator';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { openImportResult } from '@/services/file/openProject';
import { buildXtbImport } from '@/services/importers/xtbImporter';
import { importCuf } from '@/services/importers/cufImporter';
import { importGaeb } from '@/services/importers/gaebImporter';
import { useAppStore } from '@/state/appStore';
import { useFileOperations } from '@/hooks/useFileOperations';
import { createSiteAppTools } from '@/services/mcp/siteAppTools';
import i18next from '@/i18n/config';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { CostItem, CostSchedule } from '@/types/costModel';

// Every stub in this file is undone after each test; vitest also isolates test
// files, so nothing set here reaches another file.
afterEach(() => {
  vi.unstubAllEnvs();
});

const env = import.meta.env as Record<string, unknown>;
const SEK = () => vi.stubEnv('VITE_DEFAULT_CURRENCY', 'SEK');

describe('defaultCurrency: build configuration', () => {
  it('is EUR in the test environment, which loads no .env file with the variable', () => {
    expect(env.VITE_DEFAULT_CURRENCY).toBeUndefined();
    expect(defaultCurrency()).toBe('EUR');
    expect(createNewEstimateSchedule().currency).toBe('EUR');
  });

  it('follows VITE_DEFAULT_CURRENCY for a new estimate schedule', () => {
    SEK();
    expect(defaultCurrency()).toBe('SEK');
    expect(createNewEstimateSchedule().currency).toBe('SEK');
  });

  it('never changes createDefaultSchedule, the base importers build on', () => {
    expect(createDefaultSchedule().currency).toBe('EUR');
    SEK();
    expect(createDefaultSchedule().currency).toBe('EUR');
  });

  it('only changes the currency of the default schedule', () => {
    SEK();
    // Ids and GUIDs are random per call, so they are left out of the comparison.
    const strip = (s: CostSchedule) => {
      const { id: _id, ifcGuid: _guid, currency, projectProperties, ...rest } = s;
      return { currency, rest, properties: (projectProperties ?? []).map(({ id: _p, ...p }) => p) };
    };
    const fresh = strip(createNewEstimateSchedule());
    const base = strip(createDefaultSchedule());
    expect([fresh.currency, base.currency]).toEqual(['SEK', 'EUR']);
    expect(fresh.rest).toEqual(base.rest);
    expect(fresh.properties).toEqual(base.properties);
  });

  it('is back to EUR after the stub is removed', () => {
    SEK();
    vi.unstubAllEnvs();
    expect(defaultCurrency()).toBe('EUR');
  });

  it.each([
    ['sek', 'SEK'],
    [' SEK ', 'SEK'],
    ['usd', 'USD'],
  ])('normalises %j to %s', (value, expected) => {
    vi.stubEnv('VITE_DEFAULT_CURRENCY', value);
    expect(defaultCurrency()).toBe(expected);
  });

  it.each(['', '   ', 'SEKK', 'SE', '12X', 'S€K', 'kronor'])('falls back to EUR for %j', (value) => {
    vi.stubEnv('VITE_DEFAULT_CURRENCY', value);
    expect(defaultCurrency()).toBe('EUR');
  });

  it('falls back to EUR for a value that is not a string', () => {
    const before = env.VITE_DEFAULT_CURRENCY;
    try {
      env.VITE_DEFAULT_CURRENCY = 42;
      expect(defaultCurrency()).toBe('EUR');
      env.VITE_DEFAULT_CURRENCY = true;
      expect(defaultCurrency()).toBe('EUR');
    } finally {
      if (before === undefined) delete env.VITE_DEFAULT_CURRENCY;
      else env.VITE_DEFAULT_CURRENCY = before;
    }
  });

  it('accepts what Intl accepts: a well-formed but unassigned code passes', () => {
    // Intl only checks the shape of a currency code (three letters), not
    // whether ISO 4217 assigns it, so the Intl check never rejects a value
    // that already passed /^[A-Z]{3}$/. Pinned here so a change is noticed.
    expect(() => new Intl.NumberFormat('en', { style: 'currency', currency: 'XQZ' })).not.toThrow();
    vi.stubEnv('VITE_DEFAULT_CURRENCY', 'XQZ');
    expect(defaultCurrency()).toBe('XQZ');
  });

  it('never throws and always returns a code Intl can format', () => {
    for (const value of ['', 'SEK', 'sek', 'SEKK', '12X', 'XQZ', '€', '\u0000ab']) {
      vi.stubEnv('VITE_DEFAULT_CURRENCY', value);
      const code = defaultCurrency();
      expect(code).toMatch(/^[A-Z]{3}$/);
      expect(() => new Intl.NumberFormat('en', { style: 'currency', currency: code })).not.toThrow();
    }
  });
});

const GAEB_CHF = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3">
  <PrjInfo><NamePrj>P</NamePrj><Cur>CHF</Cur></PrjInfo>
  <Award><DP>83</DP><BoQ><BoQBody><Itemlist><Item RNoPart="0010"><Qty>1</Qty><QU>m3</QU>
    <Description><CompleteText><OutlineText><OutlTxt><TextOutlTxt><p>X</p></TextOutlTxt></OutlTxt></OutlineText></CompleteText></Description>
  </Item></Itemlist></BoQBody></BoQ></Award>
</GAEB>`;
const CUF_NO_CURRENCY = '<?xml version="1.0"?><CUF><PROJECTGEGEVENS PROJECTNAAM="Dutch"/></CUF>';

describe('defaultCurrency: newEstimate and newFile', () => {
  const initial = useAppStore.getState();
  let ops: ReturnType<typeof useFileOperations>;
  let node: HTMLDivElement;
  let root: Root;

  function Harness() { ops = useFileOperations(); return null; }

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('en');
    useAppStore.setState(initial, true);
    node = document.createElement('div');
    document.body.append(node);
    root = createRoot(node);
    await act(async () => root.render(<Harness />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });

  const active = () => useAppStore.getState().documents.find(doc => doc.id === useAppStore.getState().activeDocumentId)!;

  it('newEstimate starts a new estimate in the configured currency', async () => {
    SEK();
    await act(async () => ops.newEstimate());
    expect(useAppStore.getState().schedule.currency).toBe('SEK');
    expect(active().schedule?.currency).toBe('SEK');
  });

  it.each(['en', 'nl', 'sv'])('newEstimate keeps the library country newFile gives for %s', async (language) => {
    SEK();
    await act(async () => { await i18next.changeLanguage(language); });
    await act(async () => ops.newFile());
    const viaNewFile = useAppStore.getState().schedule.priceCountry;
    await act(async () => ops.newEstimate());
    expect(useAppStore.getState().schedule.priceCountry).toBe(viaNewFile);
    expect(viaNewFile).toBeTruthy();
  });

  it('newFile still starts in EUR', async () => {
    SEK();
    await act(async () => ops.newFile());
    expect(useAppStore.getState().schedule.currency).toBe('EUR');
  });

  // The Backstage imports call newFile() and then merge the file's schedule.
  it('newFile followed by a currency-less import stays EUR', async () => {
    SEK();
    const cuf = importCuf(CUF_NO_CURRENCY);
    expect(cuf.schedule.currency).toBeUndefined();
    await act(async () => ops.newFile());
    useAppStore.getState().setSchedule(cuf.schedule);
    expect(useAppStore.getState().schedule.currency).toBe('EUR');
  });

  it('newFile followed by an import that states its currency keeps it', async () => {
    SEK();
    await act(async () => ops.newFile());
    useAppStore.getState().setSchedule(importGaeb(GAEB_CHF).schedule);
    expect(useAppStore.getState().schedule.currency).toBe('CHF');
  });

  it('without the variable newEstimate gives EUR and the same document as newFile', async () => {
    const snapshot = () => {
      const state = useAppStore.getState();
      const doc = active();
      const { id: _id, ifcGuid: _guid, projectProperties, ...schedule } = state.schedule;
      return {
        doc: { fileName: doc.fileName, filePath: doc.filePath, isModified: doc.isModified },
        schedule,
        properties: (projectProperties ?? []).map(({ id: _p, ...p }) => p),
        items: state.items.map(({ id: _i, ifcGuid: _g, ...item }) => item),
      };
    };
    await act(async () => ops.newFile());
    const viaNewFile = snapshot();
    useAppStore.setState(initial, true);
    await act(async () => ops.newEstimate());
    const viaNewEstimate = snapshot();
    expect(viaNewEstimate.schedule.currency).toBe('EUR');
    expect(viaNewEstimate).toEqual(viaNewFile);
  });
});

describe('defaultCurrency: the assistant tool calc_new_budget', () => {
  const initial = useAppStore.getState();
  beforeEach(() => { useAppStore.setState(initial, true); });

  it('starts a new estimate in the configured currency', async () => {
    SEK();
    await createSiteAppTools().run('calc_new_budget', { fileName: 'Tillbyggnad' });
    expect(useAppStore.getState().schedule.currency).toBe('SEK');
    expect(useAppStore.getState().documents.map(doc => doc.fileName)).toEqual(['Tillbyggnad']);
  });

  it('starts in EUR without the variable', async () => {
    await createSiteAppTools().run('calc_new_budget', {});
    expect(useAppStore.getState().schedule.currency).toBe('EUR');
  });
});

describe('defaultCurrency: imports keep what they gave before', () => {
  const initial = useAppStore.getState();
  beforeEach(() => { useAppStore.setState(initial, true); });

  async function emptyXtb() {
    const SQL = await initSqlJs({ locateFile: () => createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm') });
    const db = new SQL.Database();
    db.run(`CREATE TABLE Begrotingen (Naam TEXT, Datum TEXT, Omschrijving TEXT, NettoTotaal REAL, BrutoTotaal REAL, TotaalUren REAL);
      INSERT INTO Begrotingen VALUES ('Dutch XTB', '2026-01-01', '', 0, 0, 0);
      CREATE TABLE BegrotingsRegels (Id TEXT, ParentId TEXT, Regelnummer INTEGER, Type INTEGER, CalculatieCode TEXT, Omschrijving TEXT, Multipliciteit REAL);
      CREATE TABLE Kostenposten (Id TEXT, MiddelId TEXT, Hoeveelheid REAL, Eenheidsprijs REAL, NettoArbeid REAL, NettoMateriaal REAL, NettoMaterieel REAL, NettoOnderaanneming REAL, NettoTotaal REAL, ProductieFactor REAL, Uren REAL);
      CREATE TABLE Middelen (MiddelId TEXT, MiddelCode TEXT, Omschrijving TEXT, Eenheid TEXT, NormUren REAL, UurNormType INTEGER, EenheidsprijsMateriaal REAL, EenheidsprijsMaterieel REAL, EenheidsprijsOnderaanneming REAL);
      CREATE TABLE Elementen (Id TEXT, Eenheid TEXT, Hoeveelheid REAL, NettoTotaal REAL);`);
    return buildXtbImport(db as never);
  }

  it('labels an XTB import EUR, with and without the variable', async () => {
    expect((await emptyXtb()).schedule.currency).toBe('EUR');
    SEK();
    const result = await emptyXtb();
    expect(result.schedule.name).toBe('Dutch XTB');
    expect(result.schedule.currency).toBe('EUR');
  });

  it('opens an import without a currency through openImportResult in EUR', () => {
    SEK();
    const cuf = importCuf(CUF_NO_CURRENCY);
    expect(cuf.schedule.currency).toBeUndefined();
    openImportResult(cuf, 'dutch');
    expect(useAppStore.getState().schedule.currency).toBe('EUR');
    openImportResult({ schedule: { name: 'Bare' }, items: [], warnings: [] }, 'bare');
    expect(useAppStore.getState().schedule.currency).toBe('EUR');
  });

  it('keeps the currency an imported file states', () => {
    SEK();
    openImportResult(importGaeb(GAEB_CHF), 'swiss');
    expect(useAppStore.getState().schedule.currency).toBe('CHF');
    openImportResult({ schedule: { name: 'Norwegian', currency: 'NOK' }, items: [], warnings: [] }, 'nok');
    expect(useAppStore.getState().schedule.currency).toBe('NOK');
  });
});

describe('defaultCurrency: amounts are never touched', () => {
  const sample = deserializeProject(readFileSync(resolve(process.cwd(), 'public/data/sample-en.ifcCalc'), 'utf8'));

  function totals(schedule: CostSchedule, items: CostItem[]): { grand: number; rows: number[] } {
    const recalculated = recalculateItems(structuredClone(items), effectiveTarieven(schedule), schedule.priceRounding);
    return { grand: getGrandTotal(recalculated), rows: recalculated.map(item => item.total) };
  }

  it('gives identical totals for the default items whatever the build default is', () => {
    const items = createDefaultItems();
    const eur = totals(createNewEstimateSchedule(), items);
    SEK();
    const sek = totals(createNewEstimateSchedule(), items);
    expect(sek).toEqual(eur);
  });

  it('gives identical totals for a priced estimate whatever the schedule currency is', () => {
    const eur = totals({ ...sample.schedule, currency: 'EUR' }, sample.items);
    SEK();
    const sek = totals({ ...sample.schedule, currency: defaultCurrency() }, sample.items);
    expect(eur.grand).toBeGreaterThan(0);
    expect(sek).toEqual(eur);
  });

  it('keeps the currency of a saved EUR file when the build default is SEK', () => {
    const json = serializeProject({ ...createDefaultSchedule(), currency: 'EUR' }, createDefaultItems());
    SEK();
    const reopened = deserializeProject(json);
    expect(reopened.schedule.currency).toBe('EUR');
    expect(JSON.parse(serializeProject(reopened.schedule, reopened.items)).schedule.currency).toBe('EUR');
  });

  it('keeps the bundled sample estimate in EUR', () => {
    SEK();
    const reread = deserializeProject(readFileSync(resolve(process.cwd(), 'public/data/sample-en.ifcCalc'), 'utf8'));
    expect(reread.schedule.currency).toBe('EUR');
  });
});
