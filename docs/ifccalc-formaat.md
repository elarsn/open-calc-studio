# Het .ifcCalc-bestandsformaat

Dit document is de referentie voor het Open Calc Studio-werkbestand
(`.ifcCalc`, ook leesbaar als `.ocs`/`.json`/`.ifcx` met dezelfde inhoud):
wat erin zit, hoe versies werken en wat de compatibiliteitsgaranties zijn.

## Wat is een .ifcCalc-bestand?

Een `.ifcCalc`-bestand is een **JSON-document** (UTF-8) met het complete
project: de begroting zelf plus alles eromheen. Top-level structuur:

| Veld | Type | Sinds | Inhoud |
|---|---|---|---|
| `version` | string | altijd | Formaatversie `major.minor.patch` (zie hieronder) |
| `schedule` | object | 1.0 | Projectgegevens: naam, projectnummer, opdrachtgever, status, tarieven (A/B/C), staart-instellingen, `projectInfo` (kengetallen zoals BVO), `branches` |
| `items` | array | 1.0 | Alle begrotingsregels (zie *CostItem*) in hiërarchische volgorde |
| `resourceLibrary` | array | 2.0 | Middelenbibliotheek van het project |
| `companyInfo` | object | 1.0 | Bedrijfsgegevens (naam, logo, adres) voor rapportages |
| `spreadsheets` | object | 2.1 | Spreadsheet-bladen `{ sheets, activeSheetId }` (verving `subSheets[]` uit 2.0) |
| `offerte` | object? | 2.0 | Offertedocument (secties, teksten, afbeeldingen) |
| `snapshots` | array? | 2.1 | Projectsnapshots (versies binnen het bestand) |
| `createdAt` / `modifiedAt` | string | 1.0 | ISO-tijdstempels |

### CostItem (begrotingsregel)

Elke regel heeft `id`, `parentId` (hiërarchie), `sortOrder`, `depth`,
`rowType`, omschrijving/code/eenheid, hoeveelheden en prijzen. Kernvelden:

- `rowType`: `chapter` · `begrotingspost` · `bewakingspost` · `regel` ·
  `tekstregel` · `witregel` · `staart_*` (staartkosten als rijen)
- Normcalculatie (op `regel`): `quantity` (aantal), `normQuantity` (norm),
  `normFactor`/`normDivisor` (capaciteit), `normUnitPrice` (prijs/middel),
  `laborPrice` (loon per eenheid), `tariefGroep` (A/B/C)
- `resourceType`: `arbeid` · `materiaal` · `materieel` · `onderaannemer` ·
  `overig` — bepaalt de kolom in UI-2 en de AK-over-OA-grondslag
- `staartPercentage` op `staart_*`-rijen; `verrekenbaar` op hoofdstukken
- `ifcGuid`: koppeling naar IFC-export
- `history` (optioneel, sinds 2.2): wijzigingshistorie van de regel — per
  veldwijziging `{ field, oldValue, newValue, timestamp, user }` (de Windows-
  gebruiker die de wijziging deed). Snelle opeenvolgende bewerkingen van
  hetzelfde veld worden samengevoegd; maximaal 200 entries per regel.
