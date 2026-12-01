# Splinta

Analysverktyg för matchloggen från **Splinter Cell Chaos Theory** (`ChaosTheory.log`).
Allt körs i webbläsaren: öppna sidan, släpp loggfilen och få statistik per spelare,
lag, karta och period. Filen laddas inte upp någonstans.

## Kom igång

```sh
npm start            # serverar sidan på http://localhost:8000
```

Öppna sidan och välj din `ChaosTheory.log` (eller dra in den). Lägger du filen som
`data/ChaosTheory.log` läses den in automatiskt. Sidan fungerar också på GitHub Pages
eftersom den inte behöver något byggsteg.

Snabb sammanfattning i terminalen:

```sh
npm run stats -- path/till/ChaosTheory.log
```

En fristående HTML-fil med loggen inbäddad, att dela eller öppna utan server:

```sh
npm run build -- splinta.html path/till/ChaosTheory.log
```

Publicerad på claude.ai (med kapabiliteten `artifact`) visar sidan knappen
**Ladda upp ny logg** för den som får ändra sidan. Sidan bygger då om sig själv
med den nya loggen inbäddad och publicerar en ny version, så alla besökare ser
den senaste loggen. Ingen npm eller annan installation behövs för det.

## Vyer

- **Översikt**: antal matcher, speltid, spionernas vinstandel och utveckling per månad, kvartal eller år.
- **Spelare**: vinstandel totalt och per sida, mål per spionmatch, kills och K/D som legosoldat, antal gånger som värd. Kolumnerna går att sortera.
- **Lag & möten**: exakta laguppställningar mot varandra, lagkamratspar och en tabell över inbördes möten.
- **Kartor**: spion- mot legovinster per karta, med varianterna (Enhanced, Phoenix's, UMP, Snake, PS2) ihopslagna eller uppdelade. Läget *Lag mot lag* visar för ett valt möte vilka kartor som är jämna mellan lagen, oavsett vem som spelade spion.
- **Matcher**: sökbar matchlista med detaljer per match.
- **Loggformat**: vilka format loggen innehåller, när de byttes, och vilka poster som är trasiga.

Filtren (datum, karta, spelare, uppställning, loggformat, bara avgjorda) gäller i alla vyer.
Under *Smeknamn / alias* kan du slå ihop namn, t.ex. `LogiMoxx = LogiMoX`. Namn jämförs
alltid utan skiftläge.

## Loggformatets förändringar

Spelet har skrivit matcherna på fyra sätt. Varje post känns igen för sig
(`src/parser.js`) och översätts till samma modell:

| | Format A (2021 – juni 2024) | Format B (juni 2024 – mars 2025) | Format C (mars 2025 – okt 2026) | Format D (okt 2026 –) |
|---|---|---|---|---|
| Sektioner | `[MATCHINFO]`, `[ENDGAMEINFO]` | `[MatchInfo]`, `[EndGameInfo]` | som B | bara `[TeamInfoSpy]`, `[TeamInfoMerc]`, `[EndGameInfo]` |
| Starttid | `NewGame=Thu Apr 01 16:09:40 2021` (lokal) | som A | `UTCTime=2025-03-31 18:56:41` (UTC) | saknas |
| Läge | `Alternate=falseMode=Multi` på en rad | `Alternate=False` + `Mode=Story` | som B | saknas (även karta) |
| Lag / vinnare | `SPY`/`MERC`, `Victory=SPY\|MERCS` | `Spy`/`Merc`, `Victory=Spies\|Mercs` | som B | som B, lag från uppställningen |
| Sant/falskt | `true`/`false` | `True`/`False` | som B | som B |
| Sista mål | `LastObjectiveTimetaken` | `LastObjectiveTimeTaken` | som B | som B |

Mer att tänka på:

- **Format D.** Sedan 20 oktober 2026 skrivs varje match utan startrad, `[MatchInfo]` och `[PlayerN]`. Matcherna räknas i vinster, sidor och laguppställningar, men inte i kart- eller tidsstatistik, och snitt per spelare räknas bara på matcher som har statistik.
- **Trasiga poster.** En post kan ha en start (`>>>>`) utan slut, när spelet kraschat eller matchen avbrutits, eller ett slut utan start. De markeras som *avbruten* eller *fragment* och räknas inte i statistiken, men listas under fliken Loggformat.
- **`Victory=None`.** Matcher som avslutats med QuitGame eller ReturnToLobby har ingen vinnare. De räknas bara om du stänger av filtret "Bara avgjorda".
- **Läge.** Format A skriver alltid `Multi`, så spelläget går inte att utläsa för de äldsta matcherna.
- **Tider.** `NewGame` är lokal tid utan tidszon. `UTCTime` räknas om till webbläsarens tidszon.
- **Kartnamn.** Kartnamnen har bytt skiftläge (t.ex. `Offshore Oilrig` och `OFFSHORE OILRIG`) och finns med prefix som `ENHANCED`/`ENH`, `PHOENIX'S`, `UMP`, `SNAKE` och `PS2`. Grundkartan används för att slå ihop dem.

## Utveckling

```sh
npm test
```

Testerna använder `test/fixtures/sample.log`, utdrag ur en riktig logg med alla tre format och båda sorterna av trasiga poster.

Struktur: `src/parser.js` (tolkning och normalisering), `src/analysis.js` (statistik),
`src/charts.js` (SVG-diagram), `src/app.js` (gränssnitt), `bin/sc-stats.js` (CLI).
