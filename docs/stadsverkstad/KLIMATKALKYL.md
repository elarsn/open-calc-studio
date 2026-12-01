# Klimatkalkyl i Open Calc Studio: användarhandledning

Gäller Stadsverkstad-forken, steg 1 i `UTVECKLINGSPLAN.md`. Skriven 2026-12-01 mot koden på `feat/embodied-carbon`. Knapp- och fälttexter står som i programmet (`src/i18n/locales/sv/carbon.json`). Alla siffror i exemplen är påhittade.

## 1. Vad det är och inte är

Klimatdelen räknar kg CO₂e bredvid kostnaden, i samma kalkyl och på samma rader. Avgränsningen, som rapporten skriver den:

> Det här är en klimatkalkyl för tidiga skeden. Den omfattar produktskedet A1–A3 för de resurser som har en klimatfaktor i kalkylen. Transporter, byggproduktion, drift och slutskede ingår inte, och inte heller arbete, maskiner, påslag eller moms. Rader utan klimatfaktor är inte medräknade och redovisas under "Saknas och fel". Resultatet är ett beräkningsunderlag. Det är inte en certifierad livscykelanalys (LCA) och inte en klimatdeklaration.

Det här gäller alltid:

- **Kostnaderna påverkas inte.** Klimatdelen läser kalkylen men skriver aldrig i priser eller summor.
- **En saknad faktor är aldrig noll.** Raden räknas inte med, och det syns som ofullständig täckning.
- **Ingen enhet gissas.** Antingen går omräkningen att visa exakt, eller så är raden i fel.
- **Ingen data hämtas automatiskt.** Faktorer skrivs in för hand eller följer med från ett bibliotek. Automatisk hämtning (till exempel Boverkets klimatdatabas) är steg 2 i planen.
- Bara skede **A1–A3** räknas. Datamodellen kan lagra A4 och A5, men programmet räknar och visar dem inte än.

## 2. Slå på och välj referensyta

Klimat slås på per kalkyl, på två ställen som gör samma sak:

- knappen **Klimat** i menyfliken Kalkyl, gruppen Projekt (bredvid Varianter), eller
- rutan **Klimat** i dialogen Projektuppgifter: kryssrutan **Räkna klimat i den här kalkylen**.

När klimat är på kommer två skrivskyddade kolumner sist i rutnätet, **Klimatfaktor** (kg/enh) och **kg CO₂e** (A1–A3). I vyn för inschrijfstaat kommer bara **kg CO₂e**. Kortet **Klimatdata** kommer i egenskapspanelen, blocket **Klimat · A1–A3** i arbetsytans huvud och knappen **Klimat** i menyfliken Rapporter.

**Yta för kg CO₂e/m²** väljs i samma ruta i Projektuppgifter. Listan visar projektets nyckeltal som har enheten m² och ett värde större än 0, till exempel `BVO – 145 m²`. Valen:

| Val | Vad som används |
|---|---|
| **Automatisk (BVO)** | Det första nyckeltalet som heter exakt `BVO`, har enheten m² och ett värde större än 0. Står det **Automatisk (ingen BVO hittad)** finns inget sådant, och inget per-m²-tal visas. |
| Ett nyckeltal | Det nyckeltalet. Slutar det gälla (enhet eller värde ändras) visas inget per-m²-tal, och listan visar "—". Programmet faller då inte tillbaka på BVO. |
| **Ingen (visa inte per m²)** | Inget per-m²-tal. |

Finns inget nyckeltal i m² med värde står det i stället: "Det finns inget nyckeltal i m² med värde. Lägg till ett under Projektnyckeltal, till exempel BVO." Listan går inte att ändra medan klimat är av.

## 3. Ange en faktor

Markera en resursrad. Kortet **Klimatdata** i egenskapspanelen är platsen där allt matas in. Dit kommer du också genom att dubbelklicka på en klimatcell, trycka Enter eller F2 på den, eller klicka på ett märke i cellen. Esc i kortet lämnar tillbaka fokus till rutnätet.

