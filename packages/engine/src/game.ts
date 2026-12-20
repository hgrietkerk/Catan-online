import { generateBoard } from './board/generate.js';
import { LARGE_GRAPH, STANDARD_GRAPH } from './board/graph.js';
import { randomInt, rollDie, seedRng, shuffle } from './rng.js';
import {
  addResources,
  CARDS_PER_RESOURCE,
  COSTS,
  emptyResources,
  hasResources,
  isResource,
  normalizeResources,
  resources,
  subtractResources,
  totalResources,
  transferResources,
} from './resources.js';
import {
  canMoveRobberTo,
  canPlaceRoad,
  canPlaceSettlement,
  canPlayDevCard,
  computeProduction,
  getGraph,
  hasOwnRoadAt,
  handSize,
  isEdgeId,
  isHexId,
  isPlayerId,
  isVertexId,
  knightsPlayed,
  LARGEST_ARMY_MINIMUM,
  legalRoadEdges,
  longestRoadLength,
  resolveLongestRoad,
  satisfiesDistanceRule,
  setupResourcesFor,
  isTradeRequest,
  stealCandidates,
  totalPoints,
  tradeRatio,
} from './rules.js';
import {
  RESOURCES,
  type Action,
  type ActionResult,
  type BoardLayout,
  type DevCardType,
  type ErrorCode,
  type GameConfig,
  type GameEvent,
  type GameState,
  type PlayerId,
  type Resource,
  type ResourceCount,
} from './types.js';

// ---------------------------------------------------------------------------
// Nieuw spel
// ---------------------------------------------------------------------------

export const DEV_CARD_DECK: DevCardType[] = [
  ...Array<DevCardType>(14).fill('knight'),
  ...Array<DevCardType>(5).fill('victoryPoint'),
  ...Array<DevCardType>(2).fill('roadBuilding'),
  ...Array<DevCardType>(2).fill('yearOfPlenty'),
  ...Array<DevCardType>(2).fill('monopoly'),
];

/** Stapel voor 5–6 spelers: 34 kaarten (meer ridders, één monopolie minder in verhouding). */
export const LARGE_DEV_CARD_DECK: DevCardType[] = [
  ...Array<DevCardType>(20).fill('knight'),
  ...Array<DevCardType>(6).fill('victoryPoint'),
  ...Array<DevCardType>(3).fill('roadBuilding'),
  ...Array<DevCardType>(3).fill('yearOfPlenty'),
  ...Array<DevCardType>(2).fill('monopoly'),
];

/** Kaarten per grondstof in de bank bij 5–6 spelers. */
export const LARGE_CARDS_PER_RESOURCE = 24;

export const PIECES_PER_PLAYER = { roads: 15, settlements: 5, cities: 4 } as const;

export interface CreateGameOptions {
  playerCount: number;
  /** Bepaalt bord, dobbelstenen en kaarten. Kies deze op de server met een veilige bron. */
  seed: number | string;
  victoryPointsToWin?: number;
  discardLimit?: number;
  /** Vast bord in plaats van een gegenereerd bord (bijv. voor tests of scenario's). */
  board?: BoardLayout;
  /** Bouwronde na elke beurt; standaard aan bij 5–6 spelers. */
  buildPhase?: boolean;
}

