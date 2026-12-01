# UI-specifikation: klimat (kg CO₂e) i Open Calc Studio, steg 1

Upprättad 2026-11-26 av designagenten. Underlag: koden på `feat/embodied-carbon` (utgångsläge `ee1edf6`) och den körande appen (ljust och mörkt tema, 1180 px och 375 px). Gäller `UTVECKLINGSPLAN.md` steg 1.3 och rapportdelen av 1.4. Ingen produktionskod här. Godkänns av Erik innan UI-paket delas ut.

## 0. Utgångspunkter

Tre saker i dagens program styr nästan alla beslut nedan.

1. **Röd kursiv betyder "härledd summa", inte fel.** Summor på poster ritas redan kursivt i rött (`.grid-cell.derived-sum`), och gult/bärnsten betyder "går att redigera". Klimatets tillstånd kan därför inte bäras av färg. De bärs av **ord i en liten ram**, samma geometri som dagens momsmärke i beskrivningskolumnen.
2. **Varje ingrepp i en befintlig fil kostar vid varje veckosynk.** Klimatkolumnerna läggs därför **sist** och är **skrivskyddade** i steg 1. Då behåller alla befintliga kolumner sina index, och redigering, radering och inklistring i rutnätet behöver inte röras alls.
3. **En faktor är aldrig bara ett tal.** Enhet, datatyp och källa hör till den. De matas in på ett ställe, i ett kort i egenskapspanelen.

Formspråk: bara befintliga variabler och klasser (`--oa-*`, `--theme-*`, `.oa-chip`, `.oa-field`, `.oa-button`, `.oa-number`, `.oa-mono-label`, `.quantity-origin-card`, `.workspace-total`). Inga nya färger, inga löv, inget grönt. Typsnitt som i dag: Inter (text), Space Grotesk (rubriker), JetBrains Mono (etiketter), `--oa-font-numbers` (tal).

## 1. Rutnätet

### Kolumner

| Nyckel | Rubrik (sv) | Förkortning under rubriken | Bredd / min | Typ | Redigerbar |
|---|---|---|---|---|---|
| `carbonFactor` | Klimatfaktor | (kg/enh) | 90 / 60 | `computed` | nej |
| `carbonTotal` | kg CO₂e | (A1–A3) | 100 / 70 | `computed` | nej |

- **Placering:** sist i kolumnlistan, efter `total`, i den ordningen. Kostnad och klimat hamnar bredvid varandra längst till höger, där totalerna redan står.
- **Vyer:** `st` (UI-1), `wpcalc` (UI-2) och `simple` får båda kolumnerna. `inschrijfstaat` får bara `carbonTotal`.
- **Justering** följer vyn: centrerat i `st`, högerställt i övriga, precis som beloppskolumnerna där.
- **Avslaget:** `getColumnsForView(view, branchesEnabled, carbonEnabled = false)`. Utan flaggan returneras exakt dagens lista, samma mönster som `branch`-kolumnen. De statiska exporterna (`GRID_COLUMNS` m.fl.) ändras inte.
- Dölja kolumn och ändra bredd fungerar utan ingrepp, eftersom båda lagras per `vy:kolumnnyckel`.

### Cellinnehåll

Märkena nedan är små ramade ord (9 px versaler, 12 px radhöjd, 1 px ram, fyllning 0 4 px). De står **före** talet, så siffrorna fortsätter att linjera mot högerkanten. De är knappar: klick öppnar klimatkortet för raden.

| Radens tillstånd | `carbonFactor` | `carbonTotal` |
|---|---|---|
| Resursrad med faktor | `0,12`, och `0,12 /kg` när deklarerad enhet skiljer sig från radens | `4 032` |
| Resursrad med uttrycklig faktor 0 | `0` | `0` (skrivs ut, lämnas inte tomt) |
| Resursrad utan faktor | tom | `[SAKNAS]` |
| Resursrad med enhetsfel | faktorn som den är sparad | `[FEL]` |
| Post utan resursrader men med kostnad | tom | `[SAKNAS]` |
| Post eller kapitel, komplett | tom | `12 480` |
| Post eller kapitel, ofullständig | tom | `[DELVIS] 8 448` |
| Post eller kapitel där ingen tillämplig rad har faktor | tom | `[SAKNAS]` |
| Arbete, maskiner, text-/tomrad, påslag, ej tillämplig förälder | tom | tom |

- **Varför "DELVIS" och inte "Delsumma":** "Delsumma" finns redan som kolumn i UI-2 och betyder en färdig summa för en del. En ofullständig summa behöver ett eget ord.
- `[SAKNAS]` och `[DELVIS]` ritas i `--oa-warning` på `--oa-warning-tint`, `[FEL]` i `--oa-error` på `--oa-error-tint`. Ordet bär betydelsen, färgen är bara stöd.
- Summor på poster får dagens stil för härledda summor (kursiv), kapitel får fetstil. I UI-2 står kapitelsumman på kapitlets **fotrad** ("+"-raden) och kapitelraden är tom, som för belopp.
- **Totalraden** längst ned: `carbonTotal` visar kalkylens summa i fetstil, med `[DELVIS]` när den är ofullständig. `carbonFactor` är tom.
- **Verktygstips per cell** (`title`): resursrad `14,00 m³ × 2 400 kg/m³ × 0,12 kg CO₂e/kg = 4 032 kg CO₂e`; ofullständig förälder `Ofullständig summa: 3 av 5 rader har klimatfaktor. 1 saknar faktor, 1 har fel.`

### Virtualisering och omritning

- En rad, ingen radbrytning, radhöjd 24 px oförändrad. Blir kolumnen för smal kapas talet med "…" och märket står kvar.
- `GridRow` är memoiserad på `item`-identiteten. En förälders `item` byts inte när ett barn får en faktor, så **cellinnehållet måste prenumerera själv**: komponenten `CarbonCellContent` läser radens resultat ur en memoiserad tabell (en beräkning per ändring av rader eller variant, cachad på `items`-arrayen som `variantCalculatedItems` gör). Ingen beräkning per cell.
- Kopiera celler till Excel ger tomt för klimatkolumnerna i steg 1 (`excelClipboard` rörs inte). Rapportdialogen har "Kopiera tabell" i stället.

## 2. Redigera faktor och källa

### I rutnätet: ingenting skrivs i cellen

Cellen är ingången. Dubbelklick på en klimatcell, klick på ett märke, eller Enter/F2 med cellen aktiv öppnar egenskapspanelen, rullar fram klimatkortet och sätter fokus i faktorfältet (i omräkningsfältet vid enhetsfel). Esc i kortet lämnar tillbaka fokus till rutnätet. Motiv: se punkt 2 och 3 under utgångspunkter. Inmatning direkt i cellen är öppen fråga 1.

### Klimatkortet i egenskapspanelen

Nytt kort `CarbonCard` direkt efter `PriceOriginCard`, med samma kortram (`quantity-origin-card`) och rubrikstil. Panelen är 200–540 px bred. Fälten står i en kolumn, Version och Datum delar rad över 260 px.

