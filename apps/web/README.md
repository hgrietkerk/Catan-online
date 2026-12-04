# @catan-online/web — "Eiland"

Browserversie met twee speelwijzen:

- **Online spelen** (fase 3): kamer maken, uitnodigingslink delen, lobby met chat, en spelen tegen elkaar via de [spelserver](../server). Na herladen of een weggevallen verbinding ga je automatisch verder. Het tabblad toont "● Jij bent aan zet" als je iets moet doen.
- **Uitnodigen** (online): de host kiest het aantal spelers en de andere instellingen en stuurt de link, bijvoorbeeld via "📲 Uitnodigen via WhatsApp". In WhatsApp verschijnt dan een kaart met een plaatje van het eiland, "Hans nodigt je uit voor een rondje Eiland" en de instellingen in één regel. Wie de link opent, krijgt een **welkomstscherm** met wie uitnodigt, hoe het spel is ingesteld (aantal spelers, tijd per beurt, chat, huisregels) en wie er al zijn, en meldt zich aan met zijn of haar naam. Heeft de host een aantal spelers gekozen, dan **begint het spel vanzelf** zodra dat aantal er is (bots tellen mee); de host kan ook eerder starten. Is het spel al begonnen, dan kun je meekijken.
- **Verder op je telefoon** (online, in de wachtkamer en in het spel): je plek hoort bij de browser waarmee je meedeed. Met "Verder op je telefoon" (bij Menu → "Verlaten", onder de wachtkamer en in de zijlade bij *Spelers*) krijg je een QR-code en een persoonlijke link (`?kamer=CODE#plek=…`; `src/components/OtherDevice.tsx`). Scan je die met je telefoon, dan speel je daar verder op dezelfde plek; op het andere scherm staat dan "Je speelt nu verder op een ander apparaat" met **Hier verder spelen** om je plek terug te nemen. De sleutel staat achter `#`, gaat dus niet mee naar de server of in linkvoorbeelden, en wordt na het openen meteen uit de adresbalk gehaald. Wie de link heeft, speelt op jouw plek: niet delen met anderen.
- **Verlaten of stoppen** (online): "Verlaten" (onderaan het Menu) tijdens het spel opent een keuze. *Even weg* bewaart je plek: bij samen online speelt na 30 seconden een bot voor je (is niemand meer online, dan pauzeert het spel), op je gemak loopt het spel gewoon door. Je komt terug via dezelfde link of "Verder spelen" op het beginscherm. Kamers zonder spelers worden na 3 dagen (samen online) of 21 dagen (op je gemak) opgeruimd. De host kan het spel ook **voor iedereen stoppen** (met een tweede bevestiging): de kamer verdwijnt, de anderen zien "Hans heeft het spel gestopt" en wie niet online is krijgt dat als seintje.
- **Op je gemak** (offline spelen): de host kiest de tijd per beurt zelf, van 1 minuut tot 24 uur. Vanaf 10 minuten kun je Eiland gewoon sluiten en krijgt wie aan de beurt is een seintje (zie [hieronder](#op-je-gemak-offline-spelen)).
- **Uitleg** (`src/components/Guide.tsx`): "Zo werkt Eiland" op het beginscherm, "Uitleg" onder de wachtkamer, de knop **?** in de kopbalk van het spel (ook aan één scherm) en "Nog nooit gespeeld? Zo werkt Eiland" op het welkomstscherm openen een venster met vier tabbladen: *Spelregels* (punten, opbouw, je beurt, bouwkosten uit de engine, ruilen, de 7 en de rover, ontwikkelingskaarten, 5–6 spelers, *Bij de spelers* (wat de icoontjes bij de spelers betekenen: kleur, ★ punten, 🂠 grondstofkaarten, 🃏 ontwikkelingskaarten, ⚔️ ridders, 🛤️ langste route, en online aan zet, offline, bot speelt, 🎙️, 👉 Por en 🔈 dempen) en de tijd per beurt; met de huisregels en de beurttijd van het spel), *Online spelen* (uitnodigen, tijd per beurt, samen online), *Op je gemak* (wat er anders is en waar je op let) en *Weg of stoppen* (even weg, het spel stoppen, hoe lang een kamer blijft). In een spel op je gemak opent de uitleg op dat tabblad en staat erbij wat voor spel het is ("Dit spel: 24 uur per beurt, dus je speelt op je gemak."). Sluiten met ×, Escape of een tik ernaast; tabbladen wisselen kan ook met de pijltjestoetsen.
- **Aan één scherm** (hot seat, fase 2): 3 tot 6 spelers om de beurt op hetzelfde apparaat.
- **5–6 spelers** (online en hot seat): groter eiland (30 tegels), zes spelerskleuren, en na elke beurt een **bouwronde**: wie iets kan bouwen, krijgt de bouwknoppen en "Klaar met bouwen". Rond het bord zitten de anderen links, tegenover (meerdere) en rechts; op mobiel als strook over twee rijen.

Alle spelregels komen uit [`@catan-online/engine`](../../packages/engine); de app voegt geen eigen regels toe. Beide speelwijzen gebruiken dezelfde schermen (`GameTable`), die werken op de gefilterde `PlayerView` plus de legale acties van de speler achter het scherm.

> Werktitel en vormgeving zijn eigen werk (eigen naam, kleuren en tekeningen), zodat het project later zonder merk- of auteursrechtproblemen openbaar kan.

### Vormgeving

Eén stijl voor alle schermen: een **houten tafel** (donkerbruin met nerf) met daarop **crèmekleurige panelen** en het eiland. Titels in *Young Serif*, tekst in *Outfit* (beide als eigen bestand meegeleverd via `@fontsource`, dus zonder Google Fonts). De hoofdknop is geel met een "dikke" onderrand; keuzes zijn segmentknoppen in een beige bakje. Kleuren, schaduwen en hoeken staan als variabelen bovenaan `src/styles.css`. Animaties (kaarten die binnenschuiven, de beurtbanner, gloed bij wie aan zet is, rollende dobbelstenen) staan uit bij *verminderde beweging*.

## Starten

```bash
npm install          # in de root van de repository
npm run dev          # spelserver + Vite op http://localhost:5173 (/ws gaat via een proxy naar poort 8080)
```

`npm run build` (typecheck + productiebuild naar `dist/`) en `npm test` werken vanuit de root of deze map.

## Wat er in zit

- **Beginscherm**: links het stempel "Voor supermannen", de titel *Eiland* en één paneel (je naam, "Nieuwe kamer maken" of meedoen met een code); rechts ligt het eiland schuin en half buiten beeld op tafel (het echte bord met een paar dorpen, steden en wegen; `src/components/StartBackdrop.tsx`). Daaronder "Aan één scherm spelen" en "Zo werkt Eiland". Zit je al in een spel, dan staat er eerst "Verder spelen".
- **Welkomstscherm** (uitnodigingslink): "**Hans** nodigt je uit voor een rondje Eiland.", de instellingen als pillen ("4 spelers", "2 minuten per beurt", "Tot 10 punten", "Nette chat"; `src/game/settings.ts`), wie er al zijn en meedoen met je naam.
- **Wachtkamer**: de kamercode groot, "Kopieer link" en "Uitnodigen via WhatsApp"; links **Aan tafel** met een kaartje per speler (avatar, "jij · host", × om te verwijderen) en een gestippelde "Vrije plek" met "+ Bot"; rechts de instellingen als segmentknoppen (spelers, tijd per beurt met het label *Samen online* / *Op je gemak* / *Zonder klok*, punten om te winnen). Onder "Meer instellingen" staan de precieze beurttijd, chat, afleggen, vriendelijke rover en de bots. Onderaan wat er nog nodig is en "Start het spel"; chat en spraak staan onder het paneel.

- **SVG-bord** dat als eiland op de zee-achtergrond van de app ligt: losse, afgeschuinde tegels met eigen getekende terreinpatronen en vector-iconen (boom, schaap, aar, bakstenen, rotsen, cactus), zandstrand met branding, havens als badges, nummerfiches met kansstipjes (6 en 8 in rood), havens, rover, wegen, dorpen en steden. Legale plekken lichten op en zijn klikbaar (berekend met `legalActions`).
- **Speltafel** (`src/components/GameTable.tsx`): een smalle **kopbalk** (titel, kamer, één wisselknop die toont waar je heen gaat — "Groot bord" of "Rond het bord" —, vanaf 681 px nog zo'n knop voor het bord — "Plat bord" of "3D-bord" (smaller: in het menu) —, **?**, geluid en **Menu**; op de telefoon passen de knoppen op één regel), daaronder de **beurtbalk**: een pil in de kleur van wie aan zet is, met wat er nu moet gebeuren ("Jij bent aan zet · Gooi de dobbelstenen") en de klok met een balkje dat leegloopt. Bij een nieuwe beurt schuift er even een grote banner over het bord ("Jij bent aan zet"). Tekst en hoofdknop komen uit één plek (`src/game/turnStatus.ts`).
- **Dock onderaan** (`src/components/PlayerDock.tsx`): je avatar met punten ("2 van 10 punten"), microfoon en camera, je kaarten als speelkaarten met aantal (net gekregen kaarten lichten op, een speelbare ontwikkelingskaart is een knop), de bouwknoppen (weg, dorp, stad, kaart) met kosten en hoeveel stukken je nog hebt, **Ruilen** en de grote gele hoofdknop ("Gooi de dobbelstenen", "Beurt beëindigen", "Klaar met bouwen"). Is het niet jouw beurt, dan staat daar op wie je wacht. Escape of "Annuleren" zet de bouwmodus uit.
- **Grote dobbelstenen** rechtsonder op het bord: ze rollen even met wisselende vlakken; als jij moet gooien staat er "Gooi!" bij en kun je erop klikken. Bij een worp lichten de tegels met dat getal op en vliegen je nieuwe kaarten naar het dock.
- **Keuzes** (`ActionSheet` in `src/components/ActionPanel.tsx`): afleggen bij een 7, van wie je steelt, monopolie en uitvinding afmaken en ruilaanbiedingen die jou aangaan (accepteren, weigeren of **tegenbod**). Op een groot scherm (vanaf 1024 px) is dat een smal paneel dat rechts naast het bord zweeft, zodat het bord groot blijft; bij *Rond het bord* schuift de plek rechts dan naar boven en staat het paneel eronder. Net als de chat te verslepen aan de greep bovenaan en breder of smaller te maken aan het hoekje rechtsonder (muis, vinger of pijltjestoetsen); plek en breedte worden per apparaat onthouden (`eiland.sheetLayout`), ↺ zet het terug. Inklappen kan niet: afleggen moet. Op tablet en telefoon staat het als strook onder het bord. Waar je moet klikken op het bord (dorp, weg, rover) zegt een gele hint onder het bord.
- **Ruilvenster** (`src/components/TradeDialog.tsx`): "Met spelers" of "Met de bank (4:1, of 3:1 / 2:1 met een haven)". Tik op kaarten bij *Jij geeft* en *Jij vraagt*, kies eventueel aan wie, en de zin eronder zegt wat er gebeurt ("Jij geeft 2 hout en 1 erts en vraagt 1 graan."). Daarna zie je in hetzelfde venster wie er antwoordt. Een tegenbod begint met het omgekeerde van het aanbod, zodat je alleen hoeft bij te stellen.
- **Uitslag** (`src/components/WinnerDialog.tsx`): stempel "Spel voorbij", wie er won, de eindstand als balkjes in de spelerskleuren, de prijzen en "Nog een potje". Met "Eerst het bord bekijken" sluit je het venster; "Uitslag" bij de beurtbalk opent het weer.
- **Chat aan tafel** (online, `src/components/TableChat.tsx`): de chat staat tijdens het spel altijd in beeld. Op een groot scherm zweeft hij boven de tafel, eerst linksboven: versleep hem aan de kopregel (de greep ⠿) en maak hem groter of kleiner aan het hoekje rechtsonder, met muis, vinger of de pijltjestoetsen (Shift voor grotere stappen). Plek en maat worden per apparaat onthouden; ↺ zet hem terug. De plek wordt bewaard als deel van de vrije ruimte (`src/game/floatLayout.ts`), dus een chat rechtsonder blijft rechtsonder als het venster kleiner wordt en raakt nooit buiten beeld. Op tablet en telefoon staat hij vast onder het bord (boven je kaarten). Met **–** klap je hem in tot een knopje "💬 Chat" (op dezelfde plek) met het aantal nieuwe berichten (wordt onthouden). Zolang de chat in beeld is, verschijnen chatberichten niet ook nog als ballon op het bord; porren komen aan de andere kant dan de chat.
- **Menu** (`src/components/GameMenu.tsx`): klapt uit onder de knop, met *Spelers*, *Gesprek* (online) en *Logboek* (openen de zijlade op dat tabblad; nog een keer kiezen klapt hem dicht), aan één scherm "Handen afschermen", en onderaan duidelijk "Verlaten" (aan één scherm: "Nieuw spel"). Sluit met Escape, een tik ernaast of na een keuze.
- **Gekanteld bord** (op elk scherm, `src/game/boardTilt.ts`, `src/components/TiltPieces.tsx`): het bord ligt schuin (40°) als een voorwerp op tafel. Kopbalk → **Plat bord** / **3D-bord** wisselt (met een kanteling van 0,6 s); tot 680 px breed past die knop niet meer op één regel in de kopbalk en staat de keuze in **Menu → Bord** (3D / Plat). Standaard gekanteld, per apparaat onthouden (`eiland.boardTilt`); in browsers zonder container-eenheden of 3D altijd plat. Op de telefoon is het bordgebied bij een gekanteld bord minder hoog (het bord zelf ook). Opbouw: het bordgebied is een container (`container-type: size`), daarin een podium (breedte en perspectief, berekend uit de kantelhoek en de maat van het bord, dus ook voor het grote bord) met een vlak dat kantelt (`preserve-3d`). Op dat vlak de SVG met alles wat plat ligt, plus de **staande stukken** (dorp, stad, rover) als HTML, terug omhoog gedraaid naar de kijker; ze laten klikken door naar de klikdoelen in de SVG. Eén lichtbron linksboven: schaduw van het bord op tafel, van elk stuk plat op het bord naar rechtsvoor (het silhouet van het stuk), van wegen; een verloop over het bord (achterin donkerder). **Dikte**: zijkant van het zeeframe, de kust, elke tegel (in de randkleur van het terrein) en elke weg (plus een lichte bovenrand). Stukken rechts van het midden zijn gespiegeld, zodat je steeds tegen de binnenkant kijkt en het licht klopt. **Kleine slordigheid**, vast per stuk (afgeleid van het nummer): huizen ±2, wegen ±2,5°, getalfiches ±4,5°. Nieuw gebouwd: het stuk valt, zijn schaduw schuift van ver naar het stuk toe, er gaat een ring over het bord (uit bij *verminderde beweging*). De kantelhoek is één constante (`TILT_DEG`); niet verder dan 50°, anders lezen de cijfers slecht.
- **Stukken die opvallen** (plat bord, uit de proef met drie weergaven gekozen): grotere huizen en dikkere wegen, met een lichte rand eromheen, zodat de spelerskleuren loskomen van de tegels. De rand is getekend (geen CSS-filter), zodat het ook in Safari werkt. Op het gekantelde bord staan de stukken rechtop met hun eigen schaduw.
- **Zijlade** (via het Menu): schuift rechts in, met de tabbladen *Spelers* (spelersoverzicht, puntendoel en huisregels, bank), *Gesprek* (online: spraak en video, en bij op je gemak de seintjes) en *Logboek* (beurtoverzicht, logboek, statistieken en dobbelstenen). Open/dicht en het tabblad worden onthouden.
- **Handen afschermen** (in het Menu): na de opbouw wordt het dock afgedekt tot de volgende speler bevestigt dat hij/zij het apparaat heeft.
- Spelersoverzicht (zichtbare punten, kaarten, ridders, langste route/riddermacht), bankvoorraad, **dobbelstatistiek** (gegooid vs. verwacht) en een Nederlandstalig **logboek**.
- **Automatisch opslaan** in de browser (`localStorage`); bij herladen kun je doorgaan.
- Responsive: op een telefoon blijft de beurtbalk bovenaan staan (met een korte hoofdknop, bijv. "Gooi"), staan de anderen als pillen boven het bord, het dock eronder en de zijlade over het hele scherm.
- Optionele **seed** (onder "Geavanceerd") om een bord en worpen te herhalen.

## Fase 5: speelplezier

- **Botniveau** in de lobby: makkelijk, normaal, moeilijk of ultra (moeilijke bots doen je ook ruilvoorstellen; ultra speelt om te winnen, zie de [engine](../../packages/engine/README.md#ultra-bot)).
- **Huisregels**: puntendoel (8/10/12/15), kaartlimiet bij een 7 (7 of 9) en de *vriendelijke rover* (niet naast spelers met minder dan 3 punten). In de wachtkamer (host, onder "Meer instellingen") en bij hot seat onder "Huisregels"; in het spel staan ze in de zijlade bij *Spelers*.
- **Statistieken** per speler: opbrengst per grondstof, gestolen/beroofd, afgelegd, ruilen en 7'en — berekend uit de events (`src/game/stats.ts`), dus hetzelfde voor alle kijkers. De uitslag toont een samenvatting.
- **Animaties**: rollende dobbelstenen, stukken die op het bord "ploffen", een rover die naar zijn nieuwe tegel schuift en zwevende "+🌾" bij tegels die opbrengen. Uit bij *verminderde beweging* in het besturingssysteem.
- **Geluid** via de Web Audio API (geen bestanden): dobbelen, bouwen, kaarten, ruilen, stelen, winnen en een signaal als jij aan zet bent. Aan/uit met de luidsprekerknop (wordt onthouden).

## Samen spelen (sociaal)

- **Wat deden de anderen?** Tijdens de beurt van een bot of andere speler staat bovenaan het bord steeds wat die net deed ("Bot Ada 🔨 bouwde een weg"). In de zijlade onder *Logboek* staat "Sinds jouw vorige beurt": per speler een korte samenvatting (gooide, kreeg, bouwde, ruilde, rover, stelen, kaarten, langste route…), met "jij"/"jou" waar het jou betreft. Wat zij sinds jouw vorige beurt bouwden, licht even op het bord op. Ook bij hot seat (`src/game/recap.ts`).
- **Tempo van de bots** (lobby): snel, normaal of rustig. Bots wachten langer na het gooien en aan het begin van hun beurt, zodat je de dobbelstenen en de opbrengst kunt volgen.

- **Reacties** (online): de 😊-knop linksonder op het bord opent emoji (👍 😂 😮 😡 😭 👏 🤝 🙏) die bij iedereen even omhoog zweven, met de naam van de afzender.
- **Snelle zinnen**: "Iemand hout?" (per grondstof), "Goed gespeeld!", "Sorry!", "Pech!" en meer, met één tik — handig op mobiel.
- **Tekstballonnen**: op tablet en telefoon (of met de chat ingeklapt) verschijnen chatberichten van anderen een paar seconden linksboven op het bord, zodat je ze ook ziet als de chat buiten beeld is.
- **Grote momenten** (ook bij hot seat): langste handelsroute, grootste riddermacht, een flinke monopolie en "nog maar 1 punt nodig!" verschijnen groot midden op het bord, met een fanfare.
- **Prijzen na afloop**: Rijkste oogst, Pechvogel, Rovermagneet, Zakkenroller, Handelaar van de avond en Zevenkoning (`src/game/awards.ts`).
- **Nog een potje** (online): iedereen klikt "Nog een potje!"; doen alle verbonden spelers mee, dan ga je samen terug naar de lobby met dezelfde spelers en instellingen.
- **Porren**: denkt iemand al 15 seconden na, dan kun je hem/haar met "👉 Por" (bij de spelers) een seintje geven — met geluid en een opvallende ballon. Maximaal één keer per 30 seconden per speler.
- **Dempen**: 🔈 bij een speler verbergt diens chat, reacties en ballonnen (alleen voor jou; blijft bewaard zolang het tabblad open is).
- **Chat: netjes of volwassen**: in de lobby kiest de host "Netjes" (standaard: grove woorden worden sterretjes) of "Volwassenenversie (18+)" (niets wordt weggesterd); in het spel staat dan "18+" bij de chat. De host kan in de lobby ook spelers verwijderen.
- **Rondom het bord** (online): de andere spelers zitten aan de kanten van het bord, in beurtvolgorde vanaf jouw plek onderaan (de volgende links van je, dan tegenover, dan rechts; met drie spelers schuin tegenover). Elke plek toont het camerabeeld (of een avatar, 🤖 voor bots), naam, punten, kaarten, of iemand meepraat, een groene ring als iemand praat en "aan zet" bij wie aan de beurt is. Wie aan zet is, krijgt een gloed in zijn kleur. Je eigen camerabeeld staat in het dock. Op mobiel staan de anderen als pillen boven het bord. Met de wisselknop **Groot bord** in de kopbalk (daarna heet hij **Rond het bord**) staan de anderen als pillen naast de beurtbalk en krijgt het bord alle ruimte (de keuze wordt per browser onthouden).
- **Alles in één scherm** (groot scherm): het spel is precies één scherm hoog; het bord vult de vrije ruimte, het dock staat onderaan en alleen de zijlade scrolt. Bij een heel laag scherm scrolt de pagina.
- **Spraak en video** (online, in lobby én spel): "Start spraakgesprek" vraagt pas dan om je microfoon. Daarna: microfoon aan/uit, camera aan/uit (klein beeld, 320×240), ophangen en een volumeschuif per speler. Wie praat, krijgt een groene ring bij zijn kleur; gedempte spelers hoor je niet. Het gesprek loopt door als het spel begint. In het spel staat dit blok in de zijlade onder *Gesprek*; microfoon en camera zet je ook aan en uit in het dock. Werkt alleen via https (of localhost). Achter strenge netwerken is een TURN-server nodig (zie [deploy-railway.md](../../docs/deploy-railway.md#spraak-en-video-wanneer-heb-je-een-turn-server-nodig)).

## Op je gemak (offline spelen)

Voor spellen die over dagen lopen, zoals een potje met familie of vrienden die niet tegelijk online zijn.

- **Kiezen in de lobby** (`src/components/TurnTimePicker.tsx`): de host kiest de tijd per beurt met een schuif van 1 minuut tot 24 uur (in stappen: 1, 1½, 2, 3, 4, 5, 7, 10, 15, 20, 30 en 45 minuten, 1, 1½, 2, 3, 4, 6, 8, 12, 16, 20 en 24 uur), of vult de tijd precies in uren en minuten in. "Geen tijdslimiet" kan ook. De tijd geldt voor je hele beurt en staat stil zolang je op anderen wacht (afleggen bij een 7, antwoord op je ruilvoorstel); de klok zegt dan "⏸ Jouw beurtklok staat stil (nog 1:20) tot …". Is je tijd om, dan maakt een bot je beurt af (dobbelen, zo nodig de rover, beëindigen; bouwen niet); na twee gemiste beurten achter elkaar neemt de bot het over tot je terug bent. Een label laat zien wat het wordt: onder 10 minuten *Samen online*, vanaf 10 minuten *Op je gemak*. Bovenaan het spel staat dan bijvoorbeeld "op je gemak (24 uur per beurt)", en de klok toont de resterende tijd en tot wanneer ("23 u 59 m · tot do 23:16").
- **Wat er anders gaat**: het spel loopt door als niemand online is. Wie het venster sluit, krijgt géén bot als invaller. Pas wie twee beurten achter elkaar de tijd laat verlopen, wordt vervangen tot hij of zij zelf weer een zet doet. Er is geen bouwronde, want die zou na elke beurt op iedereen wachten.
- **Seintjes** (pushmeldingen, gratis): met "Seintjes aanzetten" (in de wachtkamer en in de zijlade onder *Gesprek*) krijg je een melding op je telefoon of computer zodra jij iets moet doen. Dat geldt voor je beurt, de opbouw, afleggen bij een 7, een ruilvoorstel aan jou en de uitslag. Je krijgt hooguit één melding per beurt, alleen als je Eiland niet open hebt. Tik op de melding en je zit weer in de kamer.
  - **Android, Windows, Mac en Linux** (Chrome, Edge, Firefox, Safari): werkt direct in de browser.
  - **iPhone en iPad** (iOS 16.4 of nieuwer): eerst in Safari via Delen → **Zet op beginscherm**, dan Eiland vanaf het beginscherm openen en daar seintjes aanzetten.
  - In een privé- of incognitovenster kan het niet.
- **Seintje via WhatsApp**: wacht het spel op iemand die niet online is, dan staat er een knop "📲 Seintje aan {naam} via WhatsApp". Die opent WhatsApp met een kant-en-klaar bericht en de link naar de kamer; jij kiest zelf naar wie. De link krijgt `&beurt=<plek>` (`turnLink` in `src/online/session.ts`), zodat WhatsApp er "Hermen, je bent aan zet in Eiland" bij zet in plaats van de uitnodiging. Na het openen werkt hij als de gewone kamerlink en verdwijnt `&beurt` uit de adresbalk. In de lobby staat "📲 Uitnodigen via WhatsApp".
- **Meerdere spellen tegelijk**: de browser onthoudt per kamer je plek (de laatste 8). Op het beginscherm staat dan "Verder spelen" met een knop per kamer.
- **Bewaard**: een kamer op je gemak blijft 21 dagen bewaard nadat de laatste speler wegging (met Postgres ook na een herstart van de server, inclusief de deadline van de lopende beurt).

## Structuur

| Bestand | Inhoud |
|---|---|
| `src/online/client.ts` | WebSocket-client met automatisch opnieuw verbinden en hervatten |
| `src/components/OtherDevice.tsx` | "Verder op je telefoon": QR-code (via `uqr`) en persoonlijke link naar je plek |
| `src/components/StartScreen.tsx` | Beginscherm en `Pregame` (tafel, eiland en titel voor begin-, welkomst- en wachtkamerscherm) |
| `src/components/OnlineScreen.tsx` | Wachtkamer (code, link, plekken aan tafel, instellingen, chat) en online spel |
| `src/components/HotseatScreen.tsx` | Hot seat met afgeschermde handen |
| `src/components/GameTable.tsx` | Gedeelde speltafel: kopbalk, beurtbalk, bord, plekken, dock, zijlade |
| `src/components/GameMenu.tsx` | Menu in de kopbalk: zijlade-tabbladen en Verlaten / Nieuw spel |
| `src/components/PlayerDock.tsx` | Dock: punten, kaarten, bouwknoppen met voorraad, ruilen en de hoofdknop |
| `src/game/turnStatus.ts` | Tekst van de beurtbalk en de hoofdknop, per fase |
| `src/components/TradeDialog.tsx`, `WinnerDialog.tsx` | Ruilvenster (spelers of bank) en de uitslag |
| `src/components/Avatar.tsx`, `src/game/settings.ts` | Ronde avatar in de spelerskleur; instellingen als pillen en het label bij de beurttijd |
| `src/components/DiceTray.tsx` | Grote dobbelstenen met rol-animatie |
| `src/game/useHotseatGame.ts` | Hot seat: spelstatus, `dispatch` via `applyAction`, logboek, opslaan |
| `src/game/labels.ts` | Nederlandse namen en logboekteksten |
| `src/components/Board.tsx` | SVG-bord |
| `src/components/BoardIcons.tsx`, `TerrainPatterns.tsx` | Eigen vector-iconen (terreinen, grondstoffen, speelstukken, ontwikkelingskaarten, dobbelsteenvlakken) en terreinpatronen |
| `src/game/boardTilt.ts`, `src/components/TiltPieces.tsx` | Gekanteld bord: maten van podium en perspectief uit één kantelhoek, vaste slordigheid per stuk, voorkeur; staande dorpen, steden en rover met hun schaduw |
| `src/components/ActionPanel.tsx` | Keuzes: afleggen, stelen, ontwikkelingskaarten, ruilaanbiedingen; op een groot scherm zwevend en verplaatsbaar naast het bord |
| `src/components/Panels.tsx` | Spelers, bank, logboek |
| `src/components/Chat.tsx`, `TableChat.tsx` | Chat in lobby en spel; in het spel altijd in beeld, in te klappen, en op een groot scherm te verslepen en te schalen |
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
| `src/components/HouseRules.tsx`, `TurnClock.tsx` | Huisregels, klok in de beurtbalk |
| `src/game/stats.ts`, `sound.ts`, `useGameFeedback.ts` | Statistieken uit events, Web Audio-geluiden en wanneer ze klinken |
| `src/components/DiceStats.tsx` | Staafdiagram van de worpen |