export function createGame(options: CreateGameOptions): GameState {
  const { playerCount } = options;
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 6) {
    throw new RangeError('Het spel ondersteunt 2 tot 6 spelers (5–6 op een groter bord).');
  }
  // Vanaf 5 spelers: groter bord, meer kaarten en een bouwronde na elke beurt.
  const large = playerCount >= 5;
  const cardsPerResource = large ? LARGE_CARDS_PER_RESOURCE : CARDS_PER_RESOURCE;
  const config: GameConfig = {
    playerCount,
    victoryPointsToWin: options.victoryPointsToWin ?? 10,
    discardLimit: options.discardLimit ?? 7,
    buildPhase: options.buildPhase ?? large,
    cardsPerResource,
  };
  const rng = seedRng(options.seed);
  const board = options.board ?? generateBoard(rng, large ? LARGE_GRAPH : STANDARD_GRAPH);
  const graph = getGraph({ board });
  if (board.hexes.length !== graph.hexes.length) throw new Error('Bord past niet op de graaf');

  const desert = board.hexes.findIndex((h) => h.terrain === 'desert');
  const order = Array.from({ length: playerCount }, (_, i) => i);

  return {
    config,
    board,
    robber: desert >= 0 ? desert : 0,
    vertices: graph.vertices.map(() => null),
    edges: graph.edges.map(() => null),
    players: order.map((id) => ({
      id,
      hand: emptyResources(),
      devCards: [],
      playedDevCards: [],
      pieces: { ...PIECES_PER_PLAYER },
    })),
    bank: resources(Object.fromEntries(RESOURCES.map((r) => [r, cardsPerResource]))),
    devDeck: shuffle(rng, [...(large ? LARGE_DEV_CARD_DECK : DEV_CARD_DECK)]),
    phase: 'setupSettlement',
    currentPlayer: 0,
    turn: 0,
    setupOrder: [...order, ...[...order].reverse()],
    setupIndex: 0,
    setupLastVertex: null,
    dice: null,
    hasRolled: false,
    devCardPlayedThisTurn: false,
    pendingDiscards: order.map(() => 0),
    roadBuildingRemaining: 0,
    tradeOffer: null,
    nextTradeOfferId: 1,
    tradeOffersThisTurn: 0,
    buildQueue: [],
    longestRoadHolder: null,
    largestArmyHolder: null,
    winner: null,
    rng,
    version: 0,
  };
}

// ---------------------------------------------------------------------------
// Acties toepassen
// ---------------------------------------------------------------------------

class RuleViolation extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

function fail(code: ErrorCode, message: string): never {
  throw new RuleViolation(code, message);
}

function check(condition: unknown, code: ErrorCode, message: string): asserts condition {
  if (!condition) fail(code, message);
}

interface Ctx {
  s: GameState;
  p: PlayerId;
  events: GameEvent[];
}

/**
 * Past een actie van speler `player` toe. Puur: de invoerstatus wordt nooit
 * aangepast. Geeft de nieuwe status plus events, of een regelfout.
 */
export function applyAction(state: GameState, player: PlayerId, action: Action): ActionResult {
  try {
    if (state.phase === 'gameOver') fail('GAME_OVER', 'Het spel is afgelopen.');
    check(isPlayerId(state, player), 'INVALID_PLAYER', 'Onbekende speler.');
    check(
      typeof action === 'object' && action !== null && typeof action.type === 'string',
      'INVALID_ACTION',
      'Ongeldige actie.',
    );
    // Alleen eigen sleutels: "constructor" of "__proto__" mogen niet via het prototype gevonden worden.
    check(Object.hasOwn(HANDLERS, action.type), 'INVALID_ACTION', `Onbekende actie "${String(action.type)}".`);
    const handler = HANDLERS[action.type] as (ctx: Ctx, a: Action) => void;

    const ctx: Ctx = { s: structuredClone(state), p: player, events: [] };
    handler(ctx, action);
    checkVictory(ctx);
    ctx.s.version++;
    return { ok: true, state: ctx.s, events: ctx.events };
  } catch (err) {
    if (err instanceof RuleViolation) return { ok: false, error: { code: err.code, message: err.message } };
    throw err;
  }
}

type Handlers = { [K in Action['type']]: (ctx: Ctx, action: Extract<Action, { type: K }>) => void };