```
┌ Klimatdata ─────────────────────────────────┐
│                            4 032 kg CO₂e    │  stort tal, som i "Mängdens ursprung"
│ [A1–A3] [EGEN]                              │  chips: skede, datatyp, ev. [FEL]/[SAKNAS]
│ 14,00 m³ × 2 400 kg/m³ × 0,12 kg CO₂e/kg    │  formelrad, sekundär text
│                                             │
│ Klimatfaktor A1–A3                          │
│ [ 0,12          ]  kg CO₂e per [ kg    ▾ ]  │
│ Omräkning från radens enhet                 │  visas bara när enheterna skiljer sig
│ 1 m³ = [ 2 400      ] kg                    │
│ [ Underlag för omräkningen, t.ex. densitet ]│
│ Datatyp     [ Egen                      ▾ ] │
│             Eget antagande. Skriv i note…   │  hjälptext för vald datatyp
│ Källa       [                             ] │
│ Version     [          ]  Datum [        ]  │
│ Indikator   [ Inte angiven              ▾ ] │
│ ▸ Fler källuppgifter   (Id i källan, Länk)  │
│ Notering    [                             ] │
│ Tillagd 2026-11-26                          │
│ [Ta bort klimatdata]  [Nästa rad utan faktor]│
└─────────────────────────────────────────────┘
```

Regler:

- **Bara faktorn är obligatorisk.** När ett giltigt tal skrivs på en rad utan klimatdata skapas tilldelningen med `declaredUnit` = radens enhet, `dataType: 'own'`, tom källa, `appliedAt` = nu.
- Varje fält sparas vid Enter eller när fältet lämnas, som ett ångra-steg. Negativa faktorer tillåts. Ogiltigt tal ändrar ingenting och ger `Ange faktorn som ett tal.`
- **Skede** är inget fält i steg 1, det visas som chip `A1–A3`.
- **Omräkning:** samma enhet → raden visas inte. Känt par (kg↔ton, m↔km) → skrivskyddad rad `1 ton = 1 000 kg (inbyggd omräkning)`. Annars inmatningsfält plus fritextfält för underlaget.
- **Datatyp:** väljs i en lista med tre val. Ändras faktorns värde för hand på en tilldelning som inte är `own`, sätts datatypen till `own` och kortet säger det. Annars skulle källan intyga ett tal den inte innehåller.
- **Indikator:** lista med `GWP-GHG`, `GWP-total`, `GWP-fossil` och "Inte angiven" (fältet lämnas då osatt).
- `locked` visas inte i steg 1 (hör till biblioteksuppdatering i steg 2).
- **Ta bort klimatdata** tar bort hela tilldelningen, raden blir "saknas". Ett ångra-steg, ingen bekräftelseruta.
- **Nästa rad utan faktor** flyttar markeringen i rutnätet till nästa rad med `[SAKNAS]` eller `[FEL]` (via `revealItem`) och behåller fokus i faktorfältet. Det är snabbvägen för att fylla i många rader.

Felmeddelanden (`role="alert"`, raden räknas inte förrän felet är löst):

| Läge | Text (sv) |
|---|---|
| Enheter utan omräkning | Raden har enheten m³ men faktorn gäller per kg. Ange hur många kg en m³ motsvarar. Ingen omräkning antas. |
| Omräkning för annan enhet än radens | Omräkningen angavs för m², men raden har nu enheten m³. Ange omräkningen på nytt. Under: `Tidigare: 1 m² = 12 kg` |
| Omräkning ≤ 0 eller inget tal | Omräkningen måste vara ett tal större än 0. |

Påpekanden (`role="status"`, raden räknas ändå): `Källa saknas. Faktorn räknas, men redovisas som "källa saknas" i rapporten.` och `Faktorn är 0. Skriv varför i noteringen, så att det framgår att det är ett medvetet antagande.`

Kortet på andra radtyper (skrivskyddat):

- **Post eller kapitel:** stort tal, chip `KOMPLETT` / `DELVIS` / `SAKNAS` / `EJ TILLÄMPLIGT`, raden `3 av 5 rader har klimatfaktor` och listan "Rader att komplettera (2)" där varje rad är en knapp som hoppar dit.
- **Post med kostnad men utan resursrader:** `Posten har en kostnad men inga resursrader. Lägg till en resursrad för att kunna ange klimatfaktor.` (Datamodellen lägger klimatdata bara på resursrader.)
- **Arbete och maskiner:** chip `EJ TILLÄMPLIGT` och `Arbete och maskiner ligger utanför A1–A3 och räknas inte.`
- **Påslag, text- och tomrader:** inget kort.

## 3. Summering bredvid kostnadstotalen

Kostnadstotalen visas i dag i arbetsytans huvud ("Kalkyl · exkl. moms"), i rutnätets totalrad och i statusfältet. Klimatet får plats i de två första. Statusfältet lämnas orört.

```
EX-2026-001 / Kalkyl                  KLIMAT · A1–A3 [DELVIS]      KALKYL · EXKL. MOMS
Single-family house demo project                 12,5 t CO₂e               €33,522.60  [Spara]
• Lokalt dokument               14 av 18 rader · 86,1 kg CO₂e/m² BVO
```

- Nytt block `CarbonHeaderTotal` till vänster om kostnadsblocket, med **samma klass** (`workspace-total`): etikett i versaler, tal i 22 px, och en tredje rad i sekundär text. Det ärver då dagens regler för smala och låga fönster.
- Blocket är en knapp som öppnar klimatkalkylen (avsnitt 5).
- **Ofullständig summa:** chipet `[DELVIS]` sitter ihop med talet, inte med etiketten. Huvudet blir i dag en enda rad på låga fönster (under 760 px höjd) och gömmer då etiketten när det blir trångt. Klimatblockets tredje rad göms i samma läge (ny regel i egen CSS-fil). Kvar står `[DELVIS] 12,5 t CO₂e`. Talet visas aldrig utan märket. Tredje raden säger vad som saknas: `14 av 18 rader`.
- **Täckning** skrivs som antal (`14 av 18 rader`), aldrig som procent. Procent skulle läsas som andel av utsläppen, och det vet vi inte.
- **Per m²** visas när den valda ytan finns och är större än 0: `86,1 kg CO₂e/m² BVO` (egenskapens namn sist). Ofullständig summa ger ofullständigt nyckeltal, märket på talet ovanför gäller båda. Finns ingen yta visas bara täckningen.
- **Inga data alls:** talet ersätts av `[SAKNAS]`, tredje raden `Inga rader med klimatdata ännu`.
- **Enhet:** under 10 000 kg visas heltal i kg (`9 870 kg CO₂e`), från 10 000 kg ton med tre gällande siffror (`12,5 t CO₂e`, `248 t CO₂e`). Rutnät och tabeller visar alltid kg, så att kolumner går att jämföra.
- Summan gäller samma rader som kostnaden bredvid (samma variantval). Se öppen fråga 7 om läget "(alla)".

## 4. Av och på per kalkyl

