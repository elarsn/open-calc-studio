# Fork-konfiguration

Inställningar som skiljer Stadsverkstad-forken från upstream utan att ändra programkoden.
De ligger i byggkonfigurationen (Vite-filerna `.env.*` i repots rot) och läses när appen byggs eller startas.

## Standardvaluta för nya kalkyler

| | |
|---|---|
| Variabel | `VITE_DEFAULT_CURRENCY` |
| Värde i forken | `SEK` |
| Filer | `.env.development` (`npm run dev`) och `.env.production` (`npm run build`, även skrivbordsappen via Tauri) |
| Kod | `src/services/settings/defaultCurrency.ts` (`defaultCurrency`, `createNewEstimateSchedule`), `newEstimate` i `src/hooks/useFileOperations.ts` |

**Vad den gör.** En ny, tom kalkyl får den här valutan som `schedule.currency`. Utan variabeln, eller med ett ogiltigt värde, blir det `EUR` som i upstream.
Giltigt är tre bokstäver (`SEK`, `sek` och ` SEK ` fungerar alla).

Inställningen gäller när du själv skapar en ny kalkyl med:

- **Arkiv → Ny**
- plusknappen **Ny** i flikraden
- **Ny kalkyl** och **Guidad kalkyl** i startpanelen (Guidad kalkyl skapar en kalkyl bara om ingen är öppen)
- **Ny kalkyl** och **Ny** i mobilvyn
- **Ctrl+N**
- assistentens verktyg `calc_new_budget`

Den gäller aldrig importer, öppnade filer eller programmets tomma läge utan kalkyl.
Importerna i Arkiv-menyn, molnöppning och MCP-öppning skapar först en tom flik och lägger sedan filens uppgifter ovanpå. Den tomma fliken är därför alltid i EUR, så att en fil utan valutafält aldrig märks SEK.

För detta har två av upstreams testfiler (`src/test/backstageButtonAudit.test.tsx` och `src/test/documentButtonAudit.test.tsx`) ändrats, godkänt av Erik 2026-12-01: i var och en har mocken av `useFileOperations` fått `newEstimate`, och testet för Ny kontrollerar `newEstimate` i stället för `newFile` (tre rader per fil). Om upstream ändrar dem måste samma ändring göras igen.

**Vad den inte gör.**

- Öppnade filer behåller sin egen valuta. Exempelkalkylen som följer med appen är i EUR och förblir det.
- Importerade filer behåller den valuta som formatet anger. Format utan valutafält (bland annat CUF, TradXML, RSX, S01, SUFX, XTB, DNC, ONLV utan WKZ och BC3 utan DIVISA) märks EUR som förut, eftersom ingen gissning görs.
  Kontrollera därför valutan efter att du importerat en svensk fil i ett sådant format, och ändra den i **Projektuppgifter** vid behov.
- Belopp räknas aldrig om. Valutan talar bara om vilken valuta beloppen är i. Byter man valuta på en kalkyl står samma siffror kvar.
- Den fristående MCP-servern (`mcp-server/`) är en egen Node-process som inte läser Vite-filerna. Den startar fortfarande nya budgetar i EUR.
- Den gäller inte det hostade plattformsbygget (`.env.platform`).

**Ändra den.** Redigera raden `VITE_DEFAULT_CURRENCY=SEK` i båda filerna och starta om `npm run dev` (Vite läser `.env`-filerna bara vid start), eller bygg om appen.
Valutan för en enskild kalkyl ändras som förut i **Projektuppgifter**.

**Testerna laddar den inte, med avsikt.** Vitest kör i läget `test`, som inte läser `.env.development` eller `.env.production`.
Där är standardvalutan alltså `EUR`, vilket upstreams befintliga tester förutsätter. Forkens egna tester (`src/test/defaultCurrency.test.tsx`, `src/test/defaultCurrencyCallers.test.tsx`) sätter variabeln tillfälligt för att pröva SEK.

## Varning: prisbibliotek och valuta

Valutan på kalkylen och valutan på ett prisbibliotek kontrolleras när en artikel med pris hämtas. Ingenting räknas om.

- **De inbyggda biblioteken har inga priser** (varken det nederländska eller det engelska). En hämtad artikel får tomt pris och anteckningen att pris saknas, så inga eurobelopp kommer in i en SEK-kalkyl den vägen.
- **Ett bibliotek märkt EUR går inte att använda i en SEK-kalkyl.** Artikelväljaren vägrar med ett felmeddelande och ingen rad läggs till.
- **Ett bibliotek utan valutafält kopieras som det är.** Siffrorna hamnar i kalkylen och läses då som SEK, även om de var euro.
  Ett eget bibliotek ska därför alltid ange sin valuta.
