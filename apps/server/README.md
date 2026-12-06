# @catan-online/server

Autoritatieve spelserver (fase 3 uit de [studie](../../docs/studie-catan-online.md#18-stappenplan)). Eén Node-proces dat:

1. de gebouwde web-app serveert (`apps/web/dist`), met beveiligingsheaders en lange caching voor `/assets/*`;
2. spelkamers afhandelt via WebSockets op `/ws` (protocol: [`@catan-online/protocol`](../../packages/protocol));
3. `/health` aanbiedt voor de healthcheck van Railway.

Uitrollen: zie [docs/deploy-railway.md](../../docs/deploy-railway.md).

## Hoe het werkt

- **Kamers** hebben een code van 5 tekens zonder verwarrende letters (`K7M2P`). De maker is host; 2–6 spelers (vanaf 5 een groter bord met bouwronde); de host start. Bij de start worden de beurtvolgorde en een geheime seed willekeurig gekozen (`node:crypto`).
- **Aantal spelers en vanzelf starten**: de host kan een aantal spelers kiezen (`playerCount`, 2–6; standaard "ik start zelf"). Dan passen er niet meer spelers in de kamer, en zodra een nieuwe speler of bot het aantal volmaakt, start het spel vanzelf. Na "nog een potje" of het wijzigen van de instellingen gebeurt dat niet; dan start de host zelf.
- **Uitnodiging**: `GET /api/kamer/CODE` geeft een openbare samenvatting (host, spelers, instellingen, status) voor het welkomstscherm. Bij `/?kamer=CODE` vult de server het linkvoorbeeld in `index.html` in (`og:title` "Hans nodigt je uit voor een rondje Eiland", `og:description` met de instellingen, `og:image` en `og:url` als volledige URL), zodat WhatsApp, Signal, iMessage en Telegram een kaart met die tekst tonen. Een seintje aan wie aan zet is gebruikt `/?kamer=CODE&beurt=PLEK`: in een lopend spel wordt de titel dan "Hermen, je bent aan zet in Eiland" en de beschrijving "Kamer CODE: het spel wacht op jou." (de naam komt uit de kamer, niet uit de link; bij een bot, onbekende plek of een kamer in de wachtkamer blijft het de uitnodiging). Beide zijn beperkt tot 30 opvragingen achter elkaar per IP-adres (daarna één per 2 seconden), zodat niemand alle kamercodes kan aflopen.
- **Elke actie** gaat door `applyAction` van de engine. De server stuurt daarna iedere ontvanger zijn eigen `viewFor`-weergave, zijn eigen `legalActions` en de gefilterde events (`eventsFor`). Handen, ontwikkelingskaarten, de kaartenstapel en de RNG verlaten de server nooit.
- **Sessies**: bij binnenkomst krijg je een willekeurig token (192 bits). Na herladen of een weggevallen verbinding hervat de browser automatisch met `resume`. Opent iemand dezelfde plek in een tweede venster, dan wordt het eerste gesloten.
- **Pincode** (`src/pin.ts`): bij het aanmelden kies je 4 cijfers; de server bewaart alleen een scrypt-hash met eigen zout. `POST /api/kamer/CODE/plek` met `{ name, pin }` geeft het token van die plek terug (andere browser of ander apparaat). `POST /api/mijn-spellen` met `{ name, pin }` geeft al je lopende spellen (wachtkamer of bezig) met token, wie er meedoen, of jij aan zet bent en het beurtnummer; dat is voor een nieuw apparaat of Eiland als icoon op het beginscherm (dat heeft eigen opslag). Met `{ seats: [{ code, token }] }` (hooguit 12) geeft hetzelfde pad zonder pincode hoe het ervoor staat in de kamers die een browser al kent, voor de kamerknoppen in de kopbalk; het token is de sleutel, onbekende plekken en afgelopen spellen vallen weg. Beide delen één teller per plek: 10 foute pogingen mogen, daarna één per 5 minuten tot het lukt. Bij het ophalen telt een poging zonder één treffer als fout voor elke plek met die naam; een plek die op slot zit wordt niet geprobeerd, en het antwoord zegt niet of de naam bestaat. Beide gaan ook door de limiet per IP-adres.
- **Toeschouwers**: wie met de link binnenkomt nadat het spel begonnen is, kijkt mee zonder handen te zien.
- **Chat** per kamer (laatste 100 berichten worden bewaard voor wie later binnenkomt), met een scheldwoordfilter (`filterProfanity` uit het protocol) dat de host kan uitzetten.
- **Spraak en video** (WebRTC): spelers die meedoen, verbinden rechtstreeks met elkaar (ieder met ieder; tot 6 spelers prima). De server geeft alleen de signalering door (`signal`, alleen tussen deelnemers in dezelfde kamer, met een eigen, ruimere rate limit) en houdt bij wie meedoet en of microfoon en camera aan staan. Elke speler heeft een vaste `key` die niet verandert als de volgorde wordt geloot, zodat een gesprek uit de lobby gewoon doorloopt in het spel. STUN/TURN-servers gaan mee in `welcome` (zie [deploy-railway.md](../../docs/deploy-railway.md#spraak-en-video-wanneer-heb-je-een-turn-server-nodig)).
- **Sociaal**: emoji-reacties (vaste lijst, hooguit één per 0,8 s per speler) en porren (alleen wie aan zet is, pas na 15 s zonder zet, hooguit één keer per 30 s per speler) gaan naar de hele kamer. Na afloop stemmen spelers voor "nog een potje"; als alle verbonden spelers meedoen, gaat de kamer terug naar de lobby en begint het volgende spel met een lege geschiedenis.
- **Opslag** (fase 4): met `DATABASE_URL` slaat de server na elke wijziging de kamer op in Postgres: actuele spelstatus, events en een actielog (beginstatus + acties = exact opnieuw af te spelen). Bij het opstarten worden kamers hersteld en spelers hervatten met hun token. Zonder database: `MemoryStore`.
- **Beurtklok** (`src/clock.ts`): de host kiest geen limiet of een tijd per beurt van 1 minuut tot 24 uur, in hele halve minuten (`isValidTurnSeconds`; de schuif in de lobby gebruikt `TURN_SECONDS_STEPS`). De tijd geldt voor de **hele beurt** (in de opbouwronde: dorp en weg samen) en werkt als een schaakklok: wacht het spel op anderen, dan staat de klok van de speler aan de beurt stil en krijgen zij een eigen termijn:
  - *afleggen* bij een 7: dezelfde tijd als een beurt; daarna legt een bot af voor wie nog moest (strafpunt);
  - *antwoorden op een ruilvoorstel*: zolang niemand ja of een tegenbod heeft gegeven. Wie niet op tijd antwoordt, zegt nee (geen strafpunt). Per beurt telt dit wachten hooguit één beurttijd niet mee (`tradeLeft`), zodat niemand het spel kan ophouden met steeds nieuwe voorstellen;
  - *bouwronde* (5–6 spelers): hooguit 30 seconden per bouwer, daarna "klaar".

  Is de beurttijd om, dan maakt de server de beurt af (`finishTurn`): dobbelen als dat nog moest, zo nodig rover en stelen, een open aanbod intrekken en beëindigen; bouwen doet hij niet. De client krijgt in `timer` wat er loopt (`kind`), de lengte van de termijn (`span`) en, tijdens afleggen of ruilen, hoeveel beurttijd de speler aan de beurt nog heeft (`paused`).
- **Automatische piloot** (fase 4): wie 30 seconden weg is of twee beurten achter elkaar de tijd laat verlopen (één strafpunt per beurt), wordt tijdelijk door de bot vervangen ("Zelf verder spelen" of opnieuw verbinden geeft de controle terug). Is er geen enkele mens verbonden, dan pauzeert het spel (behalve bij *op je gemak*); daarna loopt de klok verder waar hij was.
- **Bots** (fase 4): de host kan in de lobby bots toevoegen en hun niveau (makkelijk / normaal / moeilijk / ultra) en tempo (snel / normaal / rustig) kiezen. Ze gebruiken `chooseBotAction` uit de engine en wachten tussen hun zetten, zodat je kunt volgen wat er gebeurt: bij "normaal" ±1,2 s per zet, 1,8 s na het gooien en 1,3 s aan het begin van hun beurt (`botDelay`). Moeilijke bots doen ook ruilvoorstellen; reageert een mens niet binnen 15 seconden, dan trekt de bot het voorstel in. De invaller voor een afwezige mens speelt altijd op "normaal".
- **Pratende bots** (`src/botchat.ts`, met `ANTHROPIC_API_KEY`): na een chatbericht kiest `pickResponder` of er een bot antwoordt: de bot die bij naam genoemd wordt, anders de bot die net iets zei (binnen 3 minuten), en als je de enige mens aan tafel bent altijd een. Na 1,5 seconde bedenktijd (een nieuw bericht schuift dat op, zodat snel achter elkaar typen één antwoord geeft) vraagt `tick()` Claude om een kort berichtje. `botChatRequest` geeft de bot vaste instructies (karakter per naam, niveau, netjes of 18+, niets beloven, eigen kaarten niet verklappen) en de situatie zoals hij die mag zien: de stand, zijn eigen kaarten, de laatste 15 gebeurtenissen via `eventsFor` en de laatste 20 chatberichten. Hooguit één antwoord tegelijk per kamer, 30 per kamer per uur en 300 per dag voor alle kamers (`BOT_CHAT_PER_HOUR`, `BOT_CHAT_PER_DAY`). Een weigering of fout levert geen bericht op (wel een regel in de log). `welcome` meldt met `botChat` of de bots meepraten. Zie [deploy-railway.md](../../docs/deploy-railway.md#pratende-bots-claude).
- **Op je gemak** (beurttijd van 10 minuten of meer, `ASYNC_TURN_SECONDS` en `isAsyncGame` uit het protocol): het spel pauzeert niet als niemand verbonden is, wie de verbinding verbreekt krijgt géén automatische piloot (alleen na twee gemiste beurten achter elkaar), en er is geen bouwronde (ook niet met 5–6 spelers). De beurtklok wordt opgeslagen en loopt na een herstart gewoon door (geen extra tijd). Spellen die nog met de oude klok per stap zijn opgeslagen, houden hun bewaarde deadline.
- **Seintjes** (`src/push.ts`, Web Push): spelers sturen met `push` het abonnement van hun browser; de server bewaart het per speler (ook in Postgres). Na elke wijziging in een spel op je gemak kijkt `notifyWaiting` wie iets moet doen (opbouw, beurt, afleggen, ruilvoorstel aan jou, of de uitslag) en stuurt die speler één melding per situatie, alleen als hij of zij niet verbonden is. Wie een ruilvoorstel deed, krijgt bij elke reactie een melding met de stand tot nu toe (`tradeReplies`: wie ja of nee zei of een tegenbod deed, en wat je nu kunt; met de resterende tijd zodra de beurtklok weer loopt). Die meldingen houden een eigen sleutel bij (`replied`), zodat er daarna geen losse "jij bent aan zet" meer komt; verlopen antwoorden worden samen afgehandeld en geven één melding. Meldt de pushdienst dat een abonnement niet meer bestaat (404/410), dan wordt het vergeten. De VAPID-sleutels komen uit `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`, of worden één keer gemaakt en in de tabel `app_config` bewaard; de publieke sleutel gaat mee in `welcome` (`pushKey`). Zie [deploy-railway.md](../../docs/deploy-railway.md#seintjes-pushmeldingen).
- **Opruimen**: lobbyspelers die 2 minuten weg zijn verliezen hun plek (niet bij *op je gemak*); kamers zonder verbonden spelers verdwijnen na 30 minuten (lobby/afgelopen), 3 dagen (lopend spel) of 21 dagen (*op je gemak*), ook uit de database.
- **Stoppen**: de host kan een spel (of lobby) voor iedereen stoppen met `end`. De kamer wordt meteen verwijderd, ook uit de database; verbonden spelers en kijkers krijgen `ROOM_CLOSED` en wie niet verbonden is maar seintjes aan heeft, krijgt een melding.
- **Bescherming**: maximale berichtgrootte 32 KB (genoeg voor een WebRTC-beschrijving), rate limiting per verbinding (token bucket), `Origin`-controle tegen verbindingen vanaf andere websites, hartslag (ping) om dode verbindingen op te ruimen.

## Structuur

| Bestand | Inhoud |
|---|---|
| `src/index.ts` | Opstarten, omgevingsvariabelen, netjes afsluiten bij `SIGTERM` |
| `src/app.ts` | HTTP-server, `/health`, beveiligingsheaders |
| `src/rooms.ts` | `RoomManager`: kamers, sessies, acties, chat, timers, bots en automatische piloot (`tick()`) — los van `ws`, dus zonder netwerk te testen |
| `src/store.ts` | `MemoryStore` en `PostgresStore` (schema, opslaan in volgorde, herstellen, `app_config`) |
| `src/push.ts` | Seintjes via Web Push: VAPID-sleutels, versturen, verlopen abonnementen herkennen |
| `src/botchat.ts` | Pratende bots: wie antwoordt, wat de bot weet (prompt), het antwoord opschonen en Claude aanroepen |
| `src/sockets.ts` | WebSocket-koppeling, rate limiting, `Origin`-controle, hartslag |
| `src/static.ts` | Statische bestanden en SPA-fallback |
| `src/invite.ts` | Linkvoorbeeld van een uitnodiging of seintje (Open Graph in `index.html`) en de limiet per IP-adres |

## Ontwikkelen

```bash
npm run dev          # vanuit de root: server (8080) + Vite (5173) met proxy voor /ws
npm test -w @catan-online/server
# Met de Postgres-tests erbij:
TEST_DATABASE_URL=postgres://gebruiker:wachtwoord@localhost:5432/testdb npm test -w @catan-online/server
```

De tests omvatten volledige botspellen via de server (met controle dat gestolen kaarten en gekochte ontwikkelingskaarten alleen bij de juiste spelers aankomen) en een integratietest met echte HTTP- en WebSocket-verbindingen.