- **Var:** knappen **Klimat** i menyfliken Kalkyl, gruppen Projekt, bredvid Varianter och med samma av/på-utseende. Samma inställning finns som reglage i dialogen Projektuppgifter, i en ny ruta "Klimat" under Projektnyckeltal, tillsammans med valet av yta.
- **Yta för kg CO₂e/m²:** lista med projektets nyckeltal som har enheten m² och ett värde, till exempel `BVO – 145 m²`, plus `Ingen (visa inte per m²)`. Är `areaPropertyId` tomt används nyckeltalet `BVO` om det finns. Finns inget: `Det finns inget nyckeltal i m² med värde. Lägg till ett under Projektnyckeltal, till exempel BVO.` (Exempelkalkylen i appen har inga nyckeltal alls, så BVO kan inte förutsättas.)
- **På första gången** skapar `schedule.carbon = { enabled: true }`. **Av** sätter `enabled: false` och gör inget annat: klimatdata på raderna och valet av yta ligger kvar. Dokumentet markeras som ändrat, som för Varianter. Ingen bekräftelseruta.
- **Avslaget syns ingenting:** inga kolumner, inget kort, inget block i huvudet, ingen rapportknapp. En kalkyl som aldrig haft klimat på saknar fältet `carbon` och sparas oförändrad.

## 5. Rapport: klimatkalkylen

Dagens rapporter är PDF:er som skapas i Rust/Typst (skrivbordsappen) och en separat HTML-utskrift för webben. Att lägga ett avsnitt i dem kräver ingrepp i båda. Steg 1 gör därför klimatkalkylen som en **egen dialog** med skärmvisning, "Kopiera tabell" och "Skriv ut" (den befintliga `printHtmlInPage`). Den öppnas från knappen **Klimat** sist i gruppen Rapportering och från blocket i huvudet. Språket följer inställningen för rapportspråk.

```
Klimatkalkyl                                        [Kopiera tabell] [Skriv ut]
Single-family house demo project · EX-2026-001 · variant main · 2026-11-26
┌ Avgränsning ───────────────────────────────────────────────────────────────┐
│ (texten nedan, alltid först, alltid med i utskriften)                      │
└────────────────────────────────────────────────────────────────────────────┘
1 Sammanfattning   Totalt A1–A3 · Täckning · Per m² · Kalkyl exkl. moms
2 Per kapitel      Kod | Kapitel | Kostnad | kg CO₂e | Täckning
3 Varianter        (bara när varianter är på, se avsnitt 6)
4 Faktorer och källor
   Nr | Beskrivning | Mängd | Enh | Faktor | per | Omräkning | kg CO₂e | Datatyp | Källa, version, datum | Notering
5 Antaganden       egna värden, faktor 0, omräkningar med underlag
6 Saknas och fel   Nr | Beskrivning | Orsak
7 Inte medräknat   "12 rader med arbete och maskiner (utanför A1–A3), påslag, moms och avrundning."
```

- Avsnitt 4 har en rad per resursrad med faktor, i kalkylens ordning. Tom källa skrivs `källa saknas`.
- Ofullständiga summor bär `[DELVIS]` även här, i sammanfattningen och per kapitel.
- Riktiga tabeller (`<table>`, `<th scope>`, `<caption>`), tal högerställda med tabellsiffror.

**Avgränsningstexten** (sv, lång form, i rapporten):

> Det här är en klimatkalkyl för tidiga skeden. Den omfattar produktskedet A1–A3 för de resurser som har en klimatfaktor i kalkylen. Transporter, byggproduktion, drift och slutskede ingår inte, och inte heller arbete, maskiner, påslag eller moms. Rader utan klimatfaktor är inte medräknade och redovisas under "Saknas och fel". Resultatet är ett beräkningsunderlag. Det är inte en certifierad livscykelanalys (LCA) och inte en klimatdeklaration.

Kort form (verktygstips på blocket i huvudet och på menyfliksknappen): `Klimatkalkyl för tidiga skeden, endast A1–A3. Inte en certifierad LCA och inte en klimatdeklaration.`

Orden "LCA" och "klimatdeklaration" förekommer bara i dessa två texter och bara nekade. Funktionen heter överallt annars "klimat", "klimatdata" och "klimatkalkyl".

## 6. Variantjämförelse (minsta version, öppen fråga 3)

Det finns ingen jämförelse mellan varianter i programmet i dag. Man byter aktiv variant i statusfältet och ser totalen ändras. Förslag: **en tabell i klimatkalkylens dialog**, avsnitt 3, en rad per variant, aktiv variant markerad med fet text och "(aktiv)".

| Variant | Kalkyl exkl. moms | kg CO₂e | Täckning | kg CO₂e/m² |
|---|---|---|---|---|
| main (aktiv) | 33 522,60 | 12 480 | 18 av 18 | 86,1 |
| Optionsgrupp 1 / Option A | 35 010,00 | `[DELVIS]` 9 120 | 15 av 18 | 62,9 |

Återanvänder `variantCalculatedItems` med ett `activeBranchId` i taget, plus beräkningsmodulen på samma rader. Inga diagram, inga differenskolumner, ingen ny vy.

## 7. Bredder, teman, tangentbord, skärmläsare

- **Mobilbredd.** Under 760 px byter webbversionen till en helt annan arbetsyta (`MobileWorkspace`: kortlista, grön accent, inget rutnät). Skrivbordsappen byter aldrig. Steg 1: en skrivskyddad rad under kostnadstotalen i mobilvyn, `Klimat A1–A3` / `[DELVIS] 12,5 t CO₂e`, med samma klass som dagens totalruta. Ingen redigering av klimatdata på mobil.
- **Smalt fönster i skrivbordsappen.** Blocket i huvudet följer kostnadsblockets regler (etikett och tredje rad göms först, talet med sitt märke sist). Rutnätet rullar i sidled som i dag. Kortet är flytande, under 260 px kortbredd hamnar Version och Datum under varandra.
- **Teman.** Ljust, mörkt, blueprint och högkontrast finns. Bara befintliga variabler används. Inget tillstånd bärs av färg ensam.
- **Tangentbord.** Piltangenterna når klimatkolumnerna. Enter/F2 öppnar kortet, Esc går tillbaka. Alla märken, blocket i huvudet och radlistan i kortet är riktiga knappar med synlig fokusram (`--oa-focus`). Dialogen använder befintliga `Modal` (fokusfälla, Esc).
- **Skärmläsare.** Rutnätet saknar tabellroller i dag och får inga nya. Den tillgängliga vägen är kortet och rapporten. Märken har `aria-label` med hela meningen (`Ofullständig summa: 3 av 5 rader har klimatfaktor`). Fält har kopplade etiketter. Fel är `role="alert"`, påpekanden `role="status"`. Blocket i huvudet: `Klimat A1–A3, ofullständig summa: 12,5 ton CO₂e. 14 av 18 rader har klimatfaktor. Öppna klimatkalkylen.` Ingen live-region på summan.
- **Rörelse.** Ingen ny animation.

## 8. Texter och talformat

### Skrivsätt

