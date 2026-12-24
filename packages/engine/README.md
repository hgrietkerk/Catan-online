# @catan-online/engine

Pure, deterministische regelengine voor 3–6 spelers (2 technisch mogelijk; 5–6 op een groter bord met een bouwronde). Fase 1 uit de [studie](../../docs/studie-catan-online.md#18-stappenplan).

- **Geen I/O, geen klok, geen `Math.random()`** — dezelfde status + dezelfde actie geeft altijd hetzelfde resultaat.
- Draait zowel op de server (autoritatieve validatie) als in de browser (legale opties tonen).
- Begintoestand + seed + actielog = volledig reproduceerbaar spel (replays, herstel na crash).
- **Dobbelstenen, bord, kaartenstapel en stelen** komen uit ChaCha20 (RFC 8439), een cryptografisch veilige generator. Een seed van 64 hextekens (32 willekeurige bytes) is direct de geheime sleutel: zonder die sleutel valt uit wat je ziet niets te voorspellen. Elke uitkomst is precies even waarschijnlijk (geen afrondingsvoorkeur). Andere seeds (een getal of tekst) worden tot een sleutel gemengd; dezelfde seed geeft hetzelfde spel. Spellen die nog met de oude generator (sfc32) begonnen, lopen daarmee ongewijzigd verder.

## Gebruik

```ts
import { randomBytes } from 'node:crypto';
import { createGame, applyAction, legalActions, viewFor, eventsFor } from '@catan-online/engine';

// 32 willekeurige bytes als hex: de geheime sleutel voor bord, worpen en kaarten.
let state = createGame({ playerCount: 4, seed: randomBytes(32).toString('hex') });

const result = applyAction(state, 0, { type: 'placeSettlement', vertex: 12 });
if (result.ok) {
  state = result.state;
  // Stuur iedere speler alleen wat hij/zij mag zien:
  for (const p of state.players) send(p.id, viewFor(state, p.id), eventsFor(result.events, p.id));
} else {
  console.log(result.error.code, result.error.message); // bijv. DISTANCE_RULE
}

legalActions(state, state.currentPlayer); // alle legale acties met eindige parameters
```

## API

| Functie | Doel |
|---|---|
| `createGame({ playerCount, seed, victoryPointsToWin?, discardLimit?, board? })` | Nieuw spel (bord, kaartenstapel en RNG uit de seed). |
| `applyAction(state, player, action)` | Valideert en past een actie toe → `{ ok, state, events }` of `{ ok: false, error }`. Wijzigt de invoer nooit. |
| `legalActions(state, player)` | Legale acties. Uitgezonderd zijn `discard` (zie `mustDiscard`), `offerTrade` en `counterTrade`, want die hebben een vrije keuzeruimte. |
| `viewFor(state, player \| null)` | Gefilterde status: geen handen of kaarten van anderen, geen kaartenstapel, geen RNG. `null` = toeschouwer. |
| `eventsFor(events, player \| null)` | Filtert privé-info uit events (gestolen kaart, gekochte ontwikkelingskaart). |
| `STANDARD_GRAPH` | Bordgraaf: 19 tegels, 54 hoekpunten, 72 randen, met buren en posities voor de UI. |
| `chooseBotAction(state, player, random, level)` | Heuristische bot met vier niveaus (`BotLevel`): **easy** maakt bewust foutjes en is mild bij ruilen, **normal** is de standaardbot, **hard** kiest het dichtstbijzijnde doel (rekening houdend met bankruil), houdt zijn hand onder de limiet, jaagt op de koploper en doet zelf één 1-op-1-ruilvoorstel per beurt (wacht op reacties: `null`), **ultra** speelt om te winnen (zie hieronder). Gemeten over 600 spellen tegen drie normale bots: easy wint ±1%, normal 25% (eerlijk), hard ±50%. Algemeen: bouwt op goede plekken, spaart voor steden, handelt met de bank, zet de rover bij de leider, reageert verstandig op ruilaanbiedingen. Stelen doen ze van wie de meeste open punten heeft, bij gelijke stand willekeurig (`stealFrom`; niet van wie de meeste kaarten heeft, dat trof steeds wie spaart). Wie bijna wint (`nearWinCutoffFor`: normal vanaf 2 punten voor het doel, hard en ultra vanaf 3; easy let er niet op) krijgt de rover altijd als dat kan (`robberTargets`), wordt bestolen, en de bot speelt er een ridder voor als de rover nog niet bij hem staat (`nearWinnerFree`). Bots weten niet wie een mens is. Gebruikt alleen informatie die een speler ook heeft. Vier bots spelen een spel in ±80 beurten en verslaan willekeurige spelers in vrijwel elk spel. |
| `adviseAction(state, player, names?)` | Trainingsmodus: wat de ultra-bot nu zou doen (`action`, precies de zet van `chooseBotAction(…, 'ultra')`) met uitleg in gewone taal: `title`, `reasons` en `plan` (waarvoor je spaart). `null` als de speler niets hoeft te doen. Zie hieronder. |
| `reviewGame(initial, log, names?)` | Terugblik na afloop: speelt het spel na uit de beginstand en alle zetten (`LoggedAction[]`) en zegt per speler wat **pech** was en wat aan **eigen keuzes** lag, in kaarten. `null` als het logboek niet klopt. Zie hieronder. |
| `chooseRandomAction`, `simulateGame` | Random-bot en simulator (`bots`-optie per speler) voor tests. |

## 5–6 spelers

Vanaf 5 spelers maakt `createGame` automatisch een groter spel. De verhoudingen komen uit een simulatieonderzoek met 4–12 spelers: ±5 landtegels per speler, de bank en de stapel ontwikkelingskaarten groeien mee, en de bouwronde houdt de wachttijd beperkt.

| | 3–4 spelers | 5–6 spelers |
|---|---|---|
| Bord | 19 tegels (rijen 3-4-5-4-3), `STANDARD_GRAPH` | 30 tegels (rijen 3-4-5-6-5-4-3), `LARGE_GRAPH` |
| Terreinen | 4 bos, 4 weide, 4 akker, 3 heuvels, 3 gebergte, 1 woestijn | 6 / 6 / 6 / 5 / 5, 2 woestijnen |
| Getalfiches | 18 | 28 (`LARGE_NUMBERS`; 6 en 8 nooit naast elkaar) |
| Havens | 9 | 11 (5× 3:1 en 6× 2:1, gelijk verdeeld langs de kust) |
| Kaarten per grondstof | 19 | 24 |
| Ontwikkelingskaarten | 25 | 34 (20 ridders, 6 punten, 3 stratenbouw, 3 uitvinding, 2 monopolie) |
| Bouwronde | nee | ja (`config.buildPhase`) |

**Bouwronde** (fase `specialBuild`): na `endTurn` mogen de anderen, te beginnen bij de volgende speler, om de beurt bouwen (weg, dorp, stad of ontwikkelingskaart; niet ruilen of kaarten spelen). `endTurn` betekent daar "klaar". Wie op dat moment niets kan betalen, wordt overgeslagen (`buildQueue`), dus niemand hoeft op een "pas" te wachten. Wie in de bouwronde het puntendoel haalt, wint pas aan het begin van de eigen beurt. De bord-graaf hoort bij het bord: gebruik `getGraph(state)` of `graphForBoard(board)`.

## Ultra-bot

`level: 'ultra'` (`src/bots/ultra.ts`) volgt de strategie die Claude zelf gebruikte en is per onderdeel gemeten (elk onderdeel aan/uit, alleen wat hielp bleef):

- **Opening:** de beste opbrengst (kansstipjes × schaarste, verschillende getallen), bij het tweede dorp aanvullen wat ontbreekt; zonder hout of baksteen een flinke straf. Havens tellen mee als je die grondstof veel hebt.
- **Ridders** meteen spelen, ook vóór het gooien (+3 procentpunt), en de **rover** altijd bij de koploper en nooit bij jezelf (+2). Wint iemand bijna, dan gaat de rover altijd naar hem en wordt hij bestolen.
- **Langste route** actief nastreven zodra die binnen drie wegen ligt (+4), en **steden** zwaarder wegen dan dorpen (+1).
- **Ruilen:** zelf alleen een voorstel als er nog één kaart ontbreekt. Een aanbod neemt hij aan als hij er een stad of dorp mee afmaakt, als het hem duidelijk dichter bij zijn doel brengt zonder kaarten weg te geven die dat doel nodig heeft, als het bij evenveel kaarten een ander gebouw dichterbij brengt zonder zijn doel verder weg te zetten (`useful`), of als hij meer krijgt dan hij geeft (alleen kaarten die hij over heeft); anders doet hij een **tegenbod** dat wel aan die eisen voldoet. Nooit met wie bijna wint (`judgeTrade` geeft ook de reden). Bank en haven alleen met overschot (nooit kaarten die het doel zelf nodig heeft).
- Uitvinding en monopolie gericht om een gebouw af te maken; niet met meer dan de limiet de beurt uit.

Gemeten over spellen die niet gebruikt zijn bij het afstellen (vier spelers, plaats aan tafel wisselt):

| Tegenstanders (3×) | Ultra wint | Ter vergelijking |
|---|---|---|
| makkelijk | 98% | |
| normaal | 62% | moeilijk: 50% |
| moeilijk | 30% | eerlijk: 25% |
| ultra | 24% | eerlijk: 25% (controle) |

Met dobbelstenen wint niemand altijd; tegen drie moeilijke bots wint ultra bijna een derde van de spellen.

### Advies (trainingsmodus)

`adviseAction` (`src/bots/advice.ts`) legt de zet van de ultra-bot uit met dezelfde afwegingen: kansstipjes van een plek,
nieuwe grondstoffen en havens bij de opbouw; het doel waarvoor je spaart en wat je nog mist; de koploper bij rover en
stelen; handbeheer (niet met te veel kaarten de beurt uit); waarom een ruil wel of niet. Net als de bot gebruikt het
alleen wat de speler zelf ziet, dus de server kan het veilig per speler meesturen. Bij gelijke keuzes beslist een vaste
toevalsbron per stand, zodat het advies niet verspringt.

### Terugblik: pech of eigen keuzes?

`reviewGame` (`src/bots/review.ts`) speelt een afgelopen spel zet voor zet na en telt alles in kaarten, zodat pech en
fouten naast elkaar passen.

- **Pech en geluk** (`luckItems`, `luck`): de dobbelstenen tegenover wat je gebouwen gemiddeld opleveren; de rover op je
  tegels, wat er van je gestolen werd, monopolies en afleggen bij een 7, elk vergeleken met wat *normaal* is bij jouw
  opbrengst (wie veel kaarten krijgt, raakt er ook meer kwijt). Afleggen telt alleen als pech als je het niet kon
  voorkomen. Over de tafel heen is rover/stelen/monopolie ongeveer nul.
- **Eigen keuzes** (`choiceItems`, `choices`): momenten waarop de ultra-bot het anders had gedaan, met een schatting van
  de kosten: een zwakke beginplek (veel minder kansstipjes dan de beste plek), een stad of dorp dat je kon bouwen maar
  liet liggen, met te veel kaarten de beurt uit en daarna moeten afleggen, de rover op je eigen tegel, een ridder die
  bleef liggen terwijl de rover jou hinderde, ongebruikte ontwikkelingskaarten (niet voor de winnaar).
- **Oordeel** (`verdict`, `headline`, `summary`): `pech`, `keuzes`, `beide`, `weinig` of `geluk`; het ene telt als
  "vooral" als het minstens twee keer zo groot is als het andere.

De server bewaart de zetten al (om te hervatten) en rekent de terugblik pas uit als iemand erom vraagt; aan één scherm
bewaart de app zelf de beginstand en de zetten.

### Ruilhulp: alleen ruilvoorstellen beantwoorden

`tradeHelperAnswer` (`src/bots/tradeHelper.ts`) is het antwoord voor *Bot voor mij → Ruilen*: ja als de ruil je een dorp
(met een vrije plek aan je eigen weg en een stuk in voorraad) of een stad (op een eigen dorp) oplevert die je nu nog
niet kunt bouwen, en je niets inlevert wat je al kon bouwen (`tradeGain`); anders nee. `null` als er voor jou niets te
beantwoorden is. Wanneer het antwoord gegeven wordt (een paar tellen, of een minuut voor nee), regelt de server.

## Acties

`placeSettlement`, `placeRoad`, `buildCity`, `rollDice`, `discard`, `moveRobber`, `steal`, `buyDevCard`, `playKnight`, `playRoadBuilding`, `playYearOfPlenty`, `playMonopoly`, `bankTrade`, `offerTrade`, `respondTrade`, `counterTrade`, `confirmTrade`, `cancelTrade`, `endTurn` (in de bouwronde: "klaar") — zie `src/types.ts`.

## Fasen

`setupSettlement` → `setupRoad` (slangvolgorde) → `roll` → (`discard` → `moveRobber` → `steal`) → `main` (↔ `roadBuilding`) → (`specialBuild` bij 5–6 spelers) → `roll` … → `gameOver`.

## Geïmplementeerde regels

- Opbouw in slangvolgorde; het tweede dorp levert grondstoffen op.
- Afstandsregel, aansluiting van wegen en dorpen; wegen niet door gebouwen van tegenstanders.
- Productie (stad ×2, rover blokkeert, bank-tekortregel).
- 7: gelijktijdig afleggen (> 7 kaarten → helft), rover verplaatsen, stelen (automatisch bij één slachtoffer).
- Ontwikkelingskaarten: niet in de koopbeurt, max. 1 per beurt, ook vóór het gooien; overwinningspunten blijven verborgen.
- Langste handelsroute (incl. doorbreken en gelijkspel-regels) en grootste riddermacht.
- Bankhandel 4:1, havens 3:1 en 2:1; spelershandel met aanbod → reacties → bevestiging (twee-fasen, voorkomt dubbele acceptatie). Een ontvanger kan ook een **tegenbod** doen (`counterTrade`: wat hij/zij geeft en wil); de aanbieder bevestigt dat met `confirmTrade` op dezelfde manier, of wijst het af met `declineCounter` (event `counterDeclined`): dan staat het antwoord van die speler weer open (`pending`), vervalt zijn tegenbod en geldt het oorspronkelijke voorstel nog (`offer.declined[speler]`). Bots (en de ruilbot) bieden na een afgewezen tegenbod niet nog eens hetzelfde, maar nemen het voorstel aan als het ze bevalt of zeggen nee. Moeilijke bots beoordelen tegenbiedingen op hun eigen aanbod. Op een aanbod van een ander zeggen bots ja als het ze helpt (ze krijgen wat ze missen voor hun doel of voor een ander gebouw dat ze kunnen maken, een stad, dorp of ontwikkelingskaart, en geven alleen wat ze over hebben), of als ze meer kaarten krijgen dan ze geven. Anders doen ze een tegenbod (`src/bots/trading.ts`): eerst minder kaarten voor hetzelfde, dan iets anders terug dat ze wel missen, dan andere kaarten dan gevraagd. Pas als niets daarvan werkt, zeggen ze nee. Wie bijna wint, krijgt nooit hulp (easy uitgezonderd). Gemeten met 1-op-1-aanbiedingen zoals een mens die doet (een kaart waar je er veel van hebt voor een kaart die je mist, aan drie bots): minstens één zegt meteen ja bij easy ±60%, normal ±40%, hard ±19% en ultra ±23%, en anders doen ze vaak een tegenbod (normal: samen ±85%). Een aanbod zonder iets te geven is een **vraag** (`isTradeRequest`: "ik wil een steen"): daarop kun je niet zomaar ja zeggen (`respondTrade` met `accept` wordt geweigerd, dan gaf je iets weg), alleen een bod doen met `counterTrade` of nee zeggen. Bots bieden wat gevraagd wordt voor evenveel kaarten van wat ze het meest missen (`requestReply`; de ultra-bot alleen als die ruil hem verder helpt), of zeggen nee.
- Winst zodra de actieve speler in de eigen beurt het puntendoel haalt (ook bij het begin van de beurt).

**Huisregels** (via `createGame`): `victoryPointsToWin` en `discardLimit`. De rover mag naar elke andere tegel.

**Vereenvoudigingen:** er staat maximaal één ruilaanbod tegelijk open (een nieuw aanbod vervangt het oude), en alleen de actieve speler doet aanbiedingen; de anderen kunnen daarop een tegenbod doen. Handel en bouwen mogen door elkaar (zoals in de officiële regels).

## Tests

```bash
npm test          # 109 tests, waaronder 120 volledige bot-spellen met invariant-controles
npm run typecheck
npm run build
```

De simulatietests controleren na de stappen o.a.: 19 kaarten per grondstof (bank + handen), 25 ontwikkelingskaarten in totaal, stukken op het bord + voorraad, afstandsregel, dat elke actie uit `legalActions` slaagt, en dat het opnieuw afspelen van de actielog exact dezelfde eindstatus geeft.

