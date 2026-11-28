# Studie: Catan online spelen met meerdere deelnemers

> Doel van dit document: het bordspel *Catan* grondig analyseren (regels, componenten, kansen, spelverloop) en uitwerken hoe het als online multiplayer-spel gebouwd kan worden — architectuur, datamodel, netwerkprotocol, valkuilen en een stappenplan.

---

## Inhoud

1. [Het spel in het kort](#1-het-spel-in-het-kort)
2. [Componenten](#2-componenten)
3. [Spelregels in detail](#3-spelregels-in-detail)
4. [Kansberekening en strategie](#4-kansberekening-en-strategie)
5. [Uitbreidingen en varianten](#5-uitbreidingen-en-varianten)
6. [Bestaande online implementaties](#6-bestaande-online-implementaties)
7. [Juridische aandachtspunten](#7-juridische-aandachtspunten)
8. [Wat maakt Catan lastig om online te brengen?](#8-wat-maakt-catan-lastig-om-online-te-brengen)
9. [Architectuur](#9-architectuur)
10. [Datamodel van het bord](#10-datamodel-van-het-bord)
11. [Spelstatus en toestandsmachine](#11-spelstatus-en-toestandsmachine)
12. [Netwerkprotocol](#12-netwerkprotocol)
13. [Kernalgoritmes](#13-kernalgoritmes)
14. [Multiplayer-functionaliteit](#14-multiplayer-functionaliteit)
15. [Technologiekeuze](#15-technologiekeuze)
16. [Beveiliging en eerlijkheid](#16-beveiliging-en-eerlijkheid)
17. [Testen](#17-testen)
18. [Stappenplan](#18-stappenplan)
19. [Conclusie](#19-conclusie)

---

## 1. Het spel in het kort

*Catan* (oorspronkelijk *Die Siedler von Catan*) is in 1995 ontworpen door Klaus Teuber en is een van de bekendste moderne bordspellen. 3–4 spelers (5–6 met uitbreiding) koloniseren een eiland dat bestaat uit zeshoekige landtegels. Elke tegel levert een grondstof op wanneer het getal op die tegel gegooid wordt. Met grondstoffen bouw je wegen, dorpen en steden, en koop je ontwikkelingskaarten. **Wie als eerste 10 overwinningspunten heeft (in de eigen beurt), wint.**

De kern van het spel bestaat uit drie mechanismen:

| Mechanisme | Wat het betekent | Gevolg voor online versie |
|---|---|---|
| **Dobbelstenen + tegelproductie** | Elke beurt wordt met 2d6 bepaald welke tegels produceren — voor *alle* spelers, niet alleen de actieve speler. | Iedereen moet tegelijk updates krijgen; eerlijke serverzijdige RNG nodig. |
| **Ruilen/onderhandelen** | Spelers ruilen vrij met elkaar en met de bank/havens. | Het moeilijkste deel van de UX: tegelijk lopende aanbiedingen, tegenbiedingen, acceptaties. |
| **Ruimtelijk bouwen** | Plaatsing op hoekpunten (dorpen/steden) en randen (wegen) van een zeshoekrooster. | Vergt een goed coördinatensysteem voor tegels, hoekpunten en randen. |

## 2. Componenten

Basisspel (3–4 spelers):

| Onderdeel | Aantal |
|---|---|
| Landtegels | 19: 4× bos (hout), 4× weiland (wol), 4× akker (graan), 3× heuvels (baksteen), 3× gebergte (erts), 1× woestijn |
| Zeeframe met havens | 9 havens: 4× algemeen (3:1), 5× specifiek (2:1, één per grondstof) |
| Nummerfiches | 18: één 2, één 12, en twee van elk van 3–6 en 8–11 (geen 7) |
| Grondstofkaarten | 95: 19 per grondstof |
| Ontwikkelingskaarten | 25: 14 ridders, 5 overwinningspunten, 2 stratenbouw, 2 uitvinding (*year of plenty*), 2 monopolie |
| Speciale kaarten | "Langste handelsroute" en "Grootste riddermacht" (elk 2 punten) |
| Per speler | 15 wegen, 5 dorpen, 4 steden, bouwkostenkaart |
| Overig | 2 dobbelstenen, 1 rover |

### Bouwkosten

| Bouwwerk | Kosten | Waarde |
|---|---|---|
| Weg | 1 hout + 1 baksteen | — (telt voor langste route) |
| Dorp | 1 hout + 1 baksteen + 1 wol + 1 graan | 1 punt |
| Stad (upgrade van dorp) | 2 graan + 3 erts | 2 punten |
| Ontwikkelingskaart | 1 wol + 1 graan + 1 erts | variabel |

## 3. Spelregels in detail

### 3.1 Opbouw
- Het bord wordt variabel opgebouwd (willekeurig of volgens het beginnersopzet). De rover start op de woestijn.
- **Regel voor de nummerfiches:** de "rode" getallen 6 en 8 mogen niet naast elkaar liggen (in de officiële variabele opbouw wordt dit via een vaste volgorde van fiches gewaarborgd).
- **Plaatsingsronde in slangvolgorde:** speler 1→4 plaatst elk 1 dorp + 1 aangrenzende weg, daarna 4→1 nog een dorp + weg. Het **tweede** dorp levert direct 1 grondstof op van elke aangrenzende landtegel.

### 3.2 Beurtverloop
1. **(Optioneel) ridderkaart spelen** vóór het gooien.
2. **Dobbelen** (2d6). Elke tegel met dat getal produceert (behalve met rover erop): 1 grondstof per aangrenzend dorp, 2 per aangrenzende stad.
   - Is de bank onvoldoende voorzien van een grondstof voor alle rechthebbenden, dan krijgt *niemand* die grondstof (tenzij slechts één speler recht heeft: die krijgt wat er nog is).
3. **Bij een 7:**
   - Iedere speler met **meer dan 7** kaarten legt de helft af (naar beneden afgerond). Dit gebeurt *tegelijk* door alle betrokken spelers.
   - De actieve speler verplaatst de rover naar een andere tegel en steelt 1 willekeurige kaart van een speler met een gebouw aan die tegel.
4. **Handelen:** met medespelers (alleen met de actieve speler!), met de bank 4:1, of via havens 3:1 / 2:1.
5. **Bouwen** en ontwikkelingskaarten kopen — handelen en bouwen mogen in de officiële regels door elkaar.
6. **Ontwikkelingskaart spelen:** max. 1 per beurt, niet de kaart die je deze beurt kocht. Overwinningspuntkaarten blijven verborgen tot je wint.

### 3.3 Plaatsingsregels
- **Afstandsregel:** een dorp mag nooit op een hoekpunt naast een ander dorp/stad liggen (minimaal 2 randen ertussen).
- Na de opbouw moet een nieuw dorp verbonden zijn met een eigen weg.
- Een weg moet aansluiten op een eigen weg, dorp of stad; je kunt niet "door" een tegenstanders gebouw verder bouwen.

### 3.4 Ontwikkelingskaarten
| Kaart | Effect |
|---|---|
| Ridder | Verplaats de rover en steel 1 kaart. Telt voor grootste riddermacht. |
| Stratenbouw | Bouw gratis 2 wegen. |
| Uitvinding | Neem 2 grondstoffen naar keuze uit de bank. |
| Monopolie | Noem een grondstof; alle andere spelers geven je al hun kaarten van die soort. |
| Overwinningspunt | 1 punt (verborgen). |

### 3.5 Speciale punten
- **Langste handelsroute:** eerste speler met een aaneengesloten route van ≥ 5 wegen; overgenomen door wie een *strikt* langere route bouwt. Een route kan onderbroken worden door een tegenstander die een dorp op de route bouwt.
- **Grootste riddermacht:** eerste speler met ≥ 3 gespeelde ridders; overgenomen bij strikt meer.

### 3.6 Einde
Een speler wint zodra hij/zij **tijdens de eigen beurt** 10 punten heeft (inclusief verborgen punten).

## 4. Kansberekening en strategie

De productie hangt volledig af van de kansverdeling van twee dobbelstenen:

| Worp | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Combinaties | 1 | 2 | 3 | 4 | 5 | 6 | 5 | 4 | 3 | 2 | 1 |
| Kans | 2,8% | 5,6% | 8,3% | 11,1% | 13,9% | 16,7% | 13,9% | 11,1% | 8,3% | 5,6% | 2,8% |

Het aantal "pips" (stipjes) op een nummerfiche is het aantal combinaties. Een hoekpunt aan tegels 6–8–5 heeft 5+5+4 = 14 pips → gemiddeld 14/36 ≈ 0,39 grondstof per worp.

Strategische inzichten die relevant zijn voor (bot-)AI en voor uitleg in de UI:
- **Diversificatie** vs. **specialisatie** (bijv. erts+graan voor steden/ontwikkelingskaarten, of hout+baksteen voor expansie).
- **Havens** maken specialisatie aantrekkelijk (2:1).
- **Kaartlimiet:** met meer dan 7 kaarten loop je risico bij een 7 → spelers worden aangemoedigd te besteden of te ruilen.
- **Rover als sociaal mechanisme:** de leider wordt vaker getroffen — dit is "catch-up" ingebouwd in het spel.

Een online versie kan hier optioneel hulp bij bieden: pip-telling per hoekpunt tonen, productiestatistieken, histogram van gegooide getallen (populair bij spelers die de RNG wantrouwen).

## 5. Uitbreidingen en varianten

| Variant | Kern | Impact op implementatie |
|---|---|---|
| **5–6 spelers** | Groter bord (30 tegels), extra bouwfase tussen beurten (in nieuwere edities vervangen door een "gekoppelde speler"-regel). | Bord-generator moet parametriseerbaar zijn; toestandsmachine moet een extra fase kennen. |
| **Zeevaarders** | Schepen, eilanden, scenario's, goudrivier. | Randen kunnen weg óf schip bevatten; scenario-gebaseerde borden. |
| **Steden & Ridders** | Barbaren, stadsverbeteringen, ridders op het bord, 13 punten. | Grote uitbreiding van het regelmodel; zeer geschikt als latere module. |
| **Huisregels** | Bijv. "friendly robber" (rover niet op spelers met ≤ 2 punten), dobbelkaarten i.p.v. dobbelstenen, ander puntendoel. | Maak regels configureerbaar per spelkamer. |

**Advies:** ontwerp de regelengine vanaf het begin met configuratie-opties (puntendoel, kaartlimiet, bordgrootte, aantal spelers), maar implementeer eerst uitsluitend het basisspel voor 3–4 spelers.

## 6. Bestaande online implementaties

| Platform | Type | Opmerkingen |
|---|---|---|
| **Catan Universe** | Officiële app (pc/mobiel) | Gelicentieerd; basisspel gratis, uitbreidingen betaald. |
| **Colonist.io** | Browsergame | Zeer populair; snelle UX, ranked spel, bots. Een goede referentie voor ruil-UX en tempo. |
| **Tabletop Simulator** | Virtuele tafel | Officiële DLC; geen regelafdwinging — spelers verplaatsen zelf stukken. |
| **JSettlers2** | Open source (Java) | Oud maar leerzaam: complete regelengine en robot-spelers. |

Lessen uit deze platformen:
1. **Snelheid is alles** — online spelers willen een spel in 20–40 minuten, niet 90. Dat vraagt om beurttimers en efficiënte ruil-UI.
2. **Ruilen moet met één of twee klikken** kunnen (aanbod naar iedereen, tegenaanbod, accepteren).
3. **Transparantie over dobbelstenen** (statistieken, logboek) verhoogt vertrouwen.
4. **Bots** vullen lege plaatsen en vervangen spelers die de verbinding verliezen.
5. **Herverbinden** zonder dat het spel stokt is essentieel.

## 7. Juridische aandachtspunten

*(Geen juridisch advies — wel de belangrijkste aandachtspunten.)*

- **Spelmechanismen** (regels als idee) zijn in de EU en VS doorgaans niet auteursrechtelijk beschermd.
- De **naam "Catan"**, logo's, illustraties, de letterlijke tekst van de spelregels en de vormgeving zijn wél beschermd (merk- en auteursrecht van de rechthebbende).
- **Gevolg voor dit project:**
  - Voor privé-/leergebruik met vrienden is het risico beperkt, maar publiceer het niet openbaar onder de naam "Catan" en gebruik geen officiële artwork.
  - Voor een publieke versie: kies een **eigen naam, eigen thema, eigen illustraties en eigen formuleringen** van de regels (bijv. andere grondstofnamen), of zoek een licentie.
  - De repository-naam en interne codenamen kunnen later eenvoudig worden aangepast; houd teksten en assets daarom gescheiden van de logica (i18n-bestanden, thema-map).

## 8. Wat maakt Catan lastig om online te brengen?

1. **Activiteit buiten de eigen beurt.** Iedereen ontvangt grondstoffen, iedereen kan moeten afleggen bij een 7, iedereen kan op ruilaanbiedingen reageren. Het is geen strikt "ik-ben-aan-de-beurt"-spel.
2. **Verborgen informatie.** Handkaarten en ontwikkelingskaarten zijn privé; tegenstanders zien alleen aantallen. De server mag dus *nooit* de volledige spelstatus naar elke client sturen.
3. **Gelijktijdige acties.** Afleggen bij een 7 gebeurt parallel; meerdere ruilaanbiedingen kunnen tegelijk openstaan.
4. **Willekeur.** Dobbelstenen, het trekken van ontwikkelingskaarten en het stelen van een willekeurige kaart moeten op de server gebeuren.
5. **Onderhandeling.** Aan tafel praat je; online heb je chat en een gestructureerde ruil-UI nodig.
6. **Verbindingsproblemen.** Een speler die wegvalt blokkeert het spel als je geen timers/bots hebt.
7. **Geometrie.** Hoekpunten en randen worden gedeeld door meerdere tegels; je hebt een eenduidige identificatie nodig.

## 9. Architectuur

### 9.1 Principe: autoritatieve server

De server is de enige bron van waarheid. Clients sturen **intenties** ("ik wil een weg bouwen op rand X"), de server **valideert** met de regelengine, past de status aan en stuurt iedere client **zijn eigen gefilterde weergave**.

```mermaid
flowchart LR
    subgraph Clients
        A[Browser speler 1]
        B[Browser speler 2]
        C[Browser speler 3]
        D[Browser speler 4]
    end
    subgraph Server
        GW[WebSocket-gateway]
        RM[Room manager / lobby]
        ENG[Regelengine<br/>pure functies]
        RNG[Crypto RNG]
        VIEW[View-filter<br/>per speler]
    end
    DB[(Database<br/>spellen, accounts,<br/>actielog)]
    CACHE[(Redis<br/>actieve rooms)]

    A & B & C & D <-->|WebSocket| GW
    GW --> RM --> ENG
    ENG --> RNG
    ENG --> VIEW --> GW
    RM <--> CACHE
    RM --> DB
```

### 9.2 Gedeelde regelengine

Schrijf de spelregels als een **pure, deterministische bibliotheek** die zowel op de server als op de client draait:

```ts
// Kern van de engine: geen I/O, geen klok, geen Math.random()
function applyAction(state: GameState, action: Action, rng: Rng): Result<GameState, RuleError>;
function legalActions(state: GameState, player: PlayerId): Action[];
function viewFor(state: GameState, player: PlayerId | 'spectator'): PlayerView;
```

Voordelen:
- **Server** gebruikt het voor validatie (autoritatief).
- **Client** gebruikt het om alleen legale opties te tonen (bijv. oplichtende plekken waar je mag bouwen) — zonder extra round-trip.
- **Bots** gebruiken `legalActions` + een evaluatiefunctie.
- **Tests** zijn eenvoudig: status in → actie → status uit.
- **Replays**: begintoestand + seed + actielog = volledig reproduceerbaar spel (event sourcing).

### 9.3 Event sourcing

Sla per spel op: configuratie, RNG-seed (geheim tot het einde), en de chronologische lijst geaccepteerde acties. De huidige status is af te leiden door alle acties opnieuw toe te passen. Dit levert gratis op: herstel na servercrash, replays, debugging, en anti-cheat-audit.

### 9.4 Schaalbaarheid

Catan is beurtgebaseerd en weinig latentiegevoelig (100–300 ms is prima). Eén Node-proces kan honderden gelijktijdige spellen aan. Bij groei:
- Elk spel ("room") leeft op precies één serverinstantie (sticky routing op room-id).
- Redis voor room-registry/pub-sub; database voor persistente opslag.

## 10. Datamodel van het bord

### 10.1 Coördinaten

Gebruik **axiale/kubus-coördinaten** voor zeshoeken (`q, r`, met `s = -q - r`). Het basisbord is een "hexagon met straal 2": alle tegels met `max(|q|, |r|, |s|) ≤ 2` → 1 + 6 + 12 = **19 tegels**. Voor 5–6 spelers wijkt de vorm af (langgerekt), dus genereer tegels via een lijst i.p.v. een formule.

### 10.2 Hoekpunten en randen

Elk hoekpunt wordt gedeeld door maximaal 3 tegels, elke rand door maximaal 2. Geef ze een **canonieke ID**, bijvoorbeeld:

- **Hoekpunt** = (tegel, `N` | `S`) — elk hoekpunt van een "pointy-top" zeshoekrooster is precies het noord- of zuidpunt van één tegel.
- **Rand** = (tegel, `NE` | `E` | `SE`) — elke rand is precies één van deze drie richtingen van één tegel.

Of eenvoudiger: genereer bij het opstarten een **graaf** met alle hoekpunten en randen (54 hoekpunten en 72 randen voor het basisbord) en geef ze oplopende nummers. Bewaar de adjacentie expliciet:

```ts
interface BoardGraph {
  hexes:    { id: HexId; q: number; r: number }[];
  vertices: { id: VertexId; hexes: HexId[]; edges: EdgeId[]; neighbors: VertexId[]; port?: PortType }[];
  edges:    { id: EdgeId; vertices: [VertexId, VertexId] }[];
}
```

Deze statische graaf maakt regels als de afstandsregel, wegaansluiting en langste route triviaal.

### 10.3 Bordgeneratie

1. Schud de 19 terreintypes en plaats ze op de posities.
2. Plaats nummerfiches (niet op de woestijn); herhaal of corrigeer totdat geen 6/8 naast elkaar liggen (optioneel ook: geen gelijke getallen naast elkaar).
3. Schud de 9 havens over de vaste havenposities aan de kust.
4. Optioneel: "gebalanceerde" generator die de totale pips per grondstof gelijk trekt.

## 11. Spelstatus en toestandsmachine

### 11.1 Status

```ts
type Resource = 'hout' | 'baksteen' | 'wol' | 'graan' | 'erts';
type ResourceCount = Record<Resource, number>;

interface GameState {
  config: GameConfig;              // aantal spelers, puntendoel, huisregels
  board: BoardLayout;              // terrein + nummer per tegel, havens
  robber: HexId;
  buildings: Record<VertexId, { owner: PlayerId; type: 'dorp' | 'stad' }>;
  roads: Record<EdgeId, PlayerId>;
  players: PlayerState[];
  bank: ResourceCount;
  devDeck: DevCard[];              // geheim: alleen server
  phase: Phase;
  currentPlayer: PlayerId;
  turn: number;
  dice?: [number, number];
  tradeOffers: TradeOffer[];
  longestRoad?: PlayerId;
  largestArmy?: PlayerId;
  log: LogEntry[];
}

interface PlayerState {
  id: PlayerId;
  hand: ResourceCount;             // geheim: alleen eigenaar
  devCards: { card: DevCard; boughtTurn: number }[]; // geheim
  playedKnights: number;
  piecesLeft: { wegen: number; dorpen: number; steden: number };
  connected: boolean;
}
```

### 11.2 Fasen

```mermaid
stateDiagram-v2
    [*] --> Lobby
    Lobby --> OpbouwHeen: start
    OpbouwHeen --> OpbouwTerug: laatste speler plaatste
    OpbouwTerug --> Dobbelen: eerste speler weer aan de beurt
    Dobbelen --> Hoofdfase: worp ≠ 7
    Dobbelen --> Afleggen: worp = 7 en iemand > 7 kaarten
    Dobbelen --> RoverVerplaatsen: worp = 7, niemand moet afleggen
    Afleggen --> RoverVerplaatsen: iedereen klaar
    RoverVerplaatsen --> Stelen: slachtoffers mogelijk
    RoverVerplaatsen --> Hoofdfase: geen slachtoffers
    Stelen --> Hoofdfase
    Hoofdfase --> Stratenbouw: kaart gespeeld
    Stratenbouw --> Hoofdfase
    Hoofdfase --> RoverVerplaatsen: ridder gespeeld
    Hoofdfase --> Dobbelen: beurt beëindigd
    Hoofdfase --> Einde: ≥ 10 punten
    Einde --> [*]
```

Opmerkingen:
- Een ridder kan ook vóór het dobbelen gespeeld worden (`Dobbelen → RoverVerplaatsen → … → Dobbelen`). Houd daarom bij of al gegooid is.
- `Afleggen` is een **gelijktijdige** fase: de status bevat per speler hoeveel er nog afgelegd moet worden.

## 12. Netwerkprotocol

### 12.1 Transport

**WebSockets** (eventueel via Socket.IO voor automatische reconnect en rooms). HTTP/REST voor accounts, lobby-overzicht en statistieken.

### 12.2 Berichten (client → server)

```ts
type ClientMessage =
  | { type: 'join_room'; roomId: string; token: string }
  | { type: 'action'; seq: number; action: Action };

type Action =
  | { kind: 'place_settlement'; vertex: VertexId }
  | { kind: 'place_road'; edge: EdgeId }
  | { kind: 'upgrade_city'; vertex: VertexId }
  | { kind: 'roll_dice' }
  | { kind: 'discard'; cards: Partial<ResourceCount> }
  | { kind: 'move_robber'; hex: HexId }
  | { kind: 'steal'; victim: PlayerId }
  | { kind: 'buy_dev_card' }
  | { kind: 'play_dev_card'; card: DevCard; params?: unknown }
  | { kind: 'bank_trade'; give: Partial<ResourceCount>; get: Partial<ResourceCount> }
  | { kind: 'offer_trade'; give: Partial<ResourceCount>; get: Partial<ResourceCount>; to?: PlayerId[] }
  | { kind: 'respond_trade'; offerId: string; response: 'accept' | 'reject' | 'counter'; counter?: TradeTerms }
  | { kind: 'confirm_trade'; offerId: string; with: PlayerId }
  | { kind: 'end_turn' };
```

### 12.3 Berichten (server → client)

```ts
type ServerMessage =
  | { type: 'state'; version: number; view: PlayerView }        // volledige gefilterde status
  | { type: 'event'; version: number; event: GameEvent }        // voor animaties/log ("speler 2 gooide 8")
  | { type: 'rejected'; seq: number; reason: string }
  | { type: 'chat'; from: PlayerId; text: string }
  | { type: 'presence'; player: PlayerId; connected: boolean };
```

**Advies:** stuur na iedere actie gewoon de **volledige gefilterde status** (enkele kB). Dat is veel eenvoudiger en robuuster dan diffs, en herverbinden wordt triviaal. Stuur daarnaast losse `event`-berichten voor animaties en het logboek. Het `version`-nummer laat clients verouderde berichten negeren.

### 12.4 Gefilterde weergave (verborgen informatie)

| Informatie | Eigen speler | Tegenstanders |
|---|---|---|
| Grondstoffen in hand | per soort | alleen totaal |
| Ontwikkelingskaarten | per kaart | alleen aantal |
| Overwinningspunten | inclusief verborgen VP-kaarten | alleen zichtbare punten |
| Gestolen kaart | welke kaart | alleen "1 kaart" (behalve dief en slachtoffer) |
| Stapel ontwikkelingskaarten | alleen aantal | alleen aantal |

Tip: veel online spelers houden in hun hoofd bij wat tegenstanders hebben ("card counting"). Sommige platforms tonen dit zelfs. Overweeg dit als optie, maar het mag nooit lekken wat werkelijk verborgen is (gestolen kaarten tussen derden).

## 13. Kernalgoritmes

### 13.1 Productie na een worp

```ts
for (const hex of board.hexes) {
  if (hex.number !== roll || hex.id === robber) continue;
  for (const v of graph.hexVertices[hex.id]) {
    const b = buildings[v];
    if (b) owed[b.owner][hex.resource] += b.type === 'stad' ? 2 : 1;
  }
}
// Daarna: per grondstof controleren of de bank genoeg heeft (zie regel 3.2).
```

### 13.2 Langste handelsroute

Bereken per speler de langste **pad** (geen randen herhalen; hoekpunten mogen wel herhaald worden, bijv. bij een lus) in de subgraaf van zijn wegen, waarbij een hoekpunt met een gebouw van een **tegenstander** de doorgang blokkeert. Met maximaal 15 wegen per speler is een DFS vanaf elk eindpunt ruim snel genoeg:

```ts
function longestRoad(player: PlayerId, s: GameState, g: BoardGraph): number {
  const myEdges = Object.keys(s.roads).filter(e => s.roads[e] === player);
  let best = 0;
  const dfs = (vertex: VertexId, used: Set<EdgeId>, len: number) => {
    best = Math.max(best, len);
    const b = s.buildings[vertex];
    if (len > 0 && b && b.owner !== player) return; // geblokkeerd
    for (const e of g.vertexEdges[vertex]) {
      if (s.roads[e] !== player || used.has(e)) continue;
      used.add(e);
      dfs(otherEnd(e, vertex, g), used, len + 1);
      used.delete(e);
    }
  };
  for (const e of myEdges) for (const v of g.edges[e].vertices) dfs(v, new Set(), 0);
  return best;
}
```

Herbereken na elke weg en elk nieuw dorp (een tegenstander kan een route doorbreken). Let op de randgevallen wanneer een route van de houder **doorbroken** wordt:
- heeft de houder nog steeds (gedeeld) de langste route, dan houdt hij/zij de kaart;
- heeft één andere speler nu strikt de langste route (≥ 5), dan gaat de kaart naar die speler;
- staan meerdere andere spelers gelijk, of heeft niemand meer ≥ 5 wegen, dan wordt de kaart opzij gelegd tot iemand hem weer verdient.

### 13.3 Willekeur

- Gebruik een **cryptografisch veilige** RNG op de server (`crypto.randomInt`).
- Voor reproduceerbaarheid: per spel een geheime seed + seeded PRNG (bijv. een ChaCha- of xoshiro-implementatie). Maak de seed na afloop openbaar → spelers kunnen achteraf verifiëren dat er niet gemanipuleerd is ("commit–reveal": publiceer vooraf `hash(seed)`).
- Optioneel: "gebalanceerde dobbelstenen" (zoals sommige platforms aanbieden) die de verdeling sneller naar het gemiddelde trekken.

## 14. Multiplayer-functionaliteit

### 14.1 Lobby en kamers
- Kamer aanmaken met een deelbare link/code; privé of openbaar.
- Instellingen: aantal spelers (3–4, later 5–6), puntendoel, beurttimer, bordtype, bots toestaan.
- Kleur kiezen, "klaar"-status, host start het spel.

### 14.2 Ruilen
De ruil-UX bepaalt grotendeels of het spel prettig online speelt:
1. Actieve speler stelt aanbod op (geven / vragen), naar alle of specifieke spelers.
2. Andere spelers zien het aanbod en klikken *accepteren*, *weigeren* of *tegenbod*.
3. Actieve speler ziet wie accepteerde en **bevestigt** met één van hen (twee-fasen-commit voorkomt dat twee spelers tegelijk "winnen").
4. Server controleert bij bevestiging opnieuw of beide spelers de kaarten nog hebben.
5. Bank- en haventrades direct, zonder onderhandeling; de UI toont automatisch de beste beschikbare ratio.

### 14.3 Timers en afwezigheid
- Beurttimer (bijv. 60–120 s) plus kortere timers voor afleggen/stelen.
- Bij verstrijken: automatische standaardactie (willekeurig afleggen, rover naar willekeurige legale plek, beurt beëindigen).
- Bij verbreken: wachttijd (bijv. 60 s), daarna neemt een bot over; bij terugkeer neemt de speler het weer over.

### 14.4 Communicatie
- Tekstchat per kamer, plus snelle emoji/reacties.
- Gestructureerd logboek ("Anna bouwde een stad", "Bram ontving 2 erts").
- Optioneel: spraak via WebRTC — maar dit is een flinke extra en vaak gebruiken vrienden toch Discord/WhatsApp.

### 14.5 Toeschouwers en asynchroon spel
- Toeschouwers krijgen de `spectator`-view (geen handen).
- **Asynchroon spelen** (beurten over dagen, met notificaties) is mogelijk dankzij persistente status, maar botst met het ruilmechanisme en het afleggen buiten de beurt. Eerder een latere feature.

### 14.6 Bots
- **Niveau 1:** willekeurige legale actie (handig voor testen).
- **Niveau 2:** heuristieken (pips maximaliseren bij plaatsing, bouwprioriteit, eenvoudige ruilacceptatie op basis van behoefte).
- **Niveau 3:** Monte Carlo Tree Search met determinisatie van verborgen informatie.

### 14.7 Mobiel
Ontwerp **mobile-first**: het bord moet zoombaar/verschuifbaar zijn, de hand en acties onderin, ruilen in een bottom sheet. Gebruik SVG of Canvas voor het bord zodat het scherp schaalt.

## 15. Technologiekeuze

### Aanbevolen stack

| Laag | Keuze | Waarom |
|---|---|---|
| Taal | **TypeScript** (overal) | Eén taal voor client, server en gedeelde regelengine; types voor acties en status. |
| Structuur | Monorepo (`packages/engine`, `apps/server`, `apps/web`) | Engine wordt gedeeld en los getest. |
| Engine | Eigen pure TS-bibliotheek | Volledige controle; eenvoudig te testen. |
| Server | Node.js + `ws` of Socket.IO | Simpel, ruim voldoende voor beurtgebaseerd spel. |
| Frontend | React (of Svelte) + SVG voor het bord | Zeshoeken als SVG-polygonen zijn eenvoudig klikbaar en responsive. |
| Opslag | PostgreSQL (accounts, spellen, actielog) + optioneel Redis | Event sourcing past goed in een eenvoudige tabel `game_actions`. |
| Hosting | Eén container op Fly.io, Railway, Render of een VPS | WebSockets vereisen een host met langlevende verbindingen (geen pure serverless). |
| Tests | Vitest + property-based testing (fast-check) + Playwright voor e2e | |

### Alternatief: een framework gebruiken

| Framework | Wat het biedt | Afweging |
|---|---|---|
| **boardgame.io** | Fasen, beurten, `playerView` voor verborgen info, lobby, bots (MCTS), replays. | Zeer goede match voor Catan; minder vrijheid bij gelijktijdige fasen en ruilen, en het project wordt minder actief onderhouden. |
| **Colyseus** | Rooms, state-sync, matchmaking, schaalbaar. | Je schrijft de regels zelf; state-sync is gericht op realtime games, filteren van verborgen info vergt extra aandacht. |
| **Eigen server** | Maximale controle. | Meer werk aan reconnect, rooms en persistentie. |

**Aanbeveling:** eigen pure regelengine in TypeScript + een dunne eigen WebSocket-server. De engine is het waardevolle deel; het netwerk is relatief eenvoudig omdat Catan beurtgebaseerd is. Mocht je snel een prototype willen, dan is boardgame.io een goede start — mits de engine er los van gehouden wordt.

## 16. Beveiliging en eerlijkheid

- **Nooit de client vertrouwen:** elke actie wordt server-side gevalideerd met de engine.
- **Geen geheime data naar de client:** alleen de gefilterde view; controleer dit met tests (bijv. "view voor speler 2 bevat nooit de hand van speler 1").
- **RNG uitsluitend op de server**, met optionele commit–reveal voor verifieerbaarheid.
- **Authenticatie:** minimaal een sessietoken per speler per kamer; accounts (OAuth/e-mail) voor ranking.
- **Rate limiting** op acties en chat; inputvalidatie (bijv. met Zod) op elk inkomend bericht.
- **Collusie** (spelers die samenspannen of met meerdere accounts spelen) is in ranked play het grootste probleem; detectie via ruilpatronen en IP/accountanalyse.
- **Moderatie** van chat en gebruikersnamen bij openbare kamers.

## 17. Testen

1. **Unit tests van de engine** per regel (afstandsregel, kosten, afleggen bij 7, ontwikkelingskaart-restricties, havenratio's).
2. **Property-based tests:** speel duizenden willekeurige spellen met random-bots en controleer invarianten:
   - totaal aantal kaarten per grondstof (bank + alle handen) is altijd 19;
   - aantal stukken per speler nooit negatief;
   - punten herberekend uit het bord = opgeslagen punten;
   - elk spel eindigt.
3. **Replay-tests:** opgeslagen actielogs opnieuw afspelen geeft identieke eindstatus.
4. **Informatielek-tests** op `viewFor`.
5. **End-to-end:** Playwright met 3–4 browsercontexten die samen een spel doorlopen, inclusief verbinding verbreken en herstellen.
6. **Belastingtest:** honderden gesimuleerde rooms met bots.

## 18. Stappenplan

| Fase | Resultaat | Inhoud |
|---|---|---|
| **0. Fundament** | Monorepo, CI | TypeScript-setup, lint, testframework. |
| **1. Regelengine** | Volledig speelbaar basisspel in tests | Bordgraaf, generator, toestandsmachine, alle acties, langste route, riddermacht, overwinning, `viewFor`. Random-bot + simulatietests. |
| **2. Lokaal prototype** | "Hot seat" in de browser | SVG-bord, hand, bouwen, dobbelen — alle spelers op één scherm. Valideert UI zonder netwerk. |
| **3. Online MVP** | Spelen met vrienden via link | WebSocket-server, rooms met code, gefilterde views, reconnect, chat, logboek, ruilen. Geen accounts. |
| **4. Robuustheid** | Betrouwbaar spel | Persistentie (event log), timers, bot-overname, deploy, monitoring. |
| **5. Comfort** | Prettige ervaring | Animaties, geluid, statistieken (dobbelhistogram), mobiele optimalisatie, huisregels. |
| **6. Community** | Openbaar platform | Accounts, matchmaking, ranking (Elo/Glicko), betere bots, toeschouwers. Let op juridische punten (eigen naam/thema). |
| **7. Uitbreidingen** | Meer variatie | 5–6 spelers, scenario's, zee-uitbreiding. |

Fase 1–3 vormen samen een realistisch MVP om met vrienden online te spelen.

## 19. Conclusie

Catan leent zich uitstekend voor een online versie: het is beurtgebaseerd (lage eisen aan latentie), heeft een overzichtelijk aantal acties en een eindige, goed te modelleren bordstructuur. De echte uitdagingen zitten niet in de netwerktechniek maar in:

1. **een correcte, goed geteste regelengine** — inclusief randgevallen zoals langste route en bankschaarste;
2. **verborgen informatie** strikt server-side houden;
3. **activiteit buiten de eigen beurt** (afleggen, ruilen) soepel laten verlopen;
4. **ruil-UX en tempo**, die bepalen of het spel online leuk is;
5. **afwezige spelers** opvangen met timers en bots.

De aanbevolen aanpak is een **autoritatieve server met een gedeelde, pure TypeScript-regelengine**, volledige gefilterde status per speler via WebSockets, en event sourcing voor herstel en replays. Begin met het basisspel voor 3–4 spelers, en houd naam, thema en artwork los van de logica zodat het project later zonder juridische problemen openbaar kan.