- **CO₂e** skrivs med nedsänkt tvåa (U+2082) överallt i gränssnitt och rapport. `CO2e` bara i kod, nycklar och filnamn. Fast mellanslag mellan tal och enhet och inuti `kg CO₂e`.
- Tal formateras med appens talspråk (`getNumberLocale()`, som övriga tal). **Befintliga `formatNumber`/`formatDecimals` gör 0 till tom text och får inte användas här**: en uttrycklig nolla ska synas. Ny hjälpfil `carbonFormat.ts`.

| Värde | Regel | Exempel (sv) |
|---|---|---|
| kg CO₂e i rutnät och tabeller | heltal; under 1 kg en gällande siffra; exakt 0 skrivs `0` | `4 032`, `0,3`, `0` |
| Summa under 10 000 kg | heltal, kg | `9 870 kg CO₂e` |
| Summa från 10 000 kg | ton, tre gällande siffror | `12,5 t CO₂e`, `248 t CO₂e` |
| Klimatfaktor | högst tre gällande siffror, inga avslutande nollor | `0,12`, `2,4`, `315` |
| kg CO₂e/m² | en decimal under 100, annars heltal | `86,1` |
| Omräkning | som inmatad, högst sex decimaler | `2 400` |

### Nycklar

Ny namnrymd `carbon`: `src/i18n/locales/{en,sv,nl}/carbon.json` (nya filer). Övriga 37 språk faller tillbaka på engelska. Märken skrivs med gemener i filen och görs till versaler i CSS.