**Bara faktorn är obligatorisk.** Skriv talet i **Klimatfaktor A1–A3** och tryck Enter eller lämna fältet. Bredvid står **kg CO₂e per** med en lista över enheter (st, m, m², m³, kg, ton, tim, dagar, km, ggr, klump, v, mån, post). Den förvalda enheten är radens. Vill du ha en annan, välj den före eller efter att du skrivit faktorn. Har raden en enhet som inte går att använda (till exempel %) säger kortet "Välj vilken enhet faktorn gäller per. Radens enhet går inte att använda." och faktorn sparas när du valt enhet.

En ny klimatdata får datatypen **Egen**, tom källa och dagens datum som "Tillagd".

**Datatyp.** Tre val, med hjälptext under:

| Val | Hjälptext |
|---|---|
| Generisk | Genomsnittsvärde ur en databas. |
| Specifik | Värde för en viss produkt, t.ex. ur en EPD. |
| Egen | Eget antagande. Skriv i noteringen vad det bygger på. |

Ändrar du faktorn eller enheten för hand på en rad vars datatyp inte är Egen, sätts datatypen till Egen och kortet säger "Värdet har ändrats för hand. Datatypen är därför satt till Egen." Skälet: källan intygar inte ett tal den inte innehåller. Byter du enhet tas en sparad omräkning bort, eftersom den inte längre betyder samma sak.

**Källa.** Fälten **Källa**, **Version**, **Datum för uppgiften**, **Indikator** (Inte angiven, GWP-GHG, GWP-total, GWP-fossil) och **Notering**. Under **Fler källuppgifter** finns **Id i källan** och **Länk**. Fälten går att fylla i först när raden har en faktor. Länken måste börja med `http://` eller `https://`, och datumet skrivs ÅÅÅÅ-MM-DD.

Källa är inte obligatorisk. Saknas den säger kortet "Källa saknas. Faktorn räknas, men redovisas som ”källa saknas” i rapporten." En faktor 0 räknas som 0. Utan notering säger kortet "Faktorn är 0. Skriv varför i noteringen, så att det framgår att det är ett medvetet antagande."

**Spara och ångra.** Varje fält sparas vid Enter eller när du lämnar det. Varje verklig ändring är ett ångra-steg ("Ändra klimatdata"). Esc i ett fält slänger det du just skrev. **Ta bort klimatdata** tar bort allt på raden i ett ångra-steg, utan bekräftelseruta; raden blir "saknas".

**Nästa rad utan faktor** hoppar till nästa rad i kalkylens ordning som är märkt saknas eller fel, och börjar om uppifrån efter sista raden. Raden markeras och dess kort tar fokus. Finns ingen kvar står det "Alla rader som behöver en klimatfaktor har en."

**Kortet på andra rader:**

| Rad | Kort |
|---|---|
| Post eller kapitel | Skrivskyddat. Summan, märke (komplett, delvis, saknas, fel, ej tillämpligt), raden "3 av 5 rader har klimatfaktor" och listan **Rader att komplettera** där varje rad är en knapp. |
| Post med kostnad men utan resursrader | "Posten har en kostnad men inga resursrader. Lägg till en resursrad för att kunna ange klimatfaktor." |
| Arbete eller maskiner utan faktor | "Arbete och maskiner ligger utanför A1–A3 och räknas inte." |
| Arbete eller maskiner som redan har en faktor (till exempel från ett bibliotek) | Redigerbart kort; raden räknas med. |
| Påslagsrad i en post, text- och tomrad, rader i staarten | Inget kort. |

Klimatdata som inte går att läsa (till exempel en trasig fil) ger "Radens klimatvärde kan inte räknas. Kontrollera enhet, omräkning och faktor." och kortet erbjuder bara **Ta bort klimatdata** (och **Nästa rad utan faktor**).

## 4. Enheter och omräkning

Mängden räknas om till den deklarerade enheten i den här ordningen:

1. **Samma enhet:** mängden används som den är.
2. **Inbyggt par:** kg ↔ ton och m ↔ km, faktor 1 000. Kortet visar till exempel `1 kg = 0,001 ton (inbyggd omräkning)`. Det inbyggda paret gäller före en sparad omräkning.
3. **Egen omräkning:** fältet **Omräkning från radens enhet**, `1 m³ = [ … ] kg`, med ett fält för underlaget (**Underlag för omräkningen, t.ex. densitet**). Talet måste vara större än 0.
4. Annars är raden i **fel**.

