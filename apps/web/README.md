# @catan-online/web — "Eiland"

Browserversie met twee speelwijzen:

- **Online spelen** (fase 3): kamer maken, uitnodigingslink delen, lobby met chat, en spelen tegen elkaar via de [spelserver](../server). Na herladen of een weggevallen verbinding ga je automatisch verder. Het tabblad toont "● Jij bent aan zet" als je iets moet doen.
- **Aan één scherm** (hot seat, fase 2): 3 of 4 spelers om de beurt op hetzelfde apparaat.

Alle spelregels komen uit [`@catan-online/engine`](../../packages/engine); de app voegt geen eigen regels toe. Beide speelwijzen gebruiken dezelfde schermen (`GameTable`), die werken op de gefilterde `PlayerView` plus de legale acties van de speler achter het scherm.

> Werktitel en vormgeving zijn eigen werk (eigen naam, kleuren en tekeningen), zodat het project later zonder merk- of auteursrechtproblemen openbaar kan.

## Starten

```bash
npm install          # in de root van de repository
npm run dev          # spelserver + Vite op http://localhost:5173 (/ws gaat via een proxy naar poort 8080)
```

`npm run build` (typecheck + productiebuild naar `dist/`) en `npm test` werken vanuit de root of deze map.

## Wat er in zit

- **SVG-bord** dat als eiland op de zee-achtergrond van de app ligt: losse, afgeschuinde tegels met eigen getekende terreinpatronen en vector-iconen (boom, schaap, aar, bakstenen, rotsen, cactus), zandstrand met branding, havens als badges, nummerfiches met kansstipjes (6 en 8 in rood), havens, rover, wegen, dorpen en steden. Legale plekken lichten op en zijn klikbaar (berekend met `legalActions`).
- **Spelersbalk onder het bord:** je kaarten als stapeltjes per soort (grondstoffen en ontwikkelingskaarten, met aantal; net gekochte kaarten gestippeld), je punten (inclusief verborgen overwinningspunten), bouwknoppen voor weg, dorp, stad en ontwikkelingskaart met de kosten en hoeveel stukken je nog over hebt, en "Beurt beëindigen". Escape of "Annuleren" zet de bouwmodus uit.
- **Grote dobbelstenen** rechtsonder op het bord (op mobiel eronder): ze rollen even met wisselende vlakken en tuimelen op hun plek; als jij moet gooien gloeien ze op en kun je erop klikken.
- **Actiepaneel per fase:** opbouw, dobbelen, afleggen bij een 7 (per speler), rover verplaatsen en stelen, ontwikkelingskaarten spelen (ridder, stratenbouw, monopolie, uitvinding), bankhandel met je beste ratio en spelershandel (aanbod → accepteren/weigeren per speler → bevestigen).
- **Handen afschermen:** na de opbouw worden het paneel en de spelersbalk afgedekt tot de volgende speler bevestigt dat hij/zij het apparaat heeft.
- Spelersoverzicht (zichtbare punten, kaarten, ridders, langste route/riddermacht), bankvoorraad, **dobbelstatistiek** (gegooid vs. verwacht) en een Nederlandstalig **logboek**.
- **Automatisch opslaan** in de browser (`localStorage`); bij herladen kun je doorgaan.
- Responsive (telefoon tot desktop) en lichte/donkere modus.
- Optionele **seed** (onder "Geavanceerd") om een bord en worpen te herhalen.

## Fase 5: speelplezier

- **Botniveau** in de lobby: makkelijk, normaal of moeilijk (moeilijke bots doen je ook ruilvoorstellen).
- **Huisregels**: puntendoel (8/10/12/15), kaartlimiet bij een 7 (7 of 9) en de *vriendelijke rover* (niet naast spelers met minder dan 3 punten). In de lobby (host) en bij hot seat onder "Huisregels"; afwijkende regels staan als label bovenaan het spel.
- **Statistieken** per speler: opbrengst per grondstof, gestolen/beroofd, afgelegd, ruilen en 7'en — berekend uit de events (`src/game/stats.ts`), dus hetzelfde voor alle kijkers. Het eindscherm toont een samenvatting.
- **Animaties**: rollende dobbelstenen, stukken die op het bord "ploffen", een rover die naar zijn nieuwe tegel schuift en zwevende "+🌾" bij tegels die opbrengen. Uit bij *verminderde beweging* in het besturingssysteem.
- **Geluid** via de Web Audio API (geen bestanden): dobbelen, bouwen, kaarten, ruilen, stelen, winnen en een signaal als jij aan zet bent. Aan/uit met de luidsprekerknop (wordt onthouden).
- **Mobiel**: een vaste balk onderaan met wie er aan zet is en de belangrijkste knop (dobbelen / beurt beëindigen); logboek, statistieken en dobbelstenen staan in tabbladen.

## Structuur

| Bestand | Inhoud |
|---|---|
| `src/online/client.ts` | WebSocket-client met automatisch opnieuw verbinden en hervatten |
| `src/components/OnlineScreen.tsx` | Lobby (code, link, spelers, chat) en online spel |
| `src/components/HotseatScreen.tsx` | Hot seat met afgeschermde handen |
| `src/components/GameTable.tsx` | Gedeelde speltafel: bord, dobbelstenen, spelersbalk, acties, spelers, logboek |
| `src/components/PlayerDock.tsx` | Spelersbalk: kaarten, punten, bouwknoppen met voorraad |
| `src/components/DiceTray.tsx` | Grote dobbelstenen met rol-animatie |
| `src/game/useHotseatGame.ts` | Hot seat: spelstatus, `dispatch` via `applyAction`, logboek, opslaan |
| `src/game/labels.ts` | Nederlandse namen en logboekteksten |
| `src/components/Board.tsx` | SVG-bord |
| `src/components/BoardIcons.tsx`, `TerrainPatterns.tsx` | Eigen vector-iconen (terreinen, grondstoffen, speelstukken, ontwikkelingskaarten, dobbelsteenvlakken) en terreinpatronen |
| `src/components/ActionPanel.tsx` | Acties per fase, handel, afleggen |
| `src/components/Panels.tsx` | Spelers, bank, logboek |
| `src/components/Chat.tsx` | Chat in lobby en spel |
| `src/components/StatsPanel.tsx`, `InfoTabs.tsx` | Statistieken en tabbladen (logboek / statistieken / dobbelstenen) |
| `src/components/HouseRules.tsx`, `MobileBar.tsx`, `TurnClock.tsx` | Huisregels, mobiele actiebalk, aftelklok |
| `src/game/stats.ts`, `sound.ts`, `useGameFeedback.ts` | Statistieken uit events, Web Audio-geluiden en wanneer ze klinken |
| `src/components/DiceStats.tsx` | Staafdiagram van de worpen |