| Nyckel | en | sv | nl |
|---|---|---|---|
| `columns.factor` | CO₂e factor | Klimatfaktor | CO₂e-factor |
| `columns.factorAbbr` | kg/unit | kg/enh | kg/eh |
| `columns.total` | kg CO₂e | kg CO₂e | kg CO₂e |
| `columns.totalAbbr` | A1–A3 | A1–A3 | A1–A3 |
| `tooltips.factor` | CO₂e factor (kg CO₂e per declared unit), stage A1–A3\nrow: set under Properties → Carbon data | Klimatfaktor (kg CO₂e per deklarerad enhet), skede A1–A3\nrad: anges under Egenskaper → Klimatdata | CO₂e-factor (kg CO₂e per gedeclareerde eenheid), fase A1–A3\nregel: instellen via Eigenschappen → CO₂-gegevens |
| `tooltips.total` | kg CO₂e (A1–A3)\nrow: quantity × conversion × factor\npost and chapter: Σ of the rows below\nPARTIAL = not every row has a factor | kg CO₂e (A1–A3)\nrad: mängd × omräkning × faktor\npost och kapitel: Σ underliggande rader\nDELVIS = alla rader har inte faktor | kg CO₂e (A1–A3)\nregel: hoeveelheid × omrekening × factor\npost en hoofdstuk: Σ onderliggende regels\nDEELS = niet elke regel heeft een factor |
| `tag.missing` | missing | saknas | ontbreekt |
| `tag.partial` | partial | delvis | deels |
| `tag.error` | error | fel | fout |
| `tag.complete` | complete | komplett | compleet |
| `tag.notApplicable` | not applicable | ej tillämpligt | niet van toepassing |
| `cell.formula` | {{qty}} {{unit}} × {{factor}} kg CO₂e/{{declaredUnit}} = {{result}} kg CO₂e | (samma) | (samma) |
| `cell.formulaConv` | {{qty}} {{unit}} × {{conv}} {{declaredUnit}}/{{unit}} × {{factor}} kg CO₂e/{{declaredUnit}} = {{result}} kg CO₂e | (samma) | (samma) |
| `cell.missing` | This row has no CO₂e factor. It is left out of the sum, and not counted as zero. | Raden saknar klimatfaktor. Den räknas inte med i summan, och inte som noll. | Deze regel heeft geen CO₂e-factor. Hij telt niet mee in de som, ook niet als nul. |
| `cell.partial` | Incomplete sum: {{covered}} of {{applicable}} rows have a factor. | Ofullständig summa: {{covered}} av {{applicable}} rader har klimatfaktor. | Onvolledige som: {{covered}} van {{applicable}} regels hebben een factor. |
| `cell.partialBreakdown` | {{missing}} without a factor, {{errors}} with an error. | {{missing}} saknar faktor, {{errors}} har fel. | {{missing}} zonder factor, {{errors}} met een fout. |
| `cell.grandTotal` | Sum A1–A3 of the resource rows. Markups and VAT are not included. | Summa A1–A3 för resursraderna. Påslag och moms ingår inte. | Som A1–A3 van de middelenregels. Staartkosten en btw tellen niet mee. |
| `cell.open` | Open carbon data | Öppna klimatdata | CO₂-gegevens openen |
| `card.title` | Carbon data | Klimatdata | CO₂-gegevens |
| `card.factor` | CO₂e factor A1–A3 | Klimatfaktor A1–A3 | CO₂e-factor A1–A3 |
| `card.factorPer` | kg CO₂e per | kg CO₂e per | kg CO₂e per |
| `card.factorPlaceholder` | e.g. 0.12 | t.ex. 0,12 | bijv. 0,12 |
| `card.conversion` | Conversion from the row's unit | Omräkning från radens enhet | Omrekening vanaf de regeleenheid |
| `card.conversionNote` | Basis for the conversion, e.g. density | Underlag för omräkningen, t.ex. densitet | Onderbouwing van de omrekening, bijv. dichtheid |
| `card.conversionBuiltIn` | 1 {{from}} = {{factor}} {{to}} (built-in conversion) | 1 {{from}} = {{factor}} {{to}} (inbyggd omräkning) | 1 {{from}} = {{factor}} {{to}} (ingebouwde omrekening) |
| `card.dataType` | Data type | Datatyp | Gegevenstype |
| `dataType.generic` | Generic | Generisk | Generiek |
| `dataType.specific` | Product-specific | Specifik | Productspecifiek |
| `dataType.own` | Own value | Egen | Eigen waarde |
| `dataTypeHelp.generic` | Average value from a database. | Genomsnittsvärde ur en databas. | Gemiddelde waarde uit een database. |
| `dataTypeHelp.specific` | Value for one product, e.g. from an EPD. | Värde för en viss produkt, t.ex. ur en EPD. | Waarde voor één product, bijv. uit een EPD. |
| `dataTypeHelp.own` | Your own assumption. Say in the note what it is based on. | Eget antagande. Skriv i noteringen vad det bygger på. | Eigen aanname. Licht in de notitie toe waarop die is gebaseerd. |
| `card.source` | Source | Källa | Bron |
| `card.sourceVersion` | Version | Version | Versie |
| `card.sourceDate` | Date of the data | Datum för uppgiften | Datum van de gegevens |
| `card.indicator` | Indicator | Indikator | Indicator |
| `card.indicatorUnset` | Not stated | Inte angiven | Niet opgegeven |
| `card.more` | More source details | Fler källuppgifter | Meer brongegevens |
| `card.sourceItemId` | ID in the source | Id i källan | ID in de bron |
| `card.sourceUrl` | Link | Länk | Link |
| `card.note` | Note | Notering | Notitie |
| `card.applied` | Added {{date}} | Tillagd {{date}} | Toegevoegd op {{date}} |
| `card.remove` | Remove carbon data | Ta bort klimatdata | CO₂-gegevens verwijderen |
| `card.nextMissing` | Next row without a factor | Nästa rad utan faktor | Volgende regel zonder factor |
| `card.noneMissing` | Every row that needs a factor has one. | Alla rader som behöver en klimatfaktor har en. | Elke regel die een factor nodig heeft, heeft er een. |
| `card.coverage` | {{covered}} of {{applicable}} rows have a factor | {{covered}} av {{applicable}} rader har klimatfaktor | {{covered}} van {{applicable}} regels hebben een factor |
| `card.rowsToFix` | Rows to complete ({{count}}) | Rader att komplettera ({{count}}) | Aan te vullen regels ({{count}}) |
| `card.labour` | Labour and equipment are outside A1–A3 and are not counted. | Arbete och maskiner ligger utanför A1–A3 och räknas inte. | Arbeid en materieel vallen buiten A1–A3 en tellen niet mee. |
| `card.barePost` | This post has a cost but no resource rows. Add a resource row to give it a CO₂e factor. | Posten har en kostnad men inga resursrader. Lägg till en resursrad för att kunna ange klimatfaktor. | Deze post heeft kosten maar geen middelenregels. Voeg een middelenregel toe om een CO₂e-factor op te geven. |
| `warn.noSource` | No source given. The factor is counted, and the report lists it as “source missing”. | Källa saknas. Faktorn räknas, men redovisas som ”källa saknas” i rapporten. | Geen bron opgegeven. De factor telt mee; het rapport vermeldt ‘bron ontbreekt’. |
| `warn.zeroNoNote` | The factor is 0. Say why in the note, so it reads as a deliberate assumption. | Faktorn är 0. Skriv varför i noteringen, så att det framgår att det är ett medvetet antagande. | De factor is 0. Leg in de notitie uit waarom, zodat duidelijk is dat het een bewuste aanname is. |
| `warn.editedToOwn` | The value was changed by hand, so the data type is now Own value. | Värdet har ändrats för hand. Datatypen är därför satt till Egen. | De waarde is handmatig gewijzigd. Het gegevenstype is daarom Eigen waarde. |
| `error.unitMismatch` | The row is in {{rowUnit}} but the factor is per {{declaredUnit}}. Enter how many {{declaredUnit}} one {{rowUnit}} is. No conversion is assumed. | Raden har enheten {{rowUnit}} men faktorn gäller per {{declaredUnit}}. Ange hur många {{declaredUnit}} en {{rowUnit}} motsvarar. Ingen omräkning antas. | De regel staat in {{rowUnit}}, maar de factor geldt per {{declaredUnit}}. Geef op hoeveel {{declaredUnit}} één {{rowUnit}} is. Er wordt geen omrekening aangenomen. |
| `error.staleConversion` | The conversion was entered for {{fromUnit}}, but the row is now in {{rowUnit}}. Enter the conversion again. | Omräkningen angavs för {{fromUnit}}, men raden har nu enheten {{rowUnit}}. Ange omräkningen på nytt. | De omrekening is ingevoerd voor {{fromUnit}}, maar de regel staat nu in {{rowUnit}}. Voer de omrekening opnieuw in. |
| `error.previousConversion` | Previous: 1 {{fromUnit}} = {{factor}} {{declaredUnit}} | Tidigare: 1 {{fromUnit}} = {{factor}} {{declaredUnit}} | Eerder: 1 {{fromUnit}} = {{factor}} {{declaredUnit}} |
| `error.invalidConversion` | The conversion must be a number greater than 0. | Omräkningen måste vara ett tal större än 0. | De omrekening moet een getal groter dan 0 zijn. |
| `error.invalidFactor` | Enter the factor as a number. | Ange faktorn som ett tal. | Voer de factor in als getal. |
| `error.generic` | The carbon value of this row cannot be calculated. Check unit, conversion and factor. | Radens klimatvärde kan inte räknas. Kontrollera enhet, omräkning och faktor. | De CO₂-waarde van deze regel kan niet worden berekend. Controleer eenheid, omrekening en factor. |
| `summary.label` | Carbon · A1–A3 | Klimat · A1–A3 | CO₂ · A1–A3 |
| `summary.coverage` | {{covered}} of {{applicable}} rows | {{covered}} av {{applicable}} rader | {{covered}} van {{applicable}} regels |
| `summary.perArea` | {{value}} kg CO₂e/m² {{area}} | (samma) | (samma) |
| `summary.empty` | No rows with carbon data yet | Inga rader med klimatdata ännu | Nog geen regels met CO₂-gegevens |
| `summary.allVariants` | all variants | alla varianter | alle varianten |
| `summary.aria` | Carbon A1–A3: {{value}}. {{coverage}}. Open the carbon estimate. | Klimat A1–A3: {{value}}. {{coverage}}. Öppna klimatkalkylen. | CO₂ A1–A3: {{value}}. {{coverage}}. Open de CO₂-raming. |
| `summary.ariaPartial` | incomplete sum | ofullständig summa | onvolledige som |
| `unit.kg` / `unit.t` / `unit.perM2` | kg CO₂e / t CO₂e / kg CO₂e/m² | (samma) | (samma) |
| `ribbon.toggle` | Carbon | Klimat | CO₂ |
| `ribbon.toggleOn` | Carbon is on for this estimate. Click to turn off; the carbon data on the rows is kept. | Klimat är på i den här kalkylen. Klicka för att stänga av; klimatdata på raderna finns kvar. | CO₂ staat aan voor deze begroting. Klik om uit te zetten; de CO₂-gegevens op de regels blijven bewaard. |
| `ribbon.toggleOff` | Turn on carbon (kg CO₂e, A1–A3) next to cost in this estimate | Slå på klimat (kg CO₂e, A1–A3) bredvid kostnaden i den här kalkylen | CO₂ (kg CO₂e, A1–A3) naast de kosten inschakelen in deze begroting |
| `ribbon.report` | Carbon | Klimat | CO₂ |
| `ribbon.reportTitle` | Carbon estimate — factors, sources, coverage and assumptions | Klimatkalkyl — faktorer, källor, täckning och antaganden | CO₂-raming — factoren, bronnen, dekking en aannames |
| `settings.title` | Carbon | Klimat | CO₂ |
| `settings.enable` | Calculate carbon in this estimate | Räkna klimat i den här kalkylen | CO₂ berekenen in deze begroting |
| `settings.enableHelp` | Adds CO₂e columns, carbon data on resource rows and a carbon total. Costs are not affected. | Lägger till kolumner för CO₂e, klimatdata på resursrader och en klimatsumma. Kostnaderna påverkas inte. | Voegt CO₂e-kolommen, CO₂-gegevens op middelenregels en een CO₂-totaal toe. De kosten veranderen niet. |
| `settings.area` | Area for kg CO₂e/m² | Yta för kg CO₂e/m² | Oppervlakte voor kg CO₂e/m² |
| `settings.areaNone` | None (do not show per m²) | Ingen (visa inte per m²) | Geen (niet per m² tonen) |
| `settings.areaOption` | {{name}} – {{value}} m² | (samma) | (samma) |
| `settings.areaEmpty` | There is no key figure in m² with a value. Add one under Project key figures, for example BVO. | Det finns inget nyckeltal i m² med värde. Lägg till ett under Projektnyckeltal, till exempel BVO. | Er is geen kengetal in m² met een waarde. Voeg er een toe bij Projectkengetallen, bijvoorbeeld BVO. |
| `report.title` | Carbon estimate | Klimatkalkyl | CO₂-raming |
| `report.variant` | variant {{name}} | variant {{name}} | variant {{name}} |
| `report.active` | (active) | (aktiv) | (actief) |
| `report.scopeHeading` | Scope | Avgränsning | Afbakening |
| `report.scope` | This is a carbon estimate for early design stages. It covers the product stage A1–A3 for the resources that have a CO₂e factor in the estimate. Transport, construction, use and end of life are not included, nor are labour, equipment, markups or VAT. Rows without a factor are not counted and are listed under “Missing and errors”. The result is a basis for calculation. It is not a certified life cycle assessment (LCA) and not a climate declaration. | (texten i avsnitt 5) | Dit is een CO₂-raming voor de vroege ontwerpfase. Zij omvat de productfase A1–A3 van de middelen die in de begroting een CO₂e-factor hebben. Transport, bouw, gebruik en einde levensduur vallen erbuiten, evenals arbeid, materieel, staartkosten en btw. Regels zonder factor tellen niet mee en staan onder ‘Ontbrekend en fouten’. Het resultaat is een rekenbasis. Het is geen gecertificeerde levenscyclusanalyse (LCA) en geen MPG-berekening. |
| `scope.short` | Carbon estimate for early design stages, A1–A3 only. Not a certified LCA and not a climate declaration. | Klimatkalkyl för tidiga skeden, endast A1–A3. Inte en certifierad LCA och inte en klimatdeklaration. | CO₂-raming voor de vroege ontwerpfase, alleen A1–A3. Geen gecertificeerde LCA en geen MPG-berekening. |
| `report.summary` | Summary | Sammanfattning | Samenvatting |
| `report.total` | Total A1–A3 | Totalt A1–A3 | Totaal A1–A3 |
| `report.coverage` | Coverage | Täckning | Dekking |
| `report.coverageLine` | {{covered}} of {{applicable}} rows have a factor · {{missing}} missing · {{errors}} with an error | {{covered}} av {{applicable}} rader har klimatfaktor · {{missing}} saknas · {{errors}} med fel | {{covered}} van {{applicable}} regels hebben een factor · {{missing}} ontbreken · {{errors}} met een fout |
| `report.perArea` | Per m² ({{area}}, {{value}} m²) | Per m² ({{area}}, {{value}} m²) | Per m² ({{area}}, {{value}} m²) |
| `report.cost` | Estimate excl. VAT | Kalkyl exkl. moms | Begroting excl. btw |
| `report.chapters` | By chapter | Per kapitel | Per hoofdstuk |
| `report.variants` | Variants | Varianter | Varianten |
| `report.factors` | Factors and sources | Faktorer och källor | Factoren en bronnen |
| `report.assumptions` | Assumptions | Antaganden | Aannames |
| `report.gaps` | Missing and errors | Saknas och fel | Ontbrekend en fouten |
| `report.notCounted` | Not counted | Inte medräknat | Niet meegeteld |
| `report.notCountedLine` | {{count}} labour and equipment rows (outside A1–A3), markups, VAT and rounding. | {{count}} rader med arbete och maskiner (utanför A1–A3), påslag, moms och avrundning. | {{count}} regels arbeid en materieel (buiten A1–A3), staartkosten, btw en afronding. |
| `report.col.nr` / `.description` / `.quantity` / `.unit` | No. / Description / Quantity / Unit | Nr / Beskrivning / Mängd / Enh | Nr / Omschrijving / Hoeveelheid / Eh. |
| `report.col.factor` / `.per` / `.conversion` | Factor / per / Conversion | Faktor / per / Omräkning | Factor / per / Omrekening |
| `report.col.source` / `.note` / `.reason` | Source, version, date / Note / Reason | Källa, version, datum / Notering / Orsak | Bron, versie, datum / Notitie / Reden |
| `report.col.code` / `.chapter` / `.cost` / `.variant` | Code / Chapter / Cost / Variant | Kod / Kapitel / Kostnad / Variant | Code / Hoofdstuk / Kosten / Variant |
| `report.sourceMissing` | source missing | källa saknas | bron ontbreekt |
| `report.reason.missing` | no factor | faktor saknas | geen factor |
| `report.reason.barePost` | cost but no resource rows | kostnad men inga resursrader | kosten maar geen middelenregels |
| `report.reason.unit` | unit cannot be converted | enheten kan inte räknas om | eenheid kan niet worden omgerekend |
| `report.assumption.own` | Own value | Eget värde | Eigen waarde |
| `report.assumption.zero` | Factor 0 | Faktor 0 | Factor 0 |
| `report.assumption.conversion` | Conversion {{from}} → {{to}} | Omräkning {{from}} → {{to}} | Omrekening {{from}} → {{to}} |
| `report.copy` / `report.copied` | Copy table / Copied | Kopiera tabell / Kopierad | Tabel kopiëren / Gekopieerd |
| `report.empty` | No row has carbon data yet. Select a resource row and fill in Carbon data in the Properties panel. | Ingen rad har klimatdata ännu. Markera en resursrad och fyll i Klimatdata i egenskapspanelen. | Nog geen regel heeft CO₂-gegevens. Selecteer een middelenregel en vul CO₂-gegevens in het eigenschappenpaneel in. |
| `mobile.summary` | Carbon A1–A3 | Klimat A1–A3 | CO₂ A1–A3 |

