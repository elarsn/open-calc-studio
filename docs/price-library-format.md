# Price library format

Open Calc Studio works with two kinds of price libraries:

- **Country libraries** (issue #93): built into the app, one per country. This guide describes their file format, so you can contribute one for your country.
- **Own libraries** (issue #104): files you import yourself, such as your company rates or a supplier price list. See [Own libraries](#own-libraries) below; they use the same JSON format, or a simple CSV/Excel table.

An estimate can use several libraries at once. In the library dialog (Budget → Price library) you switch each library on or off for the estimate you are working on.

## Where it lives

- One file per country: `src/data/price-libraries/<CC>.json`, where `<CC>` is the ISO 3166-1 alpha-2 code (`BE`, `IN`, `ES`, …).
- Register it in `src/data/price-libraries/index.ts`:

  ```ts
  import NL from './NL.json';
  import IN from './IN.json';

  export const PRICE_LIBRARY_FILES = { NL, [ENGLISH_LIBRARY]: EN, IN };
  ```

That is all. The country then shows up under "With a price library" in the library dialog, and estimates set to that country use it.

### The English library

Next to the Netherlands there is the **English library** (issue #86), `src/data/price-libraries/EN.json`, registered under the key `INT` (it is not a country). It holds the same 98 resources as the Dutch library, with English names and the same units (except paint, per m²), but **no prices**: no `defaultUnitPrice`, no `referenceUnitPrice`, no currency. Users enter their own prices or import a price list.

- **New estimates:** with the UI in Dutch a new estimate uses the Dutch library, in any other language the English library. Opened files keep their own choice; files without one stay Dutch.
- **Choosing it:** "English" is in the country list, under "With a price library", next to the Netherlands.
- **Countries without a library** get the English library too. The dialog says that the country has no library yet.
- The English sample estimate and the Portuguese one use the English library.
- Its catalogue ID is its `id`, `ocs-en`; article IDs look like `ocs-en:en-A.001`. Never change the `id` or the article `id`s.
- Once a country gets its own library, estimates for that country use it instead. Rows that were added from the English library keep their description and price.
- A country without a library never gets another country's prices.
- 2026.48.0 and older do not know `INT`: they open such an estimate with the Dutch library.

## File

```json
{
  "version": 1,
  "name": "India: example library",
  "region": "IN",
  "currency": "INR",
  "description": "What this library is, where the prices come from, and what users must check.",
  "resources": [
    {
      "id": "in-example-001",
      "code": "IN.EX.001",
      "description": "Excavation by machine, all kinds of soil",
      "unit": "m³",
      "resourceType": "materieel",
      "category": "Earth work",
      "defaultUnitPrice": null,
      "referenceUnitPrice": 210.5,
      "source": "Name of the price list or schedule of rates, edition and item number",
      "priceDate": "2023-04-01",
      "priceStatus": "unverified",
      "region": "IN",
      "currency": "INR",
      "vatBasis": "excl"
    }
  ]
}
```

(An illustration of the format: the article and price are made up.)

### Library fields

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Name of the library. **Together with `id` it forms every article ID: never change it once the library is released**, or price links in saved estimates break. |
| `id` | no | Stable catalogue ID. If present it is used instead of `name`; recommended for new libraries (for example `"oc-price-library-IN"`). |
| `version` | yes | Version of the file. Raise it when prices change; the price-update dialog compares versions. |
| `currency` | yes | ISO 4217 code of the prices (`EUR`, `INR`, …). Used when an article has no `currency` of its own. |
| `region` | yes | ISO 3166-1 alpha-2 code, the same as the file name. |
| `description` | yes | What the library is and what users must check before using it. |
| `resources` | yes | The articles. |

### Article fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes* | Unique within the file and stable over versions (it is part of the price link). *If missing, `code` is used. |
| `code` | yes | Code shown to the user. |
| `description` | yes | Name of the resource in the country's language. |
| `unit` | yes | One of the supported units below. Any other unit stays visible but cannot be added to an estimate until a conversion is defined; it is never silently treated as pieces. |
| `resourceType` | yes | `arbeid` (labour), `materiaal` (material), `materieel` (equipment), `onderaannemer` (subcontractor) or `overig` (other). |
| `category` | yes | Group shown on the left of the library dialog. |
| `defaultUnitPrice` | yes | The **verified** price per unit, or `null`. Only a verified price with a source and a reference date belongs here; the app copies it into the estimate. Must be a finite number ≥ 0. |
| `referenceUnitPrice` | no | An unverified indication. Shown as "unverified reference", never copied into the estimate. |
| `source` | yes | Where the price comes from: price list, schedule of rates, quotation, … |
| `priceDate` | yes | Reference date of the price (`YYYY-MM-DD`), or `null` when unknown. |
| `priceStatus` | no | `verified` or `unverified`. Recorded for reviewers; the app decides by `defaultUnitPrice`. |
| `vatBasis` | no | `excl`, `incl` or `unknown`. Recorded for reviewers; not yet used by the app. |
| `currency`, `region` | no | Per-article override of the library values. |

### Supported units

`uur` (hour), `dgn`/`dag` (day), `week`, `mnd` (month), `m`/`m1`, `m2`/`m²`, `m3`/`m³`, `kg`, `ton`, `km`, `st`/`stuk` (piece), `post`, `ls` (lump sum), `%`, `pm` (provisional), `keer` (times).

## Rules for a contribution

1. **No unverified price in `defaultUnitPrice`.** Put indications in `referenceUnitPrice` and leave `defaultUnitPrice` `null` until a source and reference date back it up. A missing price is better than a wrong one: users see "enter price" and check it.
2. Names in the language of the country.
3. Stable `id`s: never reuse or renumber them in a later version.
4. Make sure you may publish the prices (licence of the price list or schedule of rates) and name it in `source`.
5. Add a test like `src/test/dutchPriceLibrary.test.ts`: the file parses, IDs are unique, and only dated prices with a source are active.

## Own libraries

Import a file with **Price library → Import library…** in the library dialog. The app keeps it on this computer (desktop: `price-libraries.json` in the app-data folder; web: browser storage) and switches it on for the current estimate. Other estimates can switch it on too.

| You can | How |
|---|---|
| Import | *Import library…*: library JSON, CSV, Excel (`.xlsx`, `.xls`), a BMEcat/DICO catalogue (`.xml`) or a ZSX price list (`.zsx`, or `.xml` with `<Middel>` elements). *File → Import* has a **Price library** section with the same three entries (Excel / CSV / JSON, ZSX, BMEcat). A price list opened via *Import → New estimate → Excel / CSV* (codes and prices, no quantities) shows *Import as price library instead*. |
| Update | *New version…* next to the library (hover over it). The library keeps its catalogue ID, so price links in estimates stay valid, even when the new file has another name. The app lists the codes that are no longer in the new version; rows that use them keep their price. |
| Rename | *Rename*: only the name you see changes, not the catalogue ID. |
| Remove | *Remove*: the library leaves this computer. Rows in estimates keep their prices; estimates that use the library say it is missing. |

Article IDs follow the same rule as for country libraries: `<catalogue ID>:<article id>`. For a JSON file the catalogue ID is its `id`, else its `name`; for a table, BMEcat or ZSX file it is the file name without extension. Articles in a BMEcat or ZSX file keep their code as article id, so a newer price list keeps the links. Give a JSON library a stable `id` if you will send newer versions.

### JSON

The [library JSON format](#file) above. Only `resources` is required; `name`, `id`, `version` and `currency` are recommended.

Example: [`docs/examples/own-price-library.json`](examples/own-price-library.json).

### CSV and Excel

One header row, then one row per resource. The app recognises the columns by their header (English or Dutch, case and accents ignored). CSV may use `;`, `,` or tab between values; a price may use a decimal comma (`1.250,50`) or a decimal point (`1,250.50`).

| Column | Required | Headers it recognises | Meaning |
|---|---|---|---|
| Code | yes | `Code`, `Id`, `Item`, `Article code`, `Artikelcode` | Code of the resource; also its article ID. |
| Description | yes | `Description`, `Omschrijving`, `Name`, `Naam` | Name of the resource. |
| Unit | no | `Unit`, `Eenheid` | One of the [supported units](#supported-units). Empty: `st` (piece). |
| Price | no | `Price`, `Unit price`, `Rate`, `Cost`, `Prijs`, `Eenheidsprijs` | Price per unit. Empty: no price; the estimate asks for one. |
| Type | no | `Type`, `Resource type`, `Soort` | `labour`, `material`, `equipment`, `subcontractor`, `other` (or the Dutch words). Otherwise the app guesses from the category. |
| Category | no | `Category`, `Categorie`, `Group`, `Chapter`, `Section` | Group shown on the left of the library dialog. |
| Price date | no | `Price date`, `Date`, `Prijsdatum`, `Peildatum` | Reference date as `YYYY-MM-DD`. |
| Source | no | `Source`, `Bron` | Where the price comes from. Empty: the file name. |

Example: [`docs/examples/own-price-list.csv`](examples/own-price-list.csv). Open it in Excel and save it as `.xlsx` to try the Excel import.

A file without a code and a description column is refused with a message that lists the columns found, and a price that is not a number is refused with its row number. Nothing is imported then.

## Embodied carbon on an article (Stadsverkstad fork)

> Only in the Stadsverkstad fork (`elarsn/open-calc-studio`). Upstream releases ignore this block.

An article in a JSON library can carry an optional `carbon` block: emission factors in kg CO₂e per declared unit, with their source. The app uses it for its carbon estimate (stage A1–A3, early design stages). That estimate is not a certified LCA and not a climate declaration.

- Only the JSON format carries carbon: country libraries and own JSON libraries. CSV, Excel, BMEcat and ZSX imports have no carbon column.
- No built-in library carries carbon at present.
- The block is checked when the file is read. One invalid block rejects the whole file, with a message that starts `Catalogue article <id>:` and names the field. Nothing is imported then.

### Fields

| Field | Required | Rule |
|---|---|---|
| `factors` | yes | Object with at least one stage. Keys: `A1-A3`, `A4`, `A5`; any other key is rejected. Each value a finite number. Negative values are allowed. The app calculates `A1-A3` only. |
| `declaredUnit` | yes | The unit the factors are per. One of the accepted spellings below. |
| `conversion` | no | Absent, `null`, or an object `{ fromUnit, factor, note? }`. See below. |
| `dataType` | yes | `generic`, `specific` or `own`. |
| `source` | yes | Non-empty text (surrounding spaces are removed). |
| `sourceVersion` | yes | Text; may be empty (`""`). |
| `sourceDate` | yes | `null`, or a real calendar date written `YYYY-MM-DD` (`2026-02-30` is rejected). |
| `sourceItemId` | no | Text, e.g. an EPD registration number. |
| `sourceUrl` | no | An `http://` or `https://` address. Anything else is rejected. |
| `indicator` | no | `GWP-GHG`, `GWP-total` or `GWP-fossil`. |
| `note` | no | Text. |
| `catalogueId`, `libraryItemId`, `catalogueVersion` | no | Text. Replaced when a row takes the factor (see below). |
| `appliedAt` | no | A date-time the app can read. Replaced when a row takes the factor. |
| `locked` | no | `true` or `false`. Replaced by `false` when a row takes the factor. |

For the optional text fields and `indicator`, `null` means absent. Keys the app does not know are dropped, not rejected.

**Units.** Spelling is case-insensitive; surrounding spaces are ignored. Accepted: `st`/`stuk`, `m`/`m1`, `m²`/`m2`, `m³`/`m3`, `kg`, `ton`, `uur`, `dgn`/`dag`, `km`, `keer`, `ls`, `week`, `mnd`, `post`. `%` and `pm` are not physical units: they cannot be a declared unit, a conversion unit, or the unit of an article that carries carbon.

**The article's own `unit`.** An article with a `carbon` block must have `unit` written as text, in one of the accepted spellings. Without it the file is rejected; a carbon factor never rides on a missing or guessed unit.

**Conversion.** Needed when the declared unit differs from the article's unit and the two are not an exact built-in pair (kg/ton, m/km).

- `fromUnit` must be the article's own `unit` and must differ from `declaredUnit`.
- `factor` is the number of declared units per 1 article unit, a finite number greater than 0. Example: `2400` kg per m³.
- `note` is optional text: what the factor is based on, e.g. a density.

A declared unit that differs from the article's unit without a conversion or built-in pair is not rejected when the file is read. A row that takes such a factor shows a unit error in the estimate and is not counted until the user enters a conversion.

### Example

Made-up product, price and figures; the names are not real sources.

```json
{
  "id": "example-carbon-library",
  "name": "Example library with carbon",
  "version": "2026-12",
  "currency": "SEK",
  "resources": [
    {
      "id": "ex-concrete-01",
      "code": "EX.01",
      "description": "Example concrete, ready-mixed",
      "unit": "m³",
      "resourceType": "materiaal",
      "category": "Concrete",
      "defaultUnitPrice": 1500,
      "source": "Example supplier quotation",
      "priceDate": "2026-11-01",
      "carbon": {
        "factors": { "A1-A3": 0.12 },
        "declaredUnit": "kg",
        "conversion": { "fromUnit": "m³", "factor": 2400, "note": "Density, example value" },
        "dataType": "generic",
        "source": "Example dataset",
        "sourceVersion": "1.0",
        "sourceDate": "2026-01-15",
        "sourceItemId": "EX-0001",
        "sourceUrl": "https://example.org/dataset/EX-0001",
        "indicator": "GWP-GHG",
        "note": "Illustration of the format only."
      }
    }
  ]
}
```

A row of 10 m³ from this article gets 10 × 2 400 × 0.12 = 2 880 kg CO₂e.

### What happens in the estimate

- Picking the article in the resource picker adds a row that gets its own copy of the validated block, in the same step as the price: one **Undo** removes both.
- In that copy `catalogueId` and `catalogueVersion` are the library's own, `libraryItemId` is the article ID, `appliedAt` is the time of the pick, and `locked` is `false`.
- The row's copy is self-contained: it stays when the library changes or is removed.
- Price updates (**Review price updates**) do not refresh carbon. Refreshing carbon from a newer library version is a later step.
- The project file does not store the library's carbon block; it stores the row's copy. See [the .ifcCalc format](ifccalc-formaat.md#klimaatgegevens-carbon-stadsverkstad-fork).

## Column preview and MCP (2026.48.0)

For CSV/Excel, **Import library…** shows a column preview before saving.
Choose the fields for each column; code and description are required. The app
remembers a successful mapping for exactly the same headers (up to 20 layouts,
without storing preview rows in that cache). Cancelling saves nothing.
Supported fields are `code`, `description`, `unit`, `unitPrice`, `type`,
`category`, `priceDate`, `source`, `currency` and `vatBasis`; use `ignore` for
other columns. Resource types accept the native names and English names such
as `labour`, `material`, `equipment`, `subcontractor` and `other`.
VAT basis (`excl`, `incl`, `unknown`) is metadata, not a price conversion.

The same library store is available through MCP `app_command`, or the hosted
`calc_run_action`, with these action names:

- `libraries.list`: lists own libraries, available built-in countries and the
  active selection.
- `libraries.import`: `fileName` and `content` (JSON/CSV/BMEcat/ZSX text), or
  `dataBase64` (binary Excel). Optional `columnMapping` is an array with one
  field per source column; `updateId` preserves the catalogue ID on re-import.
  Passing `replace: true` is required to replace any existing library.
- `libraries.select`: optional `country` (ISO country code) and `keys`, for
  example `["country", "own:company-rates"]`, for the open estimate.
- `libraries.rename`: `id` and `name`; article IDs remain unchanged.
- `libraries.remove`: `id`; existing estimate rows keep their prices.

Importing through MCP saves the library but does not activate it or change
estimate rows. Select it explicitly, then use the existing `pricing.preview`
and `pricing.apply` workflow to review and apply compatible price changes.
These actions require the running app, as do the other `app_command` actions;
they are not an independent headless file-store API.