Inga andra par finns. Ytor, volymer och tider räknas aldrig om av sig själva.

Mängden är samma mängd som kostnaden räknas på: radens antal, eller antal × norm ÷ kapacitet när raden har en produktionsnorm men inget eget arbetspris.

### Exempel 1: rad i m³, faktor per kg och en densitet

Rad "Betong, exempel": 14 m³. Faktor 0,12 kg CO₂e per kg, densitet 2 400 kg/m³ (påhittade värden).

1. Välj **kg** i listan **kg CO₂e per** och skriv `0,12` i **Klimatfaktor A1–A3**.
2. Kortet säger: "Raden har enheten m³ men faktorn gäller per kg. Ange hur många kg en m³ motsvarar. Ingen omräkning antas." Raden är märkt fel och räknas inte.
3. Skriv `2 400` i fältet `1 m³ = [ ] kg`. Skriv underlaget i fältet under, till exempel "densitet, exempelvärde".

Resultat: 14 × 2 400 × 0,12 = **4 032 kg CO₂e**. Cellen **Klimatfaktor** visar `0,12 /kg`, cellen **kg CO₂e** visar `4 032`, och verktygstipset visar `14,00 m³ × 2 400 kg/m³ × 0,12 kg CO₂e/kg = 4 032 kg CO₂e`. I rapporten står omräkningen under Antaganden som "Omräkning m³ → kg".

### Exempel 2: rad i kg, faktor per ton

Rad "Armering, exempel": 3 500 kg. Faktor 1 200 kg CO₂e per ton (påhittat värde).

1. Välj **ton** i listan och skriv `1 200`.
2. Kortet visar `1 kg = 0,001 ton (inbyggd omräkning)`. Ingen omräkning behöver anges.

Resultat: 3 500 ÷ 1 000 × 1 200 = **4 200 kg CO₂e**. Cellen **Klimatfaktor** visar `1 200 /ton` och verktygstipset `3 500,00 kg × 0,001 ton/kg × 1 200 kg CO₂e/ton = 4 200 kg CO₂e`.

### Felen

| Text i kortet | Betyder | Gör så här |
|---|---|---|
| Raden har enheten {rad} men faktorn gäller per {enhet}. Ange hur många … Ingen omräkning antas. | Enheterna skiljer sig, är inget inbyggt par, och ingen omräkning finns. | Ange omräkningen, eller byt enhet i **kg CO₂e per**. |
| Omräkningen angavs för {gammal}, men raden har nu enheten {ny}. Ange omräkningen på nytt. Under: "Tidigare: 1 m² = 12 kg". | Radens enhet har ändrats efter att omräkningen angavs. | Ange omräkningen för den nya enheten. |
| Omräkningen måste vara ett tal större än 0. | Noll, negativt eller inget tal. | Skriv ett tal större än 0. |
| Radens klimatvärde kan inte räknas. Kontrollera enhet, omräkning och faktor. | Annat fel: radens mängd eller pris är inte ett tal, klimatdatan går inte att läsa, resultatet är för stort, eller radens enhet (till exempel %) kan inte räknas om. | Kontrollera raden, eller ta bort klimatdatan och ange den på nytt. |

## 5. Så skrivs tal

Programmet gissar aldrig vad ett tal betyder. Med svenskt gränssnitt är **komma alltid decimaltecken**. Mellanslag får gruppera tusental, men bara i grupper om exakt tre siffror. Punkt godtas som decimaltecken bara när det inte kan förväxlas med en tusentalsavgränsare.