"Skriv ut", "Stäng" och enhetsnamn tas från befintliga nycklar (`common:print`, `common:close`, `units:*`).

## 9. Filer och arbetspaket

### Befintliga filer som måste röras (12 st, 1–6 rader vardera)

| Fil | Ingrepp | Paket |
|---|---|---|
| `src/i18n/config.ts` | `carbon` i `ns`, statisk import av en/nl och två poster i `resources` (5 rader) | A |
| `src/components/grid/gridConstants.ts` | tredje parametern `carbonEnabled = false` i `getColumnsForView`, som lägger till kolumnerna sist via ny fil (ca 4 rader) | A |
| `src/components/grid/CostGrid.tsx` | läsa flaggan och skicka den (2 rader), en rad i totalraden för `CarbonTotalCell` | A |
| `src/components/grid/GridHeader.tsx` | läsa flaggan och skicka den (2 rader) | A |
| `src/components/grid/GridCell.tsx` | `{carbonCellContent(column.key, item, isChapterFooter) ?? getValue()}` i den vanliga cellens `span` (1 rad + import) | A |
| `src/components/grid/useGridNavigation.ts` | skicka flaggan (1 rad), Enter/F2 på klimatkolumn öppnar kortet (1 rad) | A |
| `src/components/panels/PropertiesPanel.tsx` | ``<CarbonCard key={`carbon-${item.id}`} item={item} />`` efter `PriceOriginCard` (1 rad + import). *Rättat 2026-12-01: tidigare stod `key={item.id}`, som gav två syskon samma nyckel. Se "Ändringar efter godkännandet".* | B |
| `src/components/ribbon/HomeTab.tsx` | `<CarbonRibbonToggle />` i gruppen Projekt, `<CarbonSettingsSection />` i dialogen Projektuppgifter (2 rader + import) | B |
| `src/components/layout/WorkspaceHeader.tsx` | `<CarbonHeaderTotal />` före kostnadsblocket (1 rad + import) | B |
| `src/components/mobile/MobileWorkspace.tsx` | `<CarbonMobileSummary />` efter `mobile-summary` (1 rad + import) | B |
| `src/components/ribbon/RapportageTab.tsx` | `<CarbonReportRibbonButton />` sist i gruppen Rapportering (1 rad + import) | C |
| `src/App.tsx` | `<CarbonReportDialog />` bland dialogerna i skrivbordsgrenen (1 rad + import) | C |