const HANDLERS: Handlers = {
  placeSettlement({ s, p, events }, { vertex }) {
    check(isVertexId(s, vertex), 'INVALID_LOCATION', 'Onbekend hoekpunt.');
    const setup = s.phase === 'setupSettlement';
    if (setup) requireTurn(s, p);
    else requireBuildTurn(s, p);
    check(s.vertices[vertex] === null, 'OCCUPIED', 'Hier staat al een gebouw.');
    check(satisfiesDistanceRule(s, vertex), 'DISTANCE_RULE', 'Te dicht bij een ander gebouw.');
    const me = s.players[p]!;

    if (setup) {
      place();
      s.setupLastVertex = vertex;
      if (s.setupIndex >= s.config.playerCount) {
        const gained = setupResourcesFor(s, vertex);
        transferResources(s.bank, me.hand, gained);
        events.push({ type: 'setupResources', player: p, resources: gained });
      }
      s.phase = 'setupRoad';
      return;
    }

    check(canPlaceSettlement(s, p, vertex), 'NOT_CONNECTED', 'Een dorp moet aan een eigen weg liggen.');
    check(me.pieces.settlements > 0, 'NO_PIECES_LEFT', 'Geen dorpen meer over.');
    pay(s, p, COSTS.settlement);
    place();
    updateLongestRoad(s, events); // een dorp kan een route van een tegenstander doorbreken

    function place() {
      s.vertices[vertex] = { owner: p, kind: 'settlement' };
      me.pieces.settlements--;
      events.push({ type: 'settlementPlaced', player: p, vertex });
    }
  },

  placeRoad({ s, p, events }, { edge }) {
    check(isEdgeId(s, edge), 'INVALID_LOCATION', 'Onbekende rand.');
    if (s.phase === 'specialBuild') requireBuildTurn(s, p);
    else requireTurn(s, p);
    check(
      s.phase === 'setupRoad' || s.phase === 'main' || s.phase === 'roadBuilding' || s.phase === 'specialBuild',
      'WRONG_PHASE',
      'Je kunt nu geen weg bouwen.',
    );
    check(s.edges[edge] === null, 'OCCUPIED', 'Hier ligt al een weg.');
    const me = s.players[p]!;
    check(me.pieces.roads > 0, 'NO_PIECES_LEFT', 'Geen wegen meer over.');

    if (s.phase === 'setupRoad') {
      const touches = getGraph(s).edges[edge]!.vertices.includes(s.setupLastVertex!);
      check(touches, 'NOT_CONNECTED', 'De weg moet aansluiten op het zojuist geplaatste dorp.');
      place();
      advanceSetup(s);
      return;
    }

    check(canPlaceRoad(s, p, edge), 'NOT_CONNECTED', 'De weg moet aansluiten op je eigen wegen of gebouwen.');
    if (s.phase === 'main' || s.phase === 'specialBuild') {
      pay(s, p, COSTS.road);
      place();
      return;
    }
    place();
    s.roadBuildingRemaining--;
    if (s.roadBuildingRemaining <= 0 || me.pieces.roads === 0 || legalRoadEdges(s, p).length === 0) {
      s.roadBuildingRemaining = 0;
      s.phase = s.hasRolled ? 'main' : 'roll';
    }

    function place() {
      s.edges[edge] = p;
      me.pieces.roads--;
      events.push({ type: 'roadPlaced', player: p, edge });
      updateLongestRoad(s, events);
    }
  },

  buildCity({ s, p, events }, { vertex }) {
    check(isVertexId(s, vertex), 'INVALID_LOCATION', 'Onbekend hoekpunt.');
    requireBuildTurn(s, p);
    const b = s.vertices[vertex];
    check(b?.owner === p && b.kind === 'settlement', 'INVALID_LOCATION', 'Je kunt alleen een eigen dorp opwaarderen.');
    const me = s.players[p]!;
    check(me.pieces.cities > 0, 'NO_PIECES_LEFT', 'Geen steden meer over.');
    pay(s, p, COSTS.city);
    s.vertices[vertex] = { owner: p, kind: 'city' };
    me.pieces.cities--;
    me.pieces.settlements++;
    events.push({ type: 'cityBuilt', player: p, vertex });
  },

  rollDice({ s, p, events }) {
    requireTurn(s, p);
    requirePhase(s, 'roll');
    const dice: [number, number] = [rollDie(s.rng), rollDie(s.rng)];
    const roll = dice[0] + dice[1];
    s.dice = dice;
    s.hasRolled = true;
    events.push({ type: 'diceRolled', player: p, dice });

    if (roll === 7) {
      s.pendingDiscards = s.players.map((pl) => {
        const n = totalResources(pl.hand);
        return n > s.config.discardLimit ? Math.floor(n / 2) : 0;
      });
      s.phase = s.pendingDiscards.some((n) => n > 0) ? 'discard' : 'moveRobber';
      return;
    }

    const gains = computeProduction(s, roll);
    gains.forEach((g, player) => transferResources(s.bank, s.players[player]!.hand, g));
    events.push({ type: 'resourcesProduced', roll, gains });
    s.phase = 'main';
  },

  discard({ s, p, events }, action) {
    requirePhase(s, 'discard');
    const required = s.pendingDiscards[p]!;
    check(required > 0, 'INVALID_DISCARD', 'Je hoeft niets af te leggen.');
    const cards = normalizeResources(action.resources);
    check(cards, 'INVALID_DISCARD', 'Ongeldige kaarten.');
    check(totalResources(cards) === required, 'INVALID_DISCARD', `Je moet precies ${required} kaarten afleggen.`);
    check(hasResources(s.players[p]!.hand, cards), 'INSUFFICIENT_RESOURCES', 'Die kaarten heb je niet.');
    transferResources(s.players[p]!.hand, s.bank, cards);
    s.pendingDiscards[p] = 0;
    events.push({ type: 'discarded', player: p, resources: cards });
    if (s.pendingDiscards.every((n) => n === 0)) s.phase = 'moveRobber';
  },

  moveRobber({ s, p, events }, { hex }) {
    requireTurn(s, p);
    requirePhase(s, 'moveRobber');
    check(isHexId(s, hex), 'INVALID_ROBBER_MOVE', 'Onbekende tegel.');
    check(canMoveRobberTo(s, hex), 'INVALID_ROBBER_MOVE', 'De rover moet naar een andere tegel.');
    s.robber = hex;
    events.push({ type: 'robberMoved', player: p, hex });

    const candidates = stealCandidates(s, hex, p);
    if (candidates.length === 0) s.phase = s.hasRolled ? 'main' : 'roll';
    else if (candidates.length === 1) steal(s, p, candidates[0]!, events);
    else s.phase = 'steal';
  },

  steal({ s, p, events }, { victim }) {
    requireTurn(s, p);
    requirePhase(s, 'steal');
    check(stealCandidates(s, s.robber, p).includes(victim), 'INVALID_VICTIM', 'Van deze speler kun je niet stelen.');
    steal(s, p, victim, events);
  },

  buyDevCard({ s, p, events }) {
    requireBuildTurn(s, p);
    check(s.devDeck.length > 0, 'NO_DEV_CARD', 'De stapel ontwikkelingskaarten is op.');
    pay(s, p, COSTS.devCard);
    const card = s.devDeck.pop()!;
    s.players[p]!.devCards.push({ type: card, boughtOnTurn: s.turn });
    events.push({ type: 'devCardBought', player: p, card });
  },

  playKnight(ctx) {
    const { s, p, events } = ctx;
    playDevCard(ctx, 'knight');
    const knights = knightsPlayed(s, p);
    const holder = s.largestArmyHolder;
    if (holder !== p && knights >= LARGEST_ARMY_MINIMUM && (holder === null || knights > knightsPlayed(s, holder))) {
      s.largestArmyHolder = p;
      events.push({ type: 'largestArmyChanged', player: p, knights });
    }
    s.phase = 'moveRobber';
  },

  playRoadBuilding(ctx) {
    const { s, p } = ctx;
    check(
      s.players[p]!.pieces.roads > 0 && legalRoadEdges(s, p).length > 0,
      'INVALID_ACTION',
      'Je kunt nu geen wegen bouwen.',
    );
    playDevCard(ctx, 'roadBuilding');
    s.roadBuildingRemaining = Math.min(2, s.players[p]!.pieces.roads);
    s.phase = 'roadBuilding';
  },

  playYearOfPlenty(ctx, action) {
    const { s, p, events } = ctx;
    const picks = action.resources;
    check(Array.isArray(picks) && picks.length === 2 && picks.every(isResource), 'INVALID_ACTION', 'Kies twee grondstoffen.');
    const wanted = emptyResources();
    for (const r of picks) wanted[r]++;
    check(hasResources(s.bank, wanted), 'BANK_EMPTY', 'De bank heeft die grondstoffen niet.');
    playDevCard(ctx, 'yearOfPlenty');
    transferResources(s.bank, s.players[p]!.hand, wanted);
    events.push({ type: 'yearOfPlentyResolved', player: p, resources: [picks[0], picks[1]] });
  },

  playMonopoly(ctx, { resource }) {
    const { s, p, events } = ctx;
    check(isResource(resource), 'INVALID_ACTION', 'Onbekende grondstof.');
    playDevCard(ctx, 'monopoly');
    const taken = s.players.map((other) => {
      if (other.id === p) return 0;
      const n = other.hand[resource];
      other.hand[resource] = 0;
      s.players[p]!.hand[resource] += n;
      return n;
    });
    events.push({ type: 'monopolyResolved', player: p, resource, taken });
  },

  bankTrade({ s, p, events }, { give, receive }) {
    requireTurn(s, p);
    requirePhase(s, 'main');
    check(isResource(give) && isResource(receive) && give !== receive, 'INVALID_TRADE', 'Ongeldige ruil.');
    const ratio = tradeRatio(s, p, give);
    const hand = s.players[p]!.hand;
    check(hand[give] >= ratio, 'INSUFFICIENT_RESOURCES', `Je hebt ${ratio} ${give} nodig.`);
    check(s.bank[receive] > 0, 'BANK_EMPTY', 'De bank heeft die grondstof niet meer.');
    hand[give] -= ratio;
    s.bank[give] += ratio;
    s.bank[receive]--;
    hand[receive]++;
    events.push({ type: 'bankTraded', player: p, give, giveCount: ratio, receive });
  },

  offerTrade({ s, p, events }, action) {
    requireTurn(s, p);
    requirePhase(s, 'main');
    const give = normalizeResources(action.give);
    const receive = normalizeResources(action.receive);
    check(give && receive, 'INVALID_TRADE', 'Ongeldig aanbod.');
    // Niets geven mag: dan is het een vraag ("ik wil een steen") en zeggen de anderen wat ze ervoor willen.
    check(totalResources(receive) > 0, 'INVALID_TRADE', 'Zeg welke kaarten je wilt hebben.');
    check(RESOURCES.every((r) => give[r] === 0 || receive[r] === 0), 'INVALID_TRADE', 'Dezelfde grondstof aan beide kanten.');
    check(hasResources(s.players[p]!.hand, give), 'INSUFFICIENT_RESOURCES', 'Die kaarten heb je niet.');

    const targets = action.to ?? s.players.map((pl) => pl.id).filter((id) => id !== p);
    check(
      Array.isArray(targets) && targets.length > 0 && targets.every((t) => isPlayerId(s, t) && t !== p),
      'INVALID_TRADE',
      'Ongeldige ontvangers.',
    );
    cancelOffer(s, events);
    const offer = {
      id: s.nextTradeOfferId++,
      from: p,
      give,
      receive,
      responses: s.players.map((pl) => (targets.includes(pl.id) ? ('pending' as const) : null)),
      counters: s.players.map(() => null),
    };
    s.tradeOffer = offer;
    s.tradeOffersThisTurn = (s.tradeOffersThisTurn ?? 0) + 1;
    events.push({ type: 'tradeOffered', offer: structuredClone(offer) });
  },

  respondTrade({ s, p, events }, { offerId, accept }) {
    requirePhase(s, 'main');
    const offer = s.tradeOffer;
    check(offer && offer.id === offerId, 'NO_TRADE_OFFER', 'Dit aanbod bestaat niet (meer).');
    check(offer.responses[p] !== null, 'INVALID_TRADE', 'Dit aanbod is niet aan jou gericht.');
    check(offer.responses[p] === 'pending', 'INVALID_TRADE', 'Je hebt al op dit aanbod gereageerd.');
    if (accept) {
      check(!isTradeRequest(offer), 'INVALID_TRADE', 'Zeg wat je ervoor wilt hebben, of wijs de vraag af.');
      check(hasResources(s.players[p]!.hand, offer.receive), 'INSUFFICIENT_RESOURCES', 'Je hebt de gevraagde kaarten niet.');
    }
    offer.responses[p] = accept ? 'accepted' : 'rejected';
    events.push({ type: 'tradeResponded', offerId, player: p, accept: Boolean(accept) });
  },

  counterTrade({ s, p, events }, action) {
    requirePhase(s, 'main');
    const offer = s.tradeOffer;
    check(offer && offer.id === action.offerId, 'NO_TRADE_OFFER', 'Dit aanbod bestaat niet (meer).');
    const response = offer.responses[p];
    check(response !== null && response !== undefined, 'INVALID_TRADE', 'Dit aanbod is niet aan jou gericht.');
    check(response === 'pending' || response === 'countered', 'INVALID_TRADE', 'Je hebt al op dit aanbod gereageerd.');
    const give = normalizeResources(action.give);
    const receive = normalizeResources(action.receive);
    check(give && receive, 'INVALID_TRADE', 'Ongeldig tegenbod.');
    check(totalResources(give) > 0 && totalResources(receive) > 0, 'INVALID_TRADE', 'Beide kanten moeten kaarten bevatten.');
    check(RESOURCES.every((r) => give[r] === 0 || receive[r] === 0), 'INVALID_TRADE', 'Dezelfde grondstof aan beide kanten.');
    check(hasResources(s.players[p]!.hand, give), 'INSUFFICIENT_RESOURCES', 'Die kaarten heb je niet.');
    offer.responses[p] = 'countered';
    offer.counters ??= s.players.map(() => null);
    offer.counters[p] = { give, receive };
    events.push({ type: 'tradeCountered', offerId: offer.id, player: p, give, receive });
  },

  confirmTrade({ s, p, events }, { offerId, partner }) {
    requireTurn(s, p);
    requirePhase(s, 'main');
    const offer = s.tradeOffer;
    check(offer && offer.id === offerId, 'NO_TRADE_OFFER', 'Dit aanbod bestaat niet (meer).');
    const response = isPlayerId(s, partner) ? offer.responses[partner] : null;
    const counter = response === 'countered' ? offer.counters?.[partner] : null;
    check(response === 'accepted' || counter, 'INVALID_TRADE', 'Deze speler heeft niet geaccepteerd.');
    // Bij een tegenbod gelden de voorwaarden van de ander (omgedraaid naar de aanbieder).
    const give = counter ? counter.receive : offer.give;
    const receive = counter ? counter.give : offer.receive;
    const mine = s.players[p]!.hand;
    const theirs = s.players[partner]!.hand;
    check(hasResources(mine, give), 'INSUFFICIENT_RESOURCES', 'Je hebt de aangeboden kaarten niet meer.');
    check(hasResources(theirs, receive), 'INSUFFICIENT_RESOURCES', 'De andere speler heeft de kaarten niet meer.');
    transferResources(mine, theirs, give);
    transferResources(theirs, mine, receive);
    s.tradeOffer = null;
    events.push({ type: 'tradeCompleted', offerId, from: p, partner, give, receive });
  },

  declineCounter({ s, p, events }, { offerId, partner }) {
    requireTurn(s, p);
    requirePhase(s, 'main');
    const offer = s.tradeOffer;
    check(offer && offer.id === offerId, 'NO_TRADE_OFFER', 'Dit aanbod bestaat niet (meer).');
    check(isPlayerId(s, partner) && offer.responses[partner] === 'countered', 'INVALID_TRADE', 'Deze speler heeft geen tegenbod gedaan.');
    // Het tegenbod vervalt; de ander kan weer op het oorspronkelijke voorstel reageren.
    offer.responses[partner] = 'pending';
    if (offer.counters) offer.counters[partner] = null;
    offer.declined ??= s.players.map(() => false);
    offer.declined[partner] = true;
    events.push({ type: 'counterDeclined', offerId, from: p, partner });
  },

  cancelTrade({ s, p, events }) {
    requireTurn(s, p);
    check(s.tradeOffer, 'NO_TRADE_OFFER', 'Er is geen open aanbod.');
    cancelOffer(s, events);
  },

  endTurn({ s, p, events }) {
    // In de bouwronde betekent "klaar": de volgende mag bouwen (of de beurt gaat door).
    if (s.phase === 'specialBuild') {
      requireBuildTurn(s, p);
      s.buildQueue = (s.buildQueue ?? []).slice(1);
      skipIdleBuilders(s);
      if (s.buildQueue.length === 0) finishTurn(s, events);
      return;
    }
    requireTurn(s, p);
    requirePhase(s, 'main');
    cancelOffer(s, events);
    if (s.config.buildPhase) {
      // De anderen mogen om de beurt bouwen, te beginnen bij de volgende speler.
      const n = s.config.playerCount;
      // Alleen wie nu iets kan bouwen (in de bouwronde verandert niemands hand, behalve door eigen bouwen).
      s.buildQueue = Array.from({ length: n - 1 }, (_, i) => (p + 1 + i) % n).filter((b) => canBuildSomething(s, b));
      if (s.buildQueue.length > 0) {
        s.phase = 'specialBuild';
        events.push({ type: 'buildPhase', player: p, builders: [...s.buildQueue] });
        return;
      }
    }
    finishTurn(s, events);
  },
};

