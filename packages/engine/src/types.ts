import type { RngState } from './rng.js';

// ---------------------------------------------------------------------------
// Basistypes
// ---------------------------------------------------------------------------

export const RESOURCES = ['wood', 'brick', 'wool', 'grain', 'ore'] as const;
export type Resource = (typeof RESOURCES)[number];
export type ResourceCount = Record<Resource, number>;

export type Terrain = 'forest' | 'hills' | 'pasture' | 'fields' | 'mountains' | 'desert';

export const TERRAIN_RESOURCE: Record<Terrain, Resource | null> = {
  forest: 'wood',
  hills: 'brick',
  pasture: 'wool',
  fields: 'grain',
  mountains: 'ore',
  desert: null,
};

export type PortType = Resource | 'generic';

export type DevCardType = 'knight' | 'victoryPoint' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly';

/** Index van een speler: 0 .. playerCount-1 (ook de beurtvolgorde). */
export type PlayerId = number;
/** Index in `BoardGraph.hexes`. */
export type HexId = number;
/** Index in `BoardGraph.vertices` (hoekpunt: plek voor dorp/stad). */
export type VertexId = number;
/** Index in `BoardGraph.edges` (rand: plek voor een weg). */
export type EdgeId = number;

// ---------------------------------------------------------------------------
// Bord
// ---------------------------------------------------------------------------

export interface HexTile {
  terrain: Terrain;
  /** Nummerfiche 2-12 (nooit 7); `null` voor de woestijn. */
  number: number | null;
}

export interface Port {
  /** De kustrand waaraan de haven ligt; beide hoekpunten geven toegang. */
  edge: EdgeId;
  type: PortType;
}

export interface BoardLayout {
  hexes: HexTile[];
  ports: Port[];
}

// ---------------------------------------------------------------------------
// Spelstatus
// ---------------------------------------------------------------------------

export interface Building {
  owner: PlayerId;
  kind: 'settlement' | 'city';
}

export interface DevCard {
  type: DevCardType;
  /** Beurtnummer waarin de kaart gekocht is (mag die beurt niet gespeeld worden). */
  boughtOnTurn: number;
}

export interface PlayerState {
  id: PlayerId;
  hand: ResourceCount;
  devCards: DevCard[];
  /** Gespeelde (open) ontwikkelingskaarten, in volgorde. */
  playedDevCards: DevCardType[];
  /** Resterende stukken in de voorraad. */
  pieces: { roads: number; settlements: number; cities: number };
}

export type Phase =
  | 'setupSettlement'
  | 'setupRoad'
  | 'roll'
  | 'discard'
  | 'moveRobber'
  | 'steal'
  | 'main'
  | 'roadBuilding'
  /** Bouwronde (5–6 spelers): na een beurt mogen de anderen om de beurt bouwen. */
  | 'specialBuild'
  | 'gameOver';

export type TradeResponse = 'pending' | 'accepted' | 'rejected' | 'countered';

/** Ruilvoorwaarden, gezien vanuit wie ze voorstelt: wat die geeft en wat die ervoor wil. */
export interface TradeTerms {
  give: ResourceCount;
  receive: ResourceCount;
}

export interface TradeOffer {
  id: number;
  from: PlayerId;
  /** Wat de aanbieder geeft. Leeg bij een vraag ("ik wil een steen", zie `isTradeRequest`). */
  give: ResourceCount;
  /** Wat de aanbieder ervoor terug wil. */
  receive: ResourceCount;
  /** Per speler: reactie, of `null` als het aanbod niet aan die speler gericht is. */
  responses: (TradeResponse | null)[];
  /**
   * Per speler: tegenbod (bij reactie `countered`), gezien vanuit die speler:
   * wat hij/zij geeft en wat hij/zij ervoor wil. Ontbreekt in oudere opgeslagen spellen.
   */
  counters?: (TradeTerms | null)[];
  /**
   * Per speler: de aanbieder wees een tegenbod van deze speler af (`declineCounter`). Diens antwoord staat dan weer
   * open: het oorspronkelijke voorstel geldt nog. Ontbreekt als er niets is afgewezen.
   */
  declined?: boolean[];
}

