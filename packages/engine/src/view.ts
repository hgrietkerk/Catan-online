import { totalResources } from './resources.js';
import { hiddenPoints, knightsPlayed, longestRoadLength, publicPoints, tradeRatio } from './rules.js';
import { RESOURCES } from './types.js';
import type {
  BoardLayout,
  Building,
  DevCard,
  DevCardType,
  GameConfig,
  GameEvent,
  GameState,
  HexId,
  Phase,
  PlayerId,
  ResourceCount,
  TradeOffer,
  VertexId,
} from './types.js';

/** Wat iedereen van een speler kan zien. */
export interface PublicPlayerView {
  id: PlayerId;
  resourceCount: number;
  devCardCount: number;
  playedDevCards: DevCardType[];
  knightsPlayed: number;
  pieces: { roads: number; settlements: number; cities: number };
  publicPoints: number;
  longestRoadLength: number;
  /** Alle punten inclusief verborgen kaarten; alleen ingevuld als het spel voorbij is. */
  finalPoints: number | null;
}

/** Wat alleen de speler zelf van zichzelf ziet. */
export interface PrivatePlayerView {
  id: PlayerId;
  hand: ResourceCount;
  devCards: DevCard[];
  /** Inclusief verborgen overwinningspuntkaarten. */
  totalPoints: number;
  /** Beste bankratio per grondstof (4, 3 of 2). */
  tradeRatios: ResourceCount;
}

/**
 * Gefilterde spelstatus voor één speler of een toeschouwer (`viewer = null`).
 * Bevat nooit: handen of ontwikkelingskaarten van anderen, de volgorde van de
 * kaartenstapel of de RNG-toestand.
 */
export interface PlayerView {
  viewer: PlayerId | null;
  config: GameConfig;
  board: BoardLayout;
  robber: HexId;
  vertices: (Building | null)[];
  edges: (PlayerId | null)[];
  bank: ResourceCount;
  devDeckCount: number;
  phase: Phase;
  currentPlayer: PlayerId;
  turn: number;
  setupLastVertex: VertexId | null;
  dice: [number, number] | null;
  hasRolled: boolean;
  devCardPlayedThisTurn: boolean;
  pendingDiscards: number[];
  roadBuildingRemaining: number;
  tradeOffer: TradeOffer | null;
  /** Bouwronde: wie er nog mag bouwen (de eerste is aan de beurt). */
  buildQueue: PlayerId[];
  longestRoadHolder: PlayerId | null;
  largestArmyHolder: PlayerId | null;
  winner: PlayerId | null;
  version: number;
  players: PublicPlayerView[];
  me: PrivatePlayerView | null;
}

export function viewFor(s: GameState, viewer: PlayerId | null): PlayerView {
  const me = viewer === null ? null : s.players[viewer];
  return structuredClone({
    viewer,
    config: s.config,
    board: s.board,
    robber: s.robber,
    vertices: s.vertices,
    edges: s.edges,
    bank: s.bank,
    devDeckCount: s.devDeck.length,
    phase: s.phase,
    currentPlayer: s.currentPlayer,
    turn: s.turn,
    setupLastVertex: s.setupLastVertex,
    dice: s.dice,
    hasRolled: s.hasRolled,
    devCardPlayedThisTurn: s.devCardPlayedThisTurn,
    pendingDiscards: s.pendingDiscards,
    roadBuildingRemaining: s.roadBuildingRemaining,
    tradeOffer: s.tradeOffer,
    buildQueue: s.buildQueue ?? [],
    longestRoadHolder: s.longestRoadHolder,
    largestArmyHolder: s.largestArmyHolder,
    winner: s.winner,
    version: s.version,
    players: s.players.map((pl) => ({
      id: pl.id,
      resourceCount: totalResources(pl.hand),
      devCardCount: pl.devCards.length,
      playedDevCards: pl.playedDevCards,
      knightsPlayed: knightsPlayed(s, pl.id),
      pieces: pl.pieces,
      publicPoints: publicPoints(s, pl.id),
      longestRoadLength: longestRoadLength(s, pl.id),
      finalPoints: s.phase === 'gameOver' ? publicPoints(s, pl.id) + hiddenPoints(s, pl.id) : null,
    })),
    me: me
      ? {
          id: me.id,
          hand: me.hand,
          devCards: me.devCards,
          totalPoints: publicPoints(s, me.id) + hiddenPoints(s, me.id),
          tradeRatios: Object.fromEntries(RESOURCES.map((r) => [r, tradeRatio(s, me.id, r)])) as ResourceCount,
        }
      : null,
  });
}

/** Filtert privé-informatie uit events voor een bepaalde kijker. */
export function eventsFor(events: GameEvent[], viewer: PlayerId | null): GameEvent[] {
  return events.map((e) => {
    if (e.type === 'stolen' && viewer !== e.thief && viewer !== e.victim) return { ...e, resource: null };
    if (e.type === 'devCardBought' && viewer !== e.player) return { ...e, card: null };
    return e;
  });
}