// ---------------------------------------------------------------------------
// Hulpfuncties
// ---------------------------------------------------------------------------

function requireTurn(s: GameState, p: PlayerId) {
  check(s.currentPlayer === p, 'NOT_YOUR_TURN', 'Je bent niet aan de beurt.');
}

/** Bouwen mag in je eigen beurt (hoofdfase) of als je in de bouwronde aan de beurt bent. */
function requireBuildTurn(s: GameState, p: PlayerId) {
  if (s.phase === 'specialBuild') {
    check(s.buildQueue?.[0] === p, 'NOT_YOUR_TURN', 'Je bent in de bouwronde nog niet aan de beurt.');
    return;
  }
  requireTurn(s, p);
  requirePhase(s, 'main');
}

/** De beurt echt doorgeven aan de volgende speler. */
function finishTurn(s: GameState, events: GameEvent[]) {
  const p = s.currentPlayer;
  const next = (p + 1) % s.config.playerCount;
  events.push({ type: 'turnEnded', player: p, next });
  s.currentPlayer = next;
  s.turn++;
  s.phase = 'roll';
  s.hasRolled = false;
  s.dice = null;
  s.devCardPlayedThisTurn = false;
  s.tradeOffersThisTurn = 0;
  s.buildQueue = [];
}

/** Sla in de bouwronde wie toch niets kan bouwen over (dan hoeft niemand op "klaar" te wachten). */
function skipIdleBuilders(s: GameState) {
  const queue = s.buildQueue ?? [];
  while (queue.length > 0 && !canBuildSomething(s, queue[0]!)) queue.shift();
  s.buildQueue = queue;
}