export interface GameConfig {
  playerCount: number;
  victoryPointsToWin: number;
  /** Wie bij een 7 méér dan dit aantal kaarten heeft, legt de helft af. */
  discardLimit: number;
  /** Bouwronde na elke beurt (standaard aan bij 5–6 spelers). */
  buildPhase?: boolean;
  /** Kaarten per grondstof in de bank (19; 24 bij 5–6 spelers). */
  cardsPerResource?: number;
}

export interface GameState {
  config: GameConfig;
  board: BoardLayout;
  robber: HexId;
  /** Per hoekpunt: gebouw of `null`. */
  vertices: (Building | null)[];
  /** Per rand: eigenaar van de weg of `null`. */
  edges: (PlayerId | null)[];
  players: PlayerState[];
  bank: ResourceCount;
  /** Geheim: de (geschudde) stapel ontwikkelingskaarten; trekken gebeurt van achteren. */
  devDeck: DevCardType[];

  phase: Phase;
  currentPlayer: PlayerId;
  /** 0 tijdens de opbouw, daarna 1, 2, 3, ... */
  turn: number;
  /** Volgorde van de opbouwronde (slangvolgorde) en de positie daarin. */
  setupOrder: PlayerId[];
  setupIndex: number;
  /** Het zojuist geplaatste opbouwdorp (de opbouwweg moet hierop aansluiten). */
  setupLastVertex: VertexId | null;

  dice: [number, number] | null;
  hasRolled: boolean;
  devCardPlayedThisTurn: boolean;
  /** Per speler: hoeveel kaarten nog afgelegd moeten worden (fase `discard`). */
  pendingDiscards: number[];
  /** Resterende gratis wegen in fase `roadBuilding`. */
  roadBuildingRemaining: number;

  tradeOffer: TradeOffer | null;
  nextTradeOfferId: number;
  /** Aantal ruilaanbiedingen van de actieve speler deze beurt (bots doen er hooguit één). */
  tradeOffersThisTurn?: number;
  /** Bouwronde: wie er nog mag bouwen, in volgorde (de eerste is aan de beurt). */
  buildQueue?: PlayerId[];

  longestRoadHolder: PlayerId | null;
  largestArmyHolder: PlayerId | null;
  winner: PlayerId | null;

  /** Geheim: toestand van de pseudo-random generator. */
  rng: RngState;
  /** Wordt bij elke geaccepteerde actie met 1 verhoogd. */
  version: number;
}

// ---------------------------------------------------------------------------
// Acties (intenties van spelers)
// ---------------------------------------------------------------------------

export type Action =
  | { type: 'placeSettlement'; vertex: VertexId }
  | { type: 'placeRoad'; edge: EdgeId }
  | { type: 'buildCity'; vertex: VertexId }
  | { type: 'rollDice' }
  | { type: 'discard'; resources: Partial<ResourceCount> }
  | { type: 'moveRobber'; hex: HexId }
  | { type: 'steal'; victim: PlayerId }
  | { type: 'buyDevCard' }
  | { type: 'playKnight' }
  | { type: 'playRoadBuilding' }
  | { type: 'playYearOfPlenty'; resources: [Resource, Resource] }
  | { type: 'playMonopoly'; resource: Resource }
  | { type: 'bankTrade'; give: Resource; receive: Resource }
  | {
      type: 'offerTrade';
      give: Partial<ResourceCount>;
      receive: Partial<ResourceCount>;
      /** Standaard: alle andere spelers. */
      to?: PlayerId[];
    }
  | { type: 'respondTrade'; offerId: number; accept: boolean }
  /** Een ontvanger stelt andere voorwaarden voor: wat hij/zij zelf geeft en ervoor wil. */
  | { type: 'counterTrade'; offerId: number; give: Partial<ResourceCount>; receive: Partial<ResourceCount> }
  | { type: 'confirmTrade'; offerId: number; partner: PlayerId }
  /** De aanbieder zegt nee tegen het tegenbod van `partner`; het eigen voorstel blijft staan. */
  | { type: 'declineCounter'; offerId: number; partner: PlayerId }
  | { type: 'cancelTrade' }
  | { type: 'endTurn' };