Rörs **inte**: `GridCellEditor.tsx`, `useGridEditing.ts`, `GridRow.tsx`, `StatusBar.tsx`, `excelClipboard.ts`, `cellValue.ts`, store-slices, `printService.ts`, allt under `src-tauri/`. Det håller eftersom kolumnerna ligger sist och är skrivskyddade: Delete kräver `col.editable`, redigeraren öppnas bara för redigerbara kolumner, markeringssumman hoppar över kolumner den inte känner till, och inklistring i rutnätet gäller hela rader (kopierade rader tar då med sig sin klimatdata). Det är läst i koden, inte provkört, och ska bekräftas i paket A. Av/på och ytval skrivs med befintliga `setSchedule` + `updateDocument`, ingen ny store-åtgärd.

### Paket (rör olika filer)

| Paket | Innehåll | Nya filer (förslag, under `src/components/carbon/` om inget annat anges) |
|---|---|---|
| **A. Grund och rutnät** (först) | namnrymd och alla texter ur avsnitt 8, talformat, memoiserad resultatläsning, kolumner, cellinnehåll, totalcell | `locales/{en,sv,nl}/carbon.json`, `src/utils/carbonFormat.ts`, `src/hooks/useCarbon.ts`, `carbonUiStore.ts` (öppna rapport, begär fokus i kortet), `carbonColumns.ts`, `CarbonCellContent.tsx`, `CarbonTotalCell.tsx`, `carbonGrid.css` |
| **B. Kort, av/på, summering** | klimatkortet, menyfliksknapp och ruta i Projektuppgifter, blocket i huvudet, mobilraden | `CarbonCard.tsx`, `carbonActions.ts`, `CarbonSettingsSection.tsx`, `CarbonRibbonToggle.tsx`, `carbonIcons.ts`, `CarbonHeaderTotal.tsx`, `CarbonMobileSummary.tsx`, `carbonCard.css` |
| **C. Rapport och varianter** | dialogen, rapportmodell (ren funktion), utskrift, varianttabell | `CarbonReportDialog.tsx`, `carbonReportModel.ts`, `carbonReportPrint.ts`, `CarbonVariantTable.tsx`, `CarbonReportRibbonButton.tsx`, `carbonReport.css` |

A skapar de delade filerna och går först. B och C kan sedan gå parallellt. `carbonColumns.ts` får inte importera `gridConstants.ts` (cirkelimport).

**Vad gränssnittet behöver från beräkningsmodulen** (antagande, stäms av mot `src/services/carbon/`): per rad ett tillstånd (komplett, ofullständig, saknas, fel, ej tillämplig), kg CO₂e eller inget, antal tillämpliga och täckta rader under raden, och en felkod. Samma sak för kalkylen som helhet, och för en godtycklig variant.

**Menyfliksikon:** tre cirklar på rad, den mellersta störst (O–C–O), i samma linjestil som övriga ikoner. Inget löv.

## 10. Öppna frågor till Erik

1. **Skriva faktorn direkt i cellen?** Rekommendation: nej i steg 1. Det kräver ingrepp i fem filer till i rutnätets redigering (redigerare, spara, radera, klistra in), kan inte skilja arbete från material i dagens regel för redigerbara celler, och ger faktorer utan källa. Kortet med "Nästa rad utan faktor" täcker snabbinmatningen. Ta det som eget paket när funktionen sitter, helst uppströms.
2. **Rapporten som egen dialog eller som avsnitt i PDF-rapporterna?** Rekommendation: egen dialog med utskrift nu. PDF:erna skapas i Rust/Typst, och ett avsnitt där är ett större ingrepp som bör göras ihop med uppströms. Utskrift via `window.print()` i skrivbordsappen är inte provkörd, se nedan.
3. **Variantjämförelsens omfång.** Rekommendation: tabellen i avsnitt 6 och inget mer i steg 1.
4. **Täckning i antal rader eller andel av kostnaden?** Rekommendation: antal rader nu ("14 av 18"), aldrig procent. Andel av materialkostnaden säger mer om hur mycket som saknas och kan läggas till i rapporten senare om beräkningsmodulen levererar den.
5. **Ordet för ofullständig summa.** Rekommendation: `DELVIS` (en `PARTIAL`, nl `DEELS`), eftersom "Delsumma" redan betyder färdig delsumma i UI-2.
6. **Ska källa vara obligatorisk?** Rekommendation: nej. Faktorn räknas ändå, kortet påpekar det och rapporten skriver "källa saknas". Annars stannar inmatningen i tidiga skeden.
7. **Läget "(alla)" varianter.** Kostnaden summerar då alla varianter. Rekommendation: klimatet följer exakt samma rader som kostnaden bredvid, och etiketten får tillägget "alla varianter". Beräkningsregeln "bara aktiv variant" behöver då sägas så här: samma urval som kostnadstotalen.
8. **Avgränsningstexten nämner "LCA" och "klimatdeklaration" i nekad form.** Rekommendation: ja, i rapportens avgränsning och i ett verktygstips, ingen annanstans. Planen kräver att det framgår. Den nederländska texten säger "geen MPG-berekening", som uppströms egen skiss.
9. **Mobilvyn (bara webbversionen).** Rekommendation: en skrivskyddad summeringsrad, ingen redigering. Kan strykas helt om bara skrivbordsappen är aktuell, då sparas ett ingrepp.

## Inte kontrollerat

- **Rapportförhandsvisningen** går inte att se i webbläsaren ("kräver skrivbordsprogrammet"). Rapportdelen bygger på koden, inte på hur dagens PDF ser ut.
- **Vyn `inschrijfstaat`** har kolumner i koden men ingen knapp i menyfliken. Den är ritad efter koden.
- **Utskrift i skrivbordsappen** via `printHtmlInPage` är inte provkörd. I dag används den vägen bara i webbversionen.
- Skärmbilderna i skrivbordsbredd togs nedskalade. Mått och färger är avlästa ur koden och ur beräknade stilar.

## Ändringar efter godkännandet

2026-12-01. Punkter där det byggda gränssnittet skiljer sig från texten ovan, avstämda mot koden på `feat/embodied-carbon`. Specifikationen ovan är i övrigt orörd, utom raden för `PropertiesPanel.tsx` i avsnitt 9.