function canBuildSomething(s: GameState, p: PlayerId): boolean {
  const me = s.players[p]!;
  const hand = me.hand;
  if (me.pieces.cities > 0 && hasResources(hand, COSTS.city) && s.vertices.some((b) => b?.owner === p && b.kind === 'settlement')) return true;
  if (s.devDeck.length > 0 && hasResources(hand, COSTS.devCard)) return true;
  if (me.pieces.roads > 0 && hasResources(hand, COSTS.road) && legalRoadEdges(s, p).length > 0) return true;
  if (me.pieces.settlements > 0 && hasResources(hand, COSTS.settlement)) {
    return s.vertices.some((b, v) => b === null && satisfiesDistanceRule(s, v) && hasOwnRoadAt(s, p, v));
  }
  return false;
}

function requirePhase(s: GameState, phase: GameState['phase']) {
  check(s.phase === phase, 'WRONG_PHASE', `Dit kan alleen in fase "${phase}" (nu: "${s.phase}").`);
}

function pay(s: GameState, p: PlayerId, cost: Partial<ResourceCount>) {
  const hand = s.players[p]!.hand;
  check(hasResources(hand, cost), 'INSUFFICIENT_RESOURCES', 'Je hebt niet genoeg grondstoffen.');
  transferResources(hand, s.bank, cost);
}