| Skrivet | Läses som | |
|---|---|---|
| `0,12` | 0,12 | godtas |
| `2400`, `2 400` | 2 400 | godtas |
| `2 400,5` | 2 400,5 | godtas |
| `-0,5` | −0,5 | godtas (negativa faktorer är tillåtna) |
| `2.4` | 2,4 | godtas (inte tre siffror efter punkten) |
| `0.125` | 0,125 | godtas (heltalsdelen är noll) |
| `1234.567` | 1 234,567 | godtas (fyra siffror före punkten kan inte vara en tusengrupp) |
| `2,400` | **2,4** | godtas, eftersom komma är decimaltecken. Se upp. |
| `1.234`, `2.400` | — | avvisas: kan vara 1,234 eller 1 234 |
| `1.234,5`, `1,234.5`, `1.234.567` | — | avvisas: punkt eller komma används som tusentalsavgränsare |
| `10 20`, `1 0000` | — | avvisas: mellanslaget är ingen tusengrupp |
| `5.`, `1e3`, `12 kg` | — | avvisas: inte ett tal |

Ett tal som kan läsas på två sätt ger "Talet kan läsas på två sätt. Skriv det utan tusentalsavgränsare och med , som decimaltecken." Övriga ger "Ange faktorn som ett tal." Inget sparas förrän talet är giltigt. Samma regler gäller omräkningen.

Decimaltecknet följer gränssnittets språk. Med engelskt gränssnitt är punkt decimaltecken och `1,234` avvisas i stället.

## 6. Hur täckningen räknas

Täckning anges alltid i antal rader ("14 av 18 rader"), aldrig i procent.

| Rad | Räknas som |
|---|---|
| Resursrad med användbar faktor, även en uttrycklig 0 | tillämplig och täckt |
| Resursrad utan klimatdata (material, underentreprenad, övrigt) | tillämplig, **saknas** |
| Resursrad där faktor för A1–A3 saknas i klimatdatan | tillämplig, **saknas** |
| Resursrad med fel (enhet, omräkning, oläslig data, mängd eller pris som inte är ett tal) | tillämplig, **fel** |
| Arbete eller maskiner utan faktor | ej tillämplig |
| Arbete eller maskiner med faktor | tillämplig, räknas som andra rader |
| Resursrad med mängd exakt 0 | ej tillämplig |
| Påslagsrad i en post (procentrad) | ej tillämplig, även med faktor |
| Text- och tomrad | ej tillämplig |
| Rader i staarten (påslag, moms, avrundning) | ingår aldrig |

**Poster och kapitel** har ingen egen klimatdata. Deras värde är summan av raderna under. Märket blir:

- **komplett:** alla tillämpliga rader under har en faktor;
- **delvis:** några har det. Talet är summan av de täckta raderna och visas aldrig utan märket;
- **saknas:** ingen tillämplig rad under har en faktor. Är alla tillämpliga rader under i fel (och ingen saknar faktor) står **fel** i stället;
- tomt: ingen tillämplig rad alls.

**Post med eget pris.** Programmet räknar en posts eget pris när raderna under den tillsammans kostar exakt 0. Finns då ingen tillämplig resursrad under posten (en "naken post") räknas posten som en tillämplig rad som saknas: den har en kostnad men ingen rad som kan bära en faktor. Finns tillämpliga rader under (till exempel en klumpsumma på posten och oprissatta materialrader med faktor) kommer klimatet från de raderna.

## 7. Summan följer kostnadens rader

Klimatsumman räknas över samma rader som kostnadstotalen bredvid:

- **Varianter av:** alla rader.
- **Varianter på, en variant aktiv:** bara raderna i den varianten, som för kostnaden.
- **Varianter på, ingen aktiv ("(alla)"):** alla varianters rader, som kostnaden. Blocket i huvudet heter då **Klimat · A1–A3 · alla varianter**.

En rad vars överordnade rad inte ingår i urvalet räknas inte, och inte heller rader under en resursrad som själv ligger i en post eller ett kapitel. Rader med samma id räknas en gång. Allt detta följer kalkylatorns egna regler för kostnadstotalen.

**Blocket i huvudet** visar summan, täckningen och, om en yta finns, kg CO₂e/m², till exempel `14 av 18 rader · 86,1 kg CO₂e/m² BVO`. En ofullständig summa ger ett ofullständigt per-m²-tal; märket **delvis** på summan gäller båda. Finns inga data alls står **saknas** och "Inga rader med klimatdata ännu". Klick på blocket öppnar klimatkalkylen. I mobilvyn finns en skrivskyddad rad **Klimat A1–A3** under kostnaden.

