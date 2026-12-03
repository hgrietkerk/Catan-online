# @catan-online/web — "Eiland"

Browserversie met twee speelwijzen:

- **Online spelen** (fase 3): kamer maken, uitnodigingslink delen, lobby met chat, en spelen tegen elkaar via de [spelserver](../server). Na herladen of een weggevallen verbinding ga je automatisch verder. Het tabblad toont "● Jij bent aan zet" als je iets moet doen.
- **Uitnodigen** (online): de host kiest het aantal spelers en de andere instellingen en stuurt de link, bijvoorbeeld via "📲 Uitnodigen via WhatsApp". In WhatsApp verschijnt dan een kaart met een plaatje van het eiland, "Hans nodigt je uit voor een rondje Eiland" en de instellingen in één regel. Wie de link opent, krijgt een **welkomstscherm** met wie uitnodigt, hoe het spel is ingesteld (aantal spelers, tijd per beurt, chat, huisregels) en wie er al zijn, en meldt zich aan met zijn of haar naam. Heeft de host een aantal spelers gekozen, dan **begint het spel vanzelf** zodra dat aantal er is (bots tellen mee); de host kan ook eerder starten. Is het spel al begonnen, dan kun je meekijken.
- **Verlaten of stoppen** (online): "Verlaten" tijdens het spel opent een keuze. *Even weg* bewaart je plek: bij samen online speelt na 30 seconden een bot voor je (is niemand meer online, dan pauzeert het spel), op je gemak loopt het spel gewoon door. Je komt terug via dezelfde link of "Je spellen". Kamers zonder spelers worden na 3 dagen (samen online) of 21 dagen (op je gemak) opgeruimd. De host kan het spel ook **voor iedereen stoppen** (met een tweede bevestiging): de kamer verdwijnt, de anderen zien "Hans heeft het spel gestopt" en wie niet online is krijgt dat als seintje.
- **Op je gemak** (offline spelen): de host kiest de tijd per beurt zelf, van 1 minuut tot 24 uur. Vanaf 10 minuten kun je Eiland gewoon sluiten en krijgt wie aan de beurt is een seintje (zie [hieronder](#op-je-gemak-offline-spelen)).
- **Uitleg** (`src/components/Guide.tsx`): de knop "📖 Uitleg" op het beginscherm, in de lobby, bovenaan het spel (ook aan één scherm) en "Nog nooit gespeeld? Zo werkt Eiland" op het welkomstscherm openen een venster met vier tabbladen: *Spelregels* (punten, opbouw, je beurt, bouwkosten uit de engine, ruilen, de 7 en de rover, ontwikkelingskaarten, 5–6 spelers en de tijd per beurt; met de huisregels en de beurttijd van het spel), *Online spelen* (uitnodigen, tijd per beurt, samen online), *Op je gemak* (wat er anders is en waar je op let) en *Weg of stoppen* (even weg, het spel stoppen, hoe lang een kamer blijft). In een spel op je gemak opent de uitleg op dat tabblad en staat erbij wat voor spel het is ("Dit spel: 24 uur per beurt, dus je speelt op je gemak."). Sluiten met ×, Escape of een tik ernaast; tabbladen wisselen kan ook met de pijltjestoetsen.
- **Aan één scherm** (hot seat, fase 2): 3 tot 6 spelers om de beurt op hetzelfde apparaat.
- **5–6 spelers** (online en hot seat): groter eiland (30 tegels), zes spelerskleuren, en na elke beurt een **bouwronde**: wie iets kan bouwen, krijgt de bouwknoppen en "Klaar met bouwen". Rond het bord zitten de anderen links, tegenover (meerdere) en rechts; op mobiel als strook over twee rijen.

Alle spelregels komen uit [`@catan-online/engine`](../../packages/engine); de app voegt geen eigen regels toe. Beide speelwijzen gebruiken dezelfde schermen (`GameTable`), die werken op de gefilterde `PlayerView` plus de legale acties van de speler achter het scherm.

> Werktitel en vormgeving zijn eigen werk (eigen naam, kleuren en tekeningen), zodat het project later zonder merk- of auteursrechtproblemen openbaar kan.

## Starten

```bash
npm install          # in de root van de repository
npm run dev          # spelserver + Vite op http://localhost:5173 (/ws gaat via een proxy naar poort 8080)
```

`npm run build` (typecheck + productiebuild naar `dist/`) en `npm test` werken vanuit de root of deze map.

## Wat er in zit

- **Startscherm** met de titel "Eiland — voor supermannen" boven een groot, schuin eiland op zee (het echte bord, met een paar dorpen, steden en wegen; `src/components/StartBackdrop.tsx`). Dezelfde achtergrond staat achter de lobby.

- **SVG-bord** dat als eiland op de zee-achtergrond van de app ligt: losse, afgeschuinde tegels met eigen getekende terreinpatronen en vector-iconen (boom, schaap, aar, bakstenen, rotsen, cactus), zandstrand met branding, havens als badges, nummerfiches met kansstipjes (6 en 8 in rood), havens, rover, wegen, dorpen en steden. Legale plekken lichten op en zijn klikbaar (berekend met `legalActions`).
- **Spelersbalk onder het bord:** je kaarten als stapeltjes per soort (grondstoffen en ontwikkelingskaarten, met aantal; net gekochte kaarten gestippeld), je punten (inclusief verborgen overwinningspunten), bouwknoppen voor weg, dorp, stad en ontwikkelingskaart met de kosten en hoeveel stukken je nog over hebt, en "Beurt beëindigen". Escape of "Annuleren" zet de bouwmodus uit.
- **Grote dobbelstenen** rechtsonder op het bord (op mobiel eronder): ze rollen even met wisselende vlakken en tuimelen op hun plek; als jij moet gooien gloeien ze op en kun je erop klikken.
- **Actiepaneel per fase:** opbouw, dobbelen, afleggen bij een 7 (per speler), rover verplaatsen en stelen, ontwikkelingskaarten spelen (ridder, stratenbouw, monopolie, uitvinding), bankhandel met je beste ratio en spelershandel (aanbod → accepteren, weigeren of **tegenbod** per speler → bevestigen). Een tegenbod begint met het omgekeerde van het aanbod, zodat je alleen hoeft bij te stellen; de aanbieder ziet "Akkoord: ruil met …".
- **Handen afschermen:** na de opbouw worden het paneel en de spelersbalk afgedekt tot de volgende speler bevestigt dat hij/zij het apparaat heeft.
- Spelersoverzicht (zichtbare punten, kaarten, ridders, langste route/riddermacht), bankvoorraad, **dobbelstatistiek** (gegooid vs. verwacht) en een Nederlandstalig **logboek**.
- **Automatisch opslaan** in de browser (`localStorage`); bij herladen kun je doorgaan.
- Responsive (telefoon tot desktop) en lichte/donkere modus.
- Optionele **seed** (onder "Geavanceerd") om een bord en worpen te herhalen.

## Fase 5: speelplezier

- **Botniveau** in de lobby: makkelijk, normaal, moeilijk of ultra (moeilijke bots doen je ook ruilvoorstellen; ultra speelt om te winnen, zie de [engine](../../packages/engine/README.md#ultra-bot)).
- **Huisregels**: puntendoel (8/10/12/15), kaartlimiet bij een 7 (7 of 9) en de *vriendelijke rover* (niet naast spelers met minder dan 3 punten). In de lobby (host) en bij hot seat onder "Huisregels"; afwijkende regels staan als label bovenaan het spel.
- **Statistieken** per speler: opbrengst per grondstof, gestolen/beroofd, afgelegd, ruilen en 7'en — berekend uit de events (`src/game/stats.ts`), dus hetzelfde voor alle kijkers. Het eindscherm toont een samenvatting.
- **Animaties**: rollende dobbelstenen, stukken die op het bord "ploffen", een rover die naar zijn nieuwe tegel schuift en zwevende "+🌾" bij tegels die opbrengen. Uit bij *verminderde beweging* in het besturingssysteem.
- **Geluid** via de Web Audio API (geen bestanden): dobbelen, bouwen, kaarten, ruilen, stelen, winnen en een signaal als jij aan zet bent. Aan/uit met de luidsprekerknop (wordt onthouden).
- **Mobiel**: een vaste balk onderaan met wie er aan zet is en de belangrijkste knop (dobbelen / beurt beëindigen); logboek, statistieken en dobbelstenen staan in tabbladen.

## Samen spelen (sociaal)

- **Wat deden de anderen?** Tijdens de beurt van een bot of andere speler staat bovenaan het bord steeds wat die net deed ("Bot Ada 🔨 bouwde een weg"). In de zijbalk staat "Sinds jouw vorige beurt": per speler een korte samenvatting (gooide, kreeg, bouwde, ruilde, rover, stelen, kaarten, langste route…), met "jij"/"jou" waar het jou betreft. Wat zij sinds jouw vorige beurt bouwden, licht even op het bord op. Ook bij hot seat (`src/game/recap.ts`).
- **Tempo van de bots** (lobby): snel, normaal of rustig. Bots wachten langer na het gooien en aan het begin van hun beurt, zodat je de dobbelstenen en de opbrengst kunt volgen.

- **Reacties** (online): de 😊-knop linksonder op het bord opent emoji (👍 😂 😮 😡 😭 👏 🤝 🙏) die bij iedereen even omhoog zweven, met de naam van de afzender.
- **Snelle zinnen**: "Iemand hout?" (per grondstof), "Goed gespeeld!", "Sorry!", "Pech!" en meer, met één tik — handig op mobiel.
- **Tekstballonnen**: chatberichten van anderen verschijnen een paar seconden linksboven op het bord, zodat je ze ook ziet als de chat buiten beeld is.
- **Grote momenten** (ook bij hot seat): langste handelsroute, grootste riddermacht, een flinke monopolie en "nog maar 1 punt nodig!" verschijnen groot midden op het bord, met een fanfare.
- **Prijzen na afloop**: Rijkste oogst, Pechvogel, Rovermagneet, Zakkenroller, Handelaar van de avond en Zevenkoning (`src/game/awards.ts`).
- **Nog een potje** (online): iedereen klikt "Nog een potje!"; doen alle verbonden spelers mee, dan ga je samen terug naar de lobby met dezelfde spelers en instellingen.
- **Porren**: denkt iemand al 15 seconden na, dan kun je hem/haar met "👉 Por" (bij de spelers) een seintje geven — met geluid en een opvallende ballon. Maximaal één keer per 30 seconden per speler.
- **Dempen**: 🔈 bij een speler verbergt diens chat, reacties en ballonnen (alleen voor jou; blijft bewaard zolang het tabblad open is).
- **Chat: netjes of volwassen**: in de lobby kiest de host "Netjes" (standaard: grove woorden worden sterretjes) of "Volwassenenversie (18+)" (niets wordt weggesterd); in het spel staat dan "18+" bij de chat. De host kan in de lobby ook spelers verwijderen.
- **Rondom het bord** (online): de andere spelers zitten aan de kanten van het bord, in beurtvolgorde vanaf jouw plek onderaan (de volgende links van je, dan tegenover, dan rechts; met drie spelers schuin tegenover). Elke plek toont het camerabeeld (of een avatar, 🤖 voor bots), naam, punten, kaarten, of iemand meepraat, een groene ring als iemand praat en "aan zet" bij wie aan de beurt is. Je eigen camerabeeld staat in de spelersbalk. Op mobiel staan de anderen als strook boven het bord. Plekken zonder camera zijn compact (avatar naast naam en punten). Met de knop **🪑 Rond het bord** bovenin zet je dit uit: dan staan de spelers en camerabeelden alleen in de zijbalk en krijgt het bord alle ruimte (de keuze wordt per browser onthouden).
- **Alles in één scherm** (groot scherm): het spel is precies één scherm hoog; het bord vult de vrije ruimte, de spelersbalk staat onderaan en alleen de zijbalk scrolt. Bij een heel laag scherm scrolt de pagina.
- **Spraak en video** (online, in lobby én spel): "Start spraakgesprek" vraagt pas dan om je microfoon. Daarna: microfoon aan/uit, camera aan/uit (klein beeld, 320×240), ophangen en een volumeschuif per speler. Wie praat, krijgt een groene ring bij zijn kleur; gedempte spelers hoor je niet. Het gesprek loopt door als het spel begint. In het spel staat dit blok in de zijbalk onder de chat, zodat de chat bij de spelers blijft staan. Werkt alleen via https (of localhost). Achter strenge netwerken is een TURN-server nodig (zie [deploy-railway.md](../../docs/deploy-railway.md#spraak-en-video-wanneer-heb-je-een-turn-server-nodig)).

## Op je gemak (offline spelen)

Voor spellen die over dagen lopen, zoals een potje met familie of vrienden die niet tegelijk online zijn.

- **Kiezen in de lobby** (`src/components/TurnTimePicker.tsx`): de host kiest de tijd per beurt met een schuif van 1 minuut tot 24 uur (in stappen: 1, 1½, 2, 3, 4, 5, 7, 10, 15, 20, 30 en 45 minuten, 1, 1½, 2, 3, 4, 6, 8, 12, 16, 20 en 24 uur), of vult de tijd precies in uren en minuten in. "Geen tijdslimiet" kan ook. De tijd geldt voor je hele beurt en staat stil zolang je op anderen wacht (afleggen bij een 7, antwoord op je ruilvoorstel); de klok zegt dan "⏸ Jouw beurtklok staat stil (nog 1:20) tot …". Is je tijd om, dan maakt een bot je beurt af (dobbelen, zo nodig de rover, beëindigen; bouwen niet); na twee gemiste beurten achter elkaar neemt de bot het over tot je terug bent. Een label laat zien wat het wordt: onder 10 minuten *Samen online*, vanaf 10 minuten *Op je gemak*. Bovenaan het spel staat dan bijvoorbeeld "op je gemak (24 uur per beurt)", en de klok toont de resterende tijd en tot wanneer ("23 u 59 m · tot do 23:16").
- **Wat er anders gaat**: het spel loopt door als niemand online is. Wie het venster sluit, krijgt géén bot als invaller. Pas wie twee beurten achter elkaar de tijd laat verlopen, wordt vervangen tot hij of zij zelf weer een zet doet. Er is geen bouwronde, want die zou na elke beurt op iedereen wachten.
- **Seintjes** (pushmeldingen, gratis): met "Seintjes aanzetten" (in de lobby en in de zijbalk) krijg je een melding op je telefoon of computer zodra jij iets moet doen. Dat geldt voor je beurt, de opbouw, afleggen bij een 7, een ruilvoorstel aan jou en de uitslag. Je krijgt hooguit één melding per beurt, alleen als je Eiland niet open hebt. Tik op de melding en je zit weer in de kamer.
  - **Android, Windows, Mac en Linux** (Chrome, Edge, Firefox, Safari): werkt direct in de browser.
  - **iPhone en iPad** (iOS 16.4 of nieuwer): eerst in Safari via Delen → **Zet op beginscherm**, dan Eiland vanaf het beginscherm openen en daar seintjes aanzetten.
  - In een privé- of incognitovenster kan het niet.
- **Seintje via WhatsApp**: wacht het spel op iemand die niet online is, dan staat er een knop "📲 Seintje aan {naam} via WhatsApp". Die opent WhatsApp met een kant-en-klaar bericht en de link naar de kamer; jij kiest zelf naar wie. In de lobby staat "📲 Uitnodigen via WhatsApp".
- **Meerdere spellen tegelijk**: de browser onthoudt per kamer je plek (de laatste 8). Op het startscherm staat dan "Je spellen:" met een knop per kamer.
- **Bewaard**: een kamer op je gemak blijft 21 dagen bewaard nadat de laatste speler wegging (met Postgres ook na een herstart van de server, inclusief de deadline van de lopende beurt).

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
| `src/components/SocialLayer.tsx` | Reacties, snelle zinnen, tekstballonnen en de banner voor grote momenten |
| `src/online/session.ts` | Naam, plekken per kamer (meerdere spellen) en voorkeuren in `localStorage` |
| `src/online/push.ts`, `usePush.ts` | Seintjes: service worker registreren, aan- en afmelden bij de pushdienst, status per browser |
| `src/components/InviteScreen.tsx` | Welkomstscherm voor wie een uitnodigingslink opent (haalt `/api/kamer/CODE` op) |
| `src/components/NotifyPanel.tsx` | Paneel "Seintje als je aan de beurt bent" en WhatsApp-links |
| `public/sw.js`, `public/manifest.webmanifest` | Service worker (toont seintjes, opent de kamer) en manifest voor "Zet op beginscherm" |
| `src/online/call.ts`, `useCall.ts`, `src/components/CallPanel.tsx` | Spraak en video (WebRTC): verbindingen, camera, praat-indicator en het paneel |
| `src/game/moments.ts`, `useMoments.ts`, `awards.ts` | Grote momenten en prijzen, afgeleid uit de events |
| `src/components/TableSeats.tsx` | De andere spelers rondom het bord (camera of avatar) |
| `src/game/recap.ts`, `src/components/TurnRecap.tsx` | Beurtoverzicht ("Sinds jouw vorige beurt") en de live-regel op het bord |
| `src/components/StatsPanel.tsx`, `InfoTabs.tsx` | Statistieken en tabbladen (logboek / statistieken / dobbelstenen) |
| `src/components/HouseRules.tsx`, `MobileBar.tsx`, `TurnClock.tsx` | Huisregels, mobiele actiebalk, aftelklok |
| `src/game/stats.ts`, `sound.ts`, `useGameFeedback.ts` | Statistieken uit events, Web Audio-geluiden en wanneer ze klinken |
| `src/components/DiceStats.tsx` | Staafdiagram van de worpen |