function advanceSetup(s: GameState) {
  s.setupIndex++;
  s.setupLastVertex = null;
  if (s.setupIndex < s.setupOrder.length) {
    s.currentPlayer = s.setupOrder[s.setupIndex]!;
    s.phase = 'setupSettlement';
  } else {
    s.currentPlayer = 0;
    s.turn = 1;
    s.phase = 'roll';
  }
}

function steal(s: GameState, thief: PlayerId, victim: PlayerId, events: GameEvent[]) {
  const hand = s.players[victim]!.hand;
  let pick = randomInt(s.rng, handSize(s, victim));
  let resource: Resource = RESOURCES[0];
  for (const r of RESOURCES) {
    if (pick < hand[r]) {
      resource = r;
      break;
    }
    pick -= hand[r];
  }
  subtractResources(hand, { [resource]: 1 });
  addResources(s.players[thief]!.hand, { [resource]: 1 });
  events.push({ type: 'stolen', thief, victim, resource });
  s.phase = s.hasRolled ? 'main' : 'roll';
}

function playDevCard({ s, p, events }: Ctx, type: DevCardType) {
  requireTurn(s, p);
  check(s.phase === 'roll' || s.phase === 'main', 'WRONG_PHASE', 'Je kunt nu geen ontwikkelingskaart spelen.');
  check(!s.devCardPlayedThisTurn, 'DEV_CARD_ALREADY_PLAYED', 'Je hebt deze beurt al een ontwikkelingskaart gespeeld.');
  check(canPlayDevCard(s, p, type), 'NO_DEV_CARD', 'Je hebt geen speelbare kaart van dit type.');
  const me = s.players[p]!;
  const index = me.devCards.findIndex((c) => c.type === type && c.boughtOnTurn < s.turn);
  me.devCards.splice(index, 1);
  me.playedDevCards.push(type);
  s.devCardPlayedThisTurn = true;
  events.push({ type: 'devCardPlayed', player: p, card: type });
}

function cancelOffer(s: GameState, events: GameEvent[]) {
  if (!s.tradeOffer) return;
  events.push({ type: 'tradeCancelled', offerId: s.tradeOffer.id });
  s.tradeOffer = null;
}

function updateLongestRoad(s: GameState, events: GameEvent[]) {
  const lengths = s.players.map((pl) => longestRoadLength(s, pl.id));
  const holder = resolveLongestRoad(lengths, s.longestRoadHolder);
  if (holder !== s.longestRoadHolder) {
    s.longestRoadHolder = holder;
    events.push({ type: 'longestRoadChanged', player: holder, length: holder === null ? 0 : lengths[holder]! });
  }
}

/** Een speler wint zodra hij/zij in de eigen beurt het puntendoel haalt. */
function checkVictory({ s, events }: Ctx) {
  if (s.turn === 0 || s.phase === 'gameOver') return;
  const points = totalPoints(s, s.currentPlayer);
  if (points >= s.config.victoryPointsToWin) {
    s.phase = 'gameOver';
    s.winner = s.currentPlayer;
    s.tradeOffer = null;
    events.push({ type: 'gameWon', player: s.currentPlayer, points });
  }
}