**Talformat.**

| Värde | Visas |
|---|---|
| kg CO₂e i rutnät och tabeller | heltal; under 1 kg en gällande siffra; exakt 0 som `0` |
| Summa i huvudet och rapportens sammanfattning | under 10 000 kg i kg (`9 870 kg CO₂e`); från 10 000 kg i ton med tre gällande siffror (`12,5 t CO₂e`) |
| Klimatfaktor i rutnätet | högst tre gällande siffror under 1 000 (`0,12`, `315`); från 1 000 hela talet (`1 234`) |
| Klimatfaktor i verktygstipset | upp till sex gällande siffror, så att multiplikationen går att räkna efter |
| kg CO₂e/m² | en decimal under 100 (`86,1`), annars heltal |

Ett tal som inte är noll visas aldrig som `0`; då visas en gällande siffra. Beräkningen avrundar inte, bara visningen. En postsumma kan därför skilja någon enhet från summan av de avrundade raderna.

## 8. Rapporten: klimatkalkylen

Öppnas med **Klimat** i menyfliken Rapporter, gruppen Rapportering, med blocket i huvudet, eller med märket i rutnätets totalrad. Rapporten läser bara; den ändrar inget. Språket följer inställningen för rapportspråk. Rapporttexterna finns på engelska, svenska och nederländska; andra språk får engelska.

Överst: projektnamn · projektnummer · variant · datum. Därefter:

| Avsnitt | Innehåll |
|---|---|
| Avgränsning | Texten i avsnitt 1 här. Alltid först, alltid med i utskriften. |
| 1 Sammanfattning | **Totalt A1–A3** (med **delvis** när summan är ofullständig), **Täckning** ("12 av 14 rader har klimatfaktor · 1 saknas · 1 med fel"), **Per m²** när en yta finns, och **Kalkyl exkl. moms**. Använder raderna olika indikatorer står en varning om att summan blandar dem. |
| 2 Per kapitel | Kod, Kapitel, Kostnad, kg CO₂e, Täckning. Resursrader som ligger utanför kapitel samlas i raden **Rader utanför kapitel**. |
| 3 Varianter | Bara när varianter är på. En rad per variant: Variant (namnet som sökväg, till exempel "Optionsgrupp 1 / Option A"), Kalkyl exkl. moms, kg CO₂e, Täckning, kg CO₂e/m². Den aktiva varianten står i fetstil med "(aktiv)". Kostnad och klimat räknas över samma rader för varje variant. |
| Faktorer och källor | En rad per resursrad med användbar faktor, i kalkylens ordning: Nr, Beskrivning, Mängd, Enh, Faktor, per, Omräkning, kg CO₂e, Datatyp, Källa/version/datum, Notering. Tom källa skrivs "källa saknas". |
| Antaganden | Rader med **Eget värde**, rader med **Faktor 0**, och varje egen omräkning ("Omräkning m³ → kg") med underlaget. |
| Saknas och fel | Nr, Beskrivning, Orsak: faktor saknas, kostnad men inga resursrader, enheten kan inte räknas om, omräkningen angavs för en annan enhet, klimatdata går inte att läsa, radens mängd eller pris är inte ett tal, resultatet är för stort för att visas, faktor saknas för skedet. |
| Inte medräknat | Antal rader med arbete och maskiner, plus påslag, moms och avrundning. |

Avsnitten efter Per kapitel numreras i ordning; utan varianter blir Faktorer och källor nummer 3.

**Nr** är samma radnummer som rutnätet visar (till exempel 21.01.01), även under en aktiv variant. Ett kapitel, en variant eller en kalkyl utan någon tillämplig rad har tom täckning i stället för "0 av 0 rader".

Dialogen visar högst 1 000 rader i Faktorer och källor och i Saknas och fel, med en upplysning om det. **Kopiera tabell** och **Skriv ut** tar med alla rader. **Kopiera tabell** kopierar tabellen Faktorer och källor som tabbseparerad text med rubrikrad, färdig att klistra in i Excel. Textceller som börjar med `=`, `+`, `-` eller `@` får en apostrof först, så att Excel inte läser dem som formler. Talkolumnerna undantas, så att negativa tal förblir tal. **Skriv ut** går genom programmets befintliga HTML-utskrift.