- `carbon` (optioneel, alleen in de Stadsverkstad-fork, op `regel`):
  klimaattoewijzing met emissiefactoren en hun herkomst. Zie
  [Klimaatgegevens](#klimaatgegevens-carbon-stadsverkstad-fork).

**Invariant:** de `items`-array staat altijd in hiërarchische volgorde
(kinderen aaneengesloten onder hun ouder, staartregels achteraan). De app
normaliseert dit bij elke herberekening; ook oudere/bewerkte bestanden
worden bij openen automatisch in deze volgorde gezet.

### Klimaatgegevens (`carbon`, Stadsverkstad-fork)

> Deze velden bestaan alleen in de Stadsverkstad-fork
> (`elarsn/open-calc-studio`), niet in uitgaven van upstream. Zie de
> [forknotitie](#forknotitie-stadsverkstad) bij het versiebeleid.

De fork rekent naast de kosten een klimaatraming in kg CO₂e, alleen fase
A1–A3, voor vroege ontwerpfasen. Het resultaat is geen gecertificeerde LCA en
geen klimaatverklaring. Alle velden zijn optioneel. Een begroting waarin
klimaat nooit is aangezet, heeft nergens een `carbon`-sleutel. Typen in code:
`src/types/carbonModel.ts`.

#### `carbon` op een CostItem (`CarbonAssignment`)

Hoort op `regel`-rijen. Een `carbon`-veld op een hoofdstuk of post wordt
genegeerd. Bij openen wordt het veld **niet** gevalideerd: de berekening leest
het defensief. Een vorm die niet bruikbaar is, geeft op die regel een fout
(code `invalid-assignment`) en nooit een getal.

| Veld | Type | Verplicht | Betekenis |
|---|---|---|---|
| `factors` | object, sleutels `"A1-A3"`, `"A4"`, `"A5"`, waarde number | ja | kg CO₂e per gedeclareerde eenheid, per levenscyclusfase. Een ontbrekende fase heeft geen factor (niet nul). Negatieve waarden zijn toegestaan. De app rekent en bewerkt in deze versie alleen `A1-A3`. |
| `declaredUnit` | string (`CostUnit`) | ja | Eenheid waarvoor de factoren gelden. Niet `%` of `pm`. |
| `conversion` | object of `null` | nee | Omrekening van de regeleenheid naar `declaredUnit` (zie hieronder). Afwezig of `null`: geen omrekening nodig. |
| `dataType` | `"generic"` · `"specific"` · `"own"` | ja | Generiek (gemiddelde uit een database), productspecifiek (bijv. uit een EPD) of eigen waarde. |
| `source` | string | ja | Naam van de bron. Mag leeg zijn; de regel telt dan mee en het rapport meldt "bron ontbreekt". |
| `sourceVersion` | string | ja | Versie van de bron; mag leeg zijn. |
| `sourceDate` | string `JJJJ-MM-DD` of `null` | ja | Datum van de brongegevens; `null` als onbekend. |
| `sourceItemId` | string | nee | ID van het item in de bron, bijv. een EPD-registratienummer. |
| `sourceUrl` | string | nee | Link naar de bron. Alleen `http`/`https` wordt als link getoond. |
| `catalogueId` | string | nee | Catalogus-ID van de bibliotheek waar de factoren vandaan komen. |
| `libraryItemId` | string | nee | ID van het bibliotheekartikel (`ResourceLibraryItem.id`), zoals `PriceOrigin.itemId`. |
| `catalogueVersion` | string | nee | Versie van die bibliotheek op het moment van overnemen. |
| `indicator` | `"GWP-GHG"` · `"GWP-total"` · `"GWP-fossil"` | nee | Indicator waarin de factoren zijn uitgedrukt. Afwezig: niet opgegeven. |
| `note` | string | nee | Vrije notitie. |
| `appliedAt` | string (ISO-tijd) | nee | Moment waarop de toewijzing op de regel kwam. |
| `locked` | boolean | nee | `true`: een bibliotheekartikel vervangt deze toewijzing niet. Niet zichtbaar in de app. |

`conversion` (`CarbonUnitConversion`):

| Veld | Type | Verplicht | Betekenis |
|---|---|---|---|
| `fromUnit` | string (`CostUnit`) | ja | Eenheid van de regel toen de omrekening werd ingevoerd. |
| `factor` | number > 0 | ja | Gedeclareerde eenheden per 1 regeleenheid, bijv. `2400` (kg per m³). |
| `note` | string | nee | Onderbouwing, bijv. "dichtheid beton". |

Een omrekening telt alleen als `fromUnit` gelijk is aan de huidige eenheid van
de regel. Anders is de regel in fout (`stale-conversion`). Gelijke eenheden en
de vaste paren kg/ton en m/km hebben geen omrekening nodig. Er wordt nooit een
omrekening aangenomen.

Voorbeeld (verzonnen waarden):

```json
"carbon": {
  "factors": { "A1-A3": 0.12 },
  "declaredUnit": "kg",
  "conversion": { "fromUnit": "m³", "factor": 2400, "note": "dichtheid, voorbeeld" },
  "dataType": "generic",
  "source": "Voorbeelddataset",
  "sourceVersion": "1.0",
  "sourceDate": "2026-01-15",
  "appliedAt": "2026-11-28T09:30:00.000Z"
}
```

#### `carbon` op `schedule` (`CarbonSettings`)

| Veld | Type | Verplicht | Betekenis |
|---|---|---|---|
| `enabled` | boolean | ja | Klimaat aan of uit voor deze begroting. Afwezige `carbon` betekent uit. |
| `areaPropertyId` | string · `null` · afwezig | nee | Referentieoppervlak voor kg CO₂e/m², zie hieronder. |

`areaPropertyId` kent drie toestanden:

- **afwezig**: automatisch. Het eerste kengetal in `schedule.projectProperties`
  met de naam `BVO`, eenheid m² en een waarde groter dan 0. Is er geen, dan
  geen waarde per m².
- **`null`**: bewust geen oppervlak; geen waarde per m².
- **een id**: dat kengetal, als het eenheid m² en een waarde groter dan 0 heeft.
  Anders geen waarde per m². Er wordt dan niet teruggevallen op `BVO`.

De eerste keer aanzetten schrijft `{ "enabled": true }`. Uitzetten schrijft
`enabled: false` en laat de rest staan, ook de klimaatgegevens op de regels.

#### `carbon` op artikelen in `resourceLibrary`

`ResourceLibraryItem` kent hetzelfde optionele `carbon`-veld. In een
bibliotheekbestand (JSON) wordt het bij inlezen streng gevalideerd; zie
[Price library format](price-library-format.md#embodied-carbon-on-an-article-stadsverkstad-fork).
De `resourceLibrary`-lijst in een `.ifcCalc`-bestand wordt bij opslaan opnieuw
opgebouwd uit de prijsherkomst van de regels en bevat **geen** `carbon`. De
`carbon` op de regel zelf is de zelfstandige vastlegging.

## Versiebeleid

Het `version`-veld identificeert het **formaat** (los van de app-versie).
Huidige formaatversie: **2.4.0** — één bron van waarheid in code:
`FILE_FORMAT_VERSION` in `src/services/file/fileService.ts` (de MCP-server
spiegelt deze waarde).

Regels:

1. **Elke wijziging aan het formaat → versie omhoog** en een regel in de
   versiehistorie hieronder. Releasenotes van de app vermelden de
   formaatversie wanneer die wijzigt.
2. **minor/patch omhoog = additief.** Nieuwe optionele velden. Oudere
   bestanden blijven leesbaar en worden bij openen automatisch gemigreerd
   (de migratieladder in `deserializeProject`).
3. **major omhoog = breaking.** Oudere apps kunnen het bestand niet veilig
   lezen. De app weigert bestanden met een hogere major dan hij kent, met
   de melding dat een update nodig is — er wordt nooit "half" geopend of
   bij opslaan stilletjes data weggegooid.
4. **Openen is altijd achterwaarts compatibel**: elk ouder bestand (t/m de
   eerste versies zonder `version`-veld) opent in de huidige app en wordt
   stapsgewijs naar het huidige formaat gemigreerd. Opslaan gebeurt altijd
   in het huidige formaat.

### Forknotitie (Stadsverkstad)

> De [klimaatvelden](#klimaatgegevens-carbon-stadsverkstad-fork) bestaan in
> de Stadsverkstad-fork onder formaatversie **2.4.0**, zonder versiebump. Dat
> wijkt bewust af van regel 1: een bestaande upstreamtest legt `2.4.0` vast en
> de fork past geen bestaande tests aan. De velden zijn optioneel en
> additief. De versiebump hoort bij een bijdrage aan upstream.

## Versiehistorie

| Formaat | Wijziging | Migratie bij openen |
|---|---|---|
| *(geen veld)* | Vroege exports met alleen `schedule`+`items` | behandeld als 1.x → volledige v1→v2-migratie |
| **1.x** | `isChapter`-boolean, `resources[]` per post, `rowType: 'normal'` | `isChapter`→`rowType:'chapter'`, `normal`→`begrotingspost`, normvelden aangevuld |
| **2.0.0** | Datamodel v2: `rowType`-enum, normvelden, `resourceType`, `tariefGroep`, `resourceLibrary`, `subSheets[]`, `offerte` | `subSheets[]` → `spreadsheets`-object; `projectInfo`/`branches` aangevuld; legacy `schedule.staartRows` → `staart_*`-rijen |
| **2.1.0** | `spreadsheets`-object (bladen + actief blad), `projectInfo` (kengetallen) op schedule, `branches`-velden, `snapshots` | — |
| **2.4.0** *(huidig)* | `priceOrigin` op regels; gebruikte bronartikelen in `resourceLibrary`; PDF/IFC-revisiemetadata en verificatiestatus bij PDF-meetimport | Additief; oude regels zonder bronrecord blijven bruikbaar maar worden niet automatisch aan een nieuwe catalogus gekoppeld |
| **2.4.0** *(Stadsverkstad-fork)* | Optioneel `carbon` op `regel` (factoren, eenheid, omrekening, herkomst) en op `schedule` (aan/uit, referentieoppervlak). Geen versiebump, zie [forknotitie](#forknotitie-stadsverkstad) | Geen; bestanden zonder klimaat openen en worden opgeslagen zonder `carbon` |
| **2.3.0** | `quantityOrigin` op CostItem: bewaarde bronidentiteit, bestandsnaam, pagina/objectselectie, berekening, eenheid en koppelwaarde | Additief; oudere koppelingen worden uit aanwezige bronnen gelezen en krijgen een vastlegging wanneer ze opnieuw gekoppeld worden |
| **2.2.0** | `history` op CostItem: wijzigingshistorie per regel (veld, oud/nieuw, tijd, Windows-gebruiker) | — (additief; oudere bestanden hebben geen historie) |

## Klimaatgegevens en compatibiliteit (Stadsverkstad-fork)

- **Oude bestanden** openen en worden opgeslagen zonder wijziging. Zolang
  klimaat nooit is aangezet, schrijft de app geen `carbon`-sleutel.
- **Een bestand met klimaatgegevens in een oudere app** (zonder klimaatcode):
  getest via de eigen functies van de app voor openen, bewerken en opslaan.
  `carbon` op regels en `schedule.carbon` blijven behouden bij openen en
  opslaan, bij wijzigen van hoeveelheid, omschrijving of eenheid, bij
  herberekenen, bij kopiëren en plakken (de kopie neemt `carbon` mee), in
  snapshots en bij ongedaan maken en opnieuw. De oudere app toont de gegevens
  niet en houdt ze niet bij. Wijzigt men daar de eenheid van een regel, dan
  wijst een opgeslagen omrekening nog naar de oude eenheid. Opent men het
  bestand weer in een versie met klimaat, dan staat die regel in fout
  (`stale-conversion`), nooit op een stil getal. Beperking van de test: hij
  liep via de functies van de app, niet via het venster van een geïnstalleerde
  oudere release.
- **Normalisatie bij bewerken.** Bewerkt men de klimaatgegevens van een regel
  in de app, dan wordt de toewijzing genormaliseerd herschreven: onbekende
  extra sleutels en fasen buiten `A1-A3`, `A4`, `A5` vallen op dat moment weg.
  Openen en opslaan zonder bewerken verandert niets. Gevolg: een bestand van
  een latere versie met nieuwe klimaatvelden verliest die velden op regels die
  in deze versie worden bewerkt.
- **Geen validatie bij openen.** `carbon` uit een projectbestand wordt niet
  gecontroleerd bij openen. Een onbruikbare vorm geeft een fout op de regel;
  de kaart in het eigenschappenpaneel biedt dan alleen **CO₂-gegevens
  verwijderen** aan (naast **Volgende regel zonder factor**).

## Relatie met IFC

`.ifcCalc` is het **werkbestand** (JSON). Daarnaast exporteert de app naar
open uitwisselformaten:

- **IFC 4x3 STEP** (`.ifc`): de begroting als `IfcCostSchedule` met geneste
  `IfcCostItem`-en (`IfcRelNests`), hoeveelheden als `IfcQuantity*`, prijzen
  als `IfcCostValue`, en de Open Calc Studio-specifieke velden (normen,
  tariefgroep, resourcetype, staartpercentages) als IFC-properties. Het
  **IFC-tabblad** in de app toont deze export live voor het actieve
  document, met syntax-kleuring.
- **.ifcx (JSON)**: experimentele JSON-variant van dezelfde structuur.

Velden zonder IFC-equivalent (spreadsheetbladen, offerteteksten,
bedrijfslogo's) leven bewust alleen in `.ifcCalc`; de IFC-export is een
kostenstructuur-uitwisseling, geen volledige projectbackup.

## Richtlijn bij een release met formaatwijziging

1. Bump `FILE_FORMAT_VERSION` (fileService) én de gespiegelde constante in
   `mcp-server/src/index.ts`.
2. Voeg de migratiestap toe in `deserializeProject` (oud → nieuw).
3. Vul de versiehistorie in dit document aan.
4. Vermeld de formaatversie in de releasenotes van de app-release.
5. Draai de bestandstests (`fileService`-roundtrip + `ifcRoundtrip`).