export type ActionType = Action['type'];

// ---------------------------------------------------------------------------
// Events (wat er gebeurd is; voor logboek en animaties)
// ---------------------------------------------------------------------------

export type GameEvent =
  | { type: 'settlementPlaced'; player: PlayerId; vertex: VertexId }
  | { type: 'roadPlaced'; player: PlayerId; edge: EdgeId }
  | { type: 'cityBuilt'; player: PlayerId; vertex: VertexId }
  | { type: 'setupResources'; player: PlayerId; resources: ResourceCount }
  | { type: 'diceRolled'; player: PlayerId; dice: [number, number] }
  | { type: 'resourcesProduced'; roll: number; gains: ResourceCount[] }
  | { type: 'discarded'; player: PlayerId; resources: ResourceCount }
  | { type: 'robberMoved'; player: PlayerId; hex: HexId }
  /** `resource` is privé: alleen zichtbaar voor dief en slachtoffer (zie `eventsFor`). */
  | { type: 'stolen'; thief: PlayerId; victim: PlayerId; resource: Resource | null }
  /** `card` is privé: alleen zichtbaar voor de koper. */
  | { type: 'devCardBought'; player: PlayerId; card: DevCardType | null }
  | { type: 'devCardPlayed'; player: PlayerId; card: DevCardType }
  | { type: 'monopolyResolved'; player: PlayerId; resource: Resource; taken: number[] }
  | { type: 'yearOfPlentyResolved'; player: PlayerId; resources: [Resource, Resource] }
  | { type: 'bankTraded'; player: PlayerId; give: Resource; giveCount: number; receive: Resource }
  | { type: 'tradeOffered'; offer: TradeOffer }
  | { type: 'tradeResponded'; offerId: number; player: PlayerId; accept: boolean }
  /** `give`/`receive` vanuit de speler die het tegenbod doet. */
  | { type: 'tradeCountered'; offerId: number; player: PlayerId; give: ResourceCount; receive: ResourceCount }
  | { type: 'tradeCompleted'; offerId: number; from: PlayerId; partner: PlayerId; give: ResourceCount; receive: ResourceCount }
  /** De aanbieder (`from`) wees het tegenbod van `partner` af; diens antwoord staat weer open. */
  | { type: 'counterDeclined'; offerId: number; from: PlayerId; partner: PlayerId }
  | { type: 'tradeCancelled'; offerId: number }
  | { type: 'longestRoadChanged'; player: PlayerId | null; length: number }
  | { type: 'largestArmyChanged'; player: PlayerId | null; knights: number }
  | { type: 'turnEnded'; player: PlayerId; next: PlayerId }
  /** Na de beurt van `player` mogen `builders` (in volgorde) nog bouwen. */
  | { type: 'buildPhase'; player: PlayerId; builders: PlayerId[] }
  | { type: 'gameWon'; player: PlayerId; points: number };

// ---------------------------------------------------------------------------
// Resultaat van een actie
// ---------------------------------------------------------------------------

export type ErrorCode =
  | 'GAME_OVER'
  | 'INVALID_PLAYER'
  | 'INVALID_ACTION'
  | 'NOT_YOUR_TURN'
  | 'WRONG_PHASE'
  | 'INVALID_LOCATION'
  | 'OCCUPIED'
  | 'DISTANCE_RULE'
  | 'NOT_CONNECTED'
  | 'NO_PIECES_LEFT'
  | 'INSUFFICIENT_RESOURCES'
  | 'BANK_EMPTY'
  | 'NO_DEV_CARD'
  | 'DEV_CARD_ALREADY_PLAYED'
  | 'INVALID_TRADE'
  | 'NO_TRADE_OFFER'
  | 'INVALID_DISCARD'
  | 'INVALID_ROBBER_MOVE'
  | 'INVALID_VICTIM';

export interface RuleError {
  code: ErrorCode;
  message: string;
}

export type ActionResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: RuleError };