**Rutnät och talformat**

| Ändring | Varför |
|---|---|
| `CarbonCard` monteras med egen nyckel, ``key={`carbon-${item.id}`}``, inte `key={item.id}`. | Raden i avsnitt 9 gav två syskon i panelen samma nyckel, och panelen gick sönder. |
| Klimatfaktor från 1 000 och uppåt visas som helt tal (`1 234`), inte med tre gällande siffror. | Tre gällande siffror skulle runda bort heltalssiffror (`1 230` för 1 234). |
| Faktorn i verktygstipsets formel visas med upp till sex gällande siffror. | Multiplikationen i tipset ska gå att räkna efter och ge det visade resultatet. |
| Fokusbegäran till kortet görs bara för rader som har ett kort (resursrad, post, kapitel). Märken på rader utan kort, till exempel en upprullad textrad på rotnivå, är ramade ord utan knappfunktion. | En knapp som inte leder någonstans är vilseledande och går inte att nå med tangentbordet på ett meningsfullt sätt. |
| Märket i totalraden öppnar klimatkalkylen, med den nya nyckeln `cell.openReport` som åtgärdstext. | Totalraden har ingen enskild rad vars kort kan ta fokus. |
| Post, kapitel och total visar `[FEL]` i stället för `[SAKNAS]` när alla tillämpliga rader under är i fel och ingen saknar faktor. Gäller rutnät, kort, huvud och rapport. | "Saknas" vore fel ord när faktorerna finns men inte går att räkna. |

**Kortet**

| Ändring | Varför |
|---|---|
| Byte av deklarerad enhet sätter också datatypen till Egen (inte bara byte av faktorns värde), och tar bort en sparad omräkning. | En källas tal per kg är inte dess tal per m³; omräkningen betyder inte längre samma sak. |
| Strikt tolkning av tal: ett tal som kan läsas på två sätt (`1.234` med komma som decimaltecken, `1.234,5`) avvisas med `error.ambiguousNumber`. Mellanslag får bara gruppera tusental i grupper om tre. | Programmet får aldrig gissa ett värde; ett feltolkat tusental ger fel med faktor 1 000. |
| Den deklarerade enheten kan väljas innan faktorn skrivs. Har raden en enhet som inte går att deklarera per (`%`, `pm`, okänd) väntar faktorn och kortet ber om enhet (`error.chooseUnit`). | Specifikationen förutsatte att radens enhet alltid går att använda. |
| Länk och datum valideras: bara `http`/`https` (`error.invalidLink`), datum som riktigt kalenderdatum ÅÅÅÅ-MM-DD (`error.invalidDate`). Datumfältet är ett datumfält. | Värdet kan visas som länk och skrivas i rapporten; ogiltiga värden ska inte sparas. |
| "Nästa rad utan faktor" finns också på skrivskyddade kort (post, kapitel, naken post) och på kortet för oläsbar data. Den hoppar till nästa rad med `[SAKNAS]` eller `[FEL]`, börjar om uppifrån, och lägger fokus i den radens kort (faktorfältet, omräkningsfältet vid enhetsfel, eller knappen på ett skrivskyddat kort). | Kedjan ska inte ta slut på en rad som saknar faktorfält. |
| Klimatdata som inte går att läsa (från en fil) ger `error.generic` och bara knappen "Ta bort klimatdata". | Fall som specifikationen inte tog upp; ingen gissning om vad datan skulle betyda. |
| Arbete och maskiner som redan har klimatdata (till exempel från ett bibliotek) får redigerbart kort och räknas med. Bara utan klimatdata visas "ej tillämpligt". | Beräkningen räknar en rad som har en faktor; kortet ska visa det som räknas. |
| Ångra-steget heter "Ändra klimatdata" (`card.undoLabel`). | Ångra-listan behöver en text. |

**Inställningar, huvud och rapport**

| Ändring | Varför |
|---|---|
| Ytvalet har ett eget val "Automatisk (BVO)" / "Automatisk (ingen BVO hittad)" (`settings.areaAuto`, `settings.areaAutoNone`). Ett valt nyckeltal som slutat gälla visas som "—". Listan är låst medan klimat är av. | Tillståndet "inget valt, använd BVO" måste gå att se och att välja tillbaka. |
| Huvudet utan täckta rader men med fel visar täckningen på tredje raden, inte "Inga rader med klimatdata ännu". | Det finns data; den går bara inte att räkna. |
| Rapportdialogen visar högst 1 000 rader i Faktorer och källor och i Saknas och fel, med upplysningen `report.truncated`. Utskrift och "Kopiera tabell" tar med alla. | Mycket stora kalkyler gjorde dialogen trög. |
| "Per kapitel" får en sista rad "Rader utanför kapitel" (`report.outsideChapters`) för resursrader på rotnivå. | Annars saknades deras kostnad och klimat i tabellen. |
| Varianter visas med namnet som sökväg genom överordnade varianter ("Optionsgrupp 1 / Option A"); rotgrenen `main` utelämnas i underordnade namn. | Samma namn kan finnas i flera grupper. |
| Rapporten varnar när faktorerna använder olika indikatorer (`report.mixedIndicators`, `report.indicatorUnrecognised`). | Summan blandar då indikatorer. |
| Fler orsaker i Saknas och fel (`report.reason.invalid`, `quantity`, `nonFinite`, `staleConversion`, `stage`). | Beräkningen skiljer på fler fel än de tre i specifikationen. |
| Rapporten byggs först när rapportspråket har lästs in (`report.loading`). | Annars kunde den visas eller skrivas ut med fel språk. |

**Texter och språkfiler**

| Ändring | Varför |
|---|---|
| Utöver `cell.openReport` kom 23 nycklar till i en integrationsrunda: `card.undoLabel`; `error.ambiguousNumber`, `error.invalidLink`, `error.invalidDate`, `error.chooseUnit`; `settings.areaAuto`, `settings.areaAutoNone`; `report.outsideChapters`, `report.mixedIndicators`, `report.indicatorUnrecognised`; `report.col.kg`, `report.col.dataType`, `report.col.coverage`, `report.col.perM2`, `report.col.assumption`, `report.col.estimate`; `report.reason.invalid`, `report.reason.quantity`, `report.reason.nonFinite`, `report.reason.staleConversion`, `report.reason.stage`; `report.loading`, `report.truncated`. | Behövdes för ändringarna ovan och för rapportens kolumnrubriker. |
| Alla 40 språk har `carbon.json`; 37 av dem är kopior av den engelska. | Det befintliga testet för språkparitet kräver samma filer i alla språk. |

**Utanför specifikationen**

| Ändring | Varför |
|---|---|
| Biblioteksval (paket D): väljs en biblioteksartikel med `carbon` i resursväljaren får den nya raden en egen kopia av klimatdatan, i samma ångra-steg som priset. Inget nytt gränssnitt; kortet visar datan som vanligt. | Planen (1.1) kräver att ett bibliotek kan bära både pris och klimatfaktor; specifikationen tog inte upp det. |
