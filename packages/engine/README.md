# @catan-online/engine

Pure, deterministische regelengine voor het basisspel (3–4 spelers; 2 spelers technisch mogelijk). Fase 1 uit de [studie](../../docs/studie-catan-online.md#18-stappenplan).

- **Geen I/O, geen klok, geen `Math.random()`** — dezelfde status + dezelfde actie geeft altijd hetzelfde resultaat.
- Draait zowel op de server (autoritatieve validatie) als in de browser (legale opties tonen).
- Begintoestand + seed + actielog = volledig reproduceerbaar spel (replays, herstel na crash).

## Gebruik

```ts
import { createGame, applyAction, legalActions, viewFor, eventsFor } from '@catan-online/engine';

let state = createGame({ playerCount: 4, seed: crypto.randomUUID() });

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
| `chooseBotAction(state, player, random, level)` | Heuristische bot met vier niveaus (`BotLevel`): **easy** maakt bewust foutjes en is mild bij ruilen, **normal** is de standaardbot, **hard** kiest het dichtstbijzijnde doel (rekening houdend met bankruil), houdt zijn hand onder de limiet, jaagt op de koploper en doet zelf één 1-op-1-ruilvoorstel per beurt (wacht op reacties: `null`), **ultra** speelt om te winnen (zie hieronder). Gemeten over 700 spellen tegen drie normale bots: easy wint ±1%, normal 25% (eerlijk), hard ±38%. Algemeen: bouwt op goede plekken, spaart voor steden, handelt met de bank, zet de rover bij de leider, reageert verstandig op ruilaanbiedingen. Gebruikt alleen informatie die een speler ook heeft. Vier bots spelen een spel in ±80 beurten en verslaan willekeurige spelers in vrijwel elk spel. |
| `chooseRandomAction`, `simulateGame` | Random-bot en simulator (`bots`-optie per speler) voor tests. |

## Ultra-bot

`level: 'ultra'` (`src/bots/ultra.ts`) volgt de strategie die Claude zelf gebruikte en is per onderdeel gemeten (elk onderdeel aan/uit, alleen wat hielp bleef):

- **Opening:** de beste opbrengst (kansstipjes × schaarste, verschillende getallen), bij het tweede dorp aanvullen wat ontbreekt; zonder hout of baksteen een flinke straf. Havens tellen mee als je die grondstof veel hebt.
- **Ridders** meteen spelen, ook vóór het gooien (+3 procentpunt), en de **rover** altijd bij de koploper en nooit bij jezelf (+2).
- **Langste route** actief nastreven zodra die binnen drie wegen ligt (+4), en **steden** zwaarder wegen dan dorpen (+1).
- **Ruilen:** zelf alleen een voorstel als er nog één kaart ontbreekt; aanbiedingen alleen aannemen als je er een stad of dorp mee afmaakt, nooit met wie bijna wint. Bank en haven alleen met overschot (nooit kaarten die het doel zelf nodig heeft).
- Uitvinding en monopolie gericht om een gebouw af te maken; niet met meer dan de limiet de beurt uit.

Gemeten over spellen die niet gebruikt zijn bij het afstellen (vier spelers, plaats aan tafel wisselt):

| Tegenstanders (3×) | Ultra wint | Ter vergelijking |
|---|---|---|
| makkelijk | 95% | |
| normaal | 53% | moeilijk: 39% |
| moeilijk | 34% | eerlijk: 25% |
| ultra | 24% | eerlijk: 25% (controle) |

Met dobbelstenen wint niemand altijd; tegen drie moeilijke bots wint ultra ruim een derde van de spellen.

## Acties

`placeSettlement`, `placeRoad`, `buildCity`, `rollDice`, `discard`, `moveRobber`, `steal`, `buyDevCard`, `playKnight`, `playRoadBuilding`, `playYearOfPlenty`, `playMonopoly`, `bankTrade`, `offerTrade`, `respondTrade`, `counterTrade`, `confirmTrade`, `cancelTrade`, `endTurn` — zie `src/types.ts`.

## Fasen

`setupSettlement` → `setupRoad` (slangvolgorde) → `roll` → (`discard` → `moveRobber` → `steal`) → `main` (↔ `roadBuilding`) → `roll` … → `gameOver`.

## Geïmplementeerde regels

- Opbouw in slangvolgorde; het tweede dorp levert grondstoffen op.
- Afstandsregel, aansluiting van wegen en dorpen; wegen niet door gebouwen van tegenstanders.
- Productie (stad ×2, rover blokkeert, bank-tekortregel).
- 7: gelijktijdig afleggen (> 7 kaarten → helft), rover verplaatsen, stelen (automatisch bij één slachtoffer).
- Ontwikkelingskaarten: niet in de koopbeurt, max. 1 per beurt, ook vóór het gooien; overwinningspunten blijven verborgen.
- Langste handelsroute (incl. doorbreken en gelijkspel-regels) en grootste riddermacht.
- Bankhandel 4:1, havens 3:1 en 2:1; spelershandel met aanbod → reacties → bevestiging (twee-fasen, voorkomt dubbele acceptatie). Een ontvanger kan ook een **tegenbod** doen (`counterTrade`: wat hij/zij geeft en wil); de aanbieder bevestigt dat met `confirmTrade` op dezelfde manier. Moeilijke bots beoordelen tegenbiedingen op hun eigen aanbod.
- Winst zodra de actieve speler in de eigen beurt het puntendoel haalt (ook bij het begin van de beurt).

**Huisregels** (via `createGame`): `victoryPointsToWin`, `discardLimit` en `friendlyRobber` (de rover mag niet naast een tegenstander met minder dan 3 zichtbare punten; de woestijn mag altijd).

**Vereenvoudigingen:** er staat maximaal één ruilaanbod tegelijk open (een nieuw aanbod vervangt het oude), en alleen de actieve speler doet aanbiedingen; de anderen kunnen daarop een tegenbod doen. Handel en bouwen mogen door elkaar (zoals in de officiële regels).

## Tests

```bash
npm test          # 98 tests, waaronder 120 volledige bot-spellen met invariant-controles
npm run typecheck
npm run build
```

De simulatietests controleren na de stappen o.a.: 19 kaarten per grondstof (bank + handen), 25 ontwikkelingskaarten in totaal, stukken op het bord + voorraad, afstandsregel, dat elke actie uit `legalActions` slaagt, en dat het opnieuw afspelen van de actielog exact dezelfde eindstatus geeft.