## 9. Bibliotek

En artikel i ett JSON-bibliotek kan bära ett `carbon`-block. När du väljer artikeln i resursväljaren får den nya raden en egen kopia av blocket, i samma steg som priset: ett **Ångra** tar bort båda. Kopian bär bibliotekets id och version, artikelns id och tidpunkten. Datatypen är den biblioteket anger, till exempel Generisk; ändrar du faktorn blir den Egen.

- Blocket kontrolleras strikt när biblioteket läses in. Ett fel stoppar hela filen med ett meddelande som namnger artikeln.
- Bara JSON-bibliotek kan bära klimat. CSV, Excel, BMEcat och ZSX har ingen klimatkolumn. De inbyggda biblioteken har ingen klimatdata.
- Prisuppdateringen uppdaterar inte klimat. En uppdatering av klimat från en nyare biblioteksversion hör till steg 2.

Format, regler och ett komplett exempel: [Price library format](../price-library-format.md#embodied-carbon-on-an-article-stadsverkstad-fork).

## 10. Filer och kompatibilitet

- Klimatdatan sparas på raden (`carbon`) och i kalkylens inställningar (`schedule.carbon`). Filformatet är fortfarande 2.4.0; fälten är valfria.
- En kalkyl som aldrig haft klimat på sparas utan klimatfält. Äldre filer öppnas och sparas oförändrade.
- Stänger du av klimat ligger klimatdatan kvar på raderna och kommer tillbaka när du slår på igen.
- En äldre version av programmet behåller klimatdatan men visar och uppdaterar den inte. Byter du enhet på en rad där, märks raden som fel nästa gång filen öppnas här.
- Redigerar du klimatdatan på en rad skrivs den om i normaliserad form: okända fält och skeden utöver A1–A3, A4 och A5 försvinner då på den raden.

Detaljer: [Het .ifcCalc-bestandsformaat](../ifccalc-formaat.md#klimaatgegevens-carbon-stadsverkstad-fork).

## 11. Kända begränsningar

- **Ändringshistoriken per rad** visar inte klimatändringar. De går att ångra, men syns inte i radens historik.
- **Utskrift och Kopiera tabell i skrivbordsappen** (Tauri) är inte provade. De är byggda på vägar som i dag används i webbversionen.
- **Utseendet** är granskat från skärmbilder en gång (skrivbords- och mobilbredd, ljust och mörkt tema, engelska och svenska). Rättningarna efter den granskningen är inte kontrollerade från nya skärmbilder än.
- **Procentrader under variantfilter.** En procentrad i en post får sitt pris av kalkylatorn, och det sparade värdet kommer från beräkningen över alla varianter. Tar en aktiv variant bort de prissatta raderna i en post kan procentradens sparade pris vara inaktuellt. Postens eget pris ses då inte som gällande, och posten kan missas som "kostnad men inga resursrader". Att stänga det kräver en ny körning av hela kalkylatorn, vilket klimatmodulen inte gör.
- **Prisavrundning.** I en kalkyl med avrundningsregel kan en underpost vars rader tar ut varandra exakt få ett avrundat belopp som inte är noll. Klimatmodulen räknar utan avrundning och kan då märka den överordnade posten som "kostnad men inga resursrader" i onödan. Felet går åt det försiktiga hållet: det överflaggar och döljer aldrig något.
- **Bara A1–A3.** A4 och A5 kan finnas i data men räknas inte.
- **Blandade indikatorer** summeras ändå; rapporten varnar.
- **Ingen inmatning i cellen.** Klimatkolumnerna är skrivskyddade; allt matas in i kortet.
- **Mobilvyn** visar bara summeringsraden. Kort och rapport finns i skrivbordsvyn.
- **Ingen automatisk datahämtning** och ingen uppdatering av klimat från bibliotek. Båda hör till steg 2.
- Resultatet är ett beräkningsunderlag för tidiga skeden: inte en certifierad LCA och inte en klimatdeklaration.
