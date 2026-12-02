/**
 * Pure hulpfuncties voor regelcontroles. Ze worden gedeeld door `applyAction`
 * (validatie) en `legalActions` (opties tonen), zodat beide altijd overeenkomen.
 */
import { graphForBoard, otherVertex, STANDARD_GRAPH, type BoardGraph } from './board/graph.js';
import { emptyResources } from './resources.js';
import {
  RESOURCES,
  TERRAIN_RESOURCE,
  type DevCardType,
  type EdgeId,
  type GameState,
  type HexId,
  type PlayerId,
  type Resource,
  type ResourceCount,
  type VertexId,
} from './types.js';

export const LONGEST_ROAD_MINIMUM = 5;
export const LARGEST_ARMY_MINIMUM = 3;
export const SPECIAL_CARD_POINTS = 2;

/** Alle spellen gebruiken nu het basisbord; later kan dit afhangen van de configuratie. */
export function getGraph(state?: Pick<GameState, 'board'>): BoardGraph {
  return state ? graphForBoard(state.board) : STANDARD_GRAPH;
}

export const isVertexId = (s: GameState, v: unknown): v is VertexId =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < s.vertices.length;
export const isEdgeId = (s: GameState, e: unknown): e is EdgeId =>
  Number.isInteger(e) && (e as number) >= 0 && (e as number) < s.edges.length;
export const isHexId = (s: GameState, h: unknown): h is HexId =>
  Number.isInteger(h) && (h as number) >= 0 && (h as number) < s.board.hexes.length;
export const isPlayerId = (s: GameState, p: unknown): p is PlayerId =>
  Number.isInteger(p) && (p as number) >= 0 && (p as number) < s.players.length;

// ---------------------------------------------------------------------------
// Plaatsing
// ---------------------------------------------------------------------------

/** Afstandsregel: geen gebouw op dit hoekpunt of een aangrenzend hoekpunt. */
export function satisfiesDistanceRule(s: GameState, v: VertexId): boolean {
  const g = getGraph(s);
  return s.vertices[v] === null && g.vertices[v]!.neighbors.every((n) => s.vertices[n] === null);
}

export function hasOwnRoadAt(s: GameState, p: PlayerId, v: VertexId): boolean {
  return getGraph(s).vertices[v]!.edges.some((e) => s.edges[e] === p);
}

/** Dorp bouwen na de opbouw: vrij, afstandsregel, en aangesloten op een eigen weg. */
export function canPlaceSettlement(s: GameState, p: PlayerId, v: VertexId): boolean {
  return satisfiesDistanceRule(s, v) && hasOwnRoadAt(s, p, v);
}

/**
 * Weg bouwen: rand vrij en aangesloten op een eigen gebouw, of op een eigen weg
 * via een hoekpunt waar géén gebouw van een tegenstander staat.
 */
export function canPlaceRoad(s: GameState, p: PlayerId, e: EdgeId): boolean {
  if (s.edges[e] !== null) return false;
  const g = getGraph(s);
  return g.edges[e]!.vertices.some((v) => {
    const building = s.vertices[v];
    if (building) return building.owner === p;
    return g.vertices[v]!.edges.some((other) => other !== e && s.edges[other] === p);
  });
}

export function legalRoadEdges(s: GameState, p: PlayerId): EdgeId[] {
  const result: EdgeId[] = [];
  for (let e = 0; e < s.edges.length; e++) if (canPlaceRoad(s, p, e)) result.push(e);
  return result;
}

export function legalSettlementVertices(s: GameState, p: PlayerId, setup: boolean): VertexId[] {
  const result: VertexId[] = [];
  for (let v = 0; v < s.vertices.length; v++) {
    if (setup ? satisfiesDistanceRule(s, v) : canPlaceSettlement(s, p, v)) result.push(v);
  }
  return result;
}

export function legalSetupRoadEdges(s: GameState): EdgeId[] {
  if (s.setupLastVertex === null) return [];
  return getGraph(s).vertices[s.setupLastVertex]!.edges.filter((e) => s.edges[e] === null);
}

// ---------------------------------------------------------------------------
// Productie
// ---------------------------------------------------------------------------

/**
 * Berekent de opbrengst per speler voor een worp. Heeft de bank van een
 * grondstof niet genoeg voor iedereen, dan krijgt niemand die grondstof —
 * behalve als maar één speler recht heeft: die krijgt wat er nog is.
 */
export function computeProduction(s: GameState, roll: number): ResourceCount[] {
  const g = getGraph(s);
  const owed = s.players.map(() => emptyResources());
  s.board.hexes.forEach((tile, hex) => {
    const resource = TERRAIN_RESOURCE[tile.terrain];
    if (tile.number !== roll || hex === s.robber || resource === null) return;
    for (const v of g.hexes[hex]!.vertices) {
      const b = s.vertices[v];
      if (b) owed[b.owner]![resource] += b.kind === 'city' ? 2 : 1;
    }
  });

  for (const r of RESOURCES) {
    const total = owed.reduce((sum, o) => sum + o[r], 0);
    if (total <= s.bank[r]) continue;
    const recipients = owed.filter((o) => o[r] > 0);
    if (recipients.length === 1) recipients[0]![r] = s.bank[r];
    else for (const o of owed) o[r] = 0;
  }
  return owed;
}

/** Grondstoffen voor het tweede opbouwdorp: 1 per aangrenzende landtegel. */
export function setupResourcesFor(s: GameState, v: VertexId): ResourceCount {
  const result = emptyResources();
  for (const hex of getGraph(s).vertices[v]!.hexes) {
    const resource = TERRAIN_RESOURCE[s.board.hexes[hex]!.terrain];
    if (resource && result[resource] < s.bank[resource]) result[resource]++;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Rover
// ---------------------------------------------------------------------------

/** Onder deze grens (zichtbare punten) is een speler beschermd bij de vriendelijke rover. */
export const FRIENDLY_ROBBER_POINTS = 3;

/**
 * Mag speler `p` de rover naar `hex` zetten? Altijd een andere tegel dan nu.
 * Met de huisregel "vriendelijke rover" niet naast een tegenstander met
 * minder dan 3 zichtbare punten; de woestijn mag altijd, en als er geen
 * enkele toegestane tegel is, mag alles.
 */
export function canMoveRobberTo(s: GameState, hex: HexId, p: PlayerId): boolean {
  if (hex === s.robber) return false;
  if (!s.config.friendlyRobber) return true;
  const allowed = (h: HexId) => h !== s.robber && (s.board.hexes[h]!.terrain === 'desert' || !protectsSomeone(s, h, p));
  if (allowed(hex)) return true;
  return !s.board.hexes.some((_, h) => allowed(h));
}

function protectsSomeone(s: GameState, hex: HexId, p: PlayerId): boolean {
  return getGraph(s).hexes[hex]!.vertices.some((v) => {
    const b = s.vertices[v];
    return b !== null && b.owner !== p && publicPoints(s, b.owner) < FRIENDLY_ROBBER_POINTS;
  });
}

/** Tegenstanders met een gebouw aan `hex` die minstens één kaart hebben. */
export function stealCandidates(s: GameState, hex: HexId, thief: PlayerId): PlayerId[] {
  const owners = new Set<PlayerId>();
  for (const v of getGraph(s).hexes[hex]!.vertices) {
    const b = s.vertices[v];
    if (b && b.owner !== thief && handSize(s, b.owner) > 0) owners.add(b.owner);
  }
  return [...owners].sort((a, b) => a - b);
}

export function handSize(s: GameState, p: PlayerId): number {
  const hand = s.players[p]!.hand;
  return RESOURCES.reduce((sum, r) => sum + hand[r], 0);
}

// ---------------------------------------------------------------------------
// Handel
// ---------------------------------------------------------------------------

/** Beste bankratio voor een grondstof: 2 (eigen haven), 3 (algemene haven) of 4. */
export function tradeRatio(s: GameState, p: PlayerId, resource: Resource): number {
  const g = getGraph(s);
  let ratio = 4;
  for (const port of s.board.ports) {
    const owned = g.edges[port.edge]!.vertices.some((v) => s.vertices[v]?.owner === p);
    if (!owned) continue;
    if (port.type === resource) return 2;
    if (port.type === 'generic') ratio = 3;
  }
  return ratio;
}

// ---------------------------------------------------------------------------
// Ontwikkelingskaarten
// ---------------------------------------------------------------------------

export function canPlayDevCard(s: GameState, p: PlayerId, type: DevCardType): boolean {
  if (type === 'victoryPoint') return false; // telt automatisch mee
  if (s.currentPlayer !== p || s.devCardPlayedThisTurn) return false;
  if (s.phase !== 'roll' && s.phase !== 'main') return false;
  return s.players[p]!.devCards.some((c) => c.type === type && c.boughtOnTurn < s.turn);
}

export function knightsPlayed(s: GameState, p: PlayerId): number {
  return s.players[p]!.playedDevCards.filter((c) => c === 'knight').length;
}

// ---------------------------------------------------------------------------
// Langste handelsroute
// ---------------------------------------------------------------------------

/**
 * Lengte van de langste aaneengesloten route van speler `p`: het langste pad
 * dat elke weg hooguit één keer gebruikt. Een hoekpunt met een gebouw van een
 * tegenstander onderbreekt de route (je kunt er wel naartoe, niet doorheen).
 */
export function longestRoadLength(s: GameState, p: PlayerId): number {
  const g = getGraph(s);
  const used = new Set<EdgeId>();
  let best = 0;

  const blocked = (v: VertexId) => {
    const b = s.vertices[v];
    return b !== null && b.owner !== p;
  };

  const dfs = (v: VertexId, length: number) => {
    if (length > best) best = length;
    if (length > 0 && blocked(v)) return;
    for (const e of g.vertices[v]!.edges) {
      if (s.edges[e] !== p || used.has(e)) continue;
      used.add(e);
      dfs(otherVertex(g, e, v), length + 1);
      used.delete(e);
    }
  };

  for (let e = 0; e < s.edges.length; e++) {
    if (s.edges[e] !== p) continue;
    for (const v of g.edges[e]!.vertices) dfs(v, 0);
  }
  return best;
}

/**
 * Bepaalt de nieuwe houder van "langste handelsroute":
 * - de huidige houder houdt de kaart zolang niemand een strikt langere route heeft;
 * - anders krijgt de enige speler met de (strikt) langste route ≥ 5 de kaart;
 * - bij een gelijkspel zonder de houder, of als niemand ≥ 5 heeft, ligt de kaart opzij.
 */
export function resolveLongestRoad(lengths: number[], holder: PlayerId | null): PlayerId | null {
  const max = Math.max(...lengths);
  if (max < LONGEST_ROAD_MINIMUM) return null;
  if (holder !== null && lengths[holder] === max) return holder;
  const leaders = lengths.flatMap((len, p) => (len === max ? [p] : []));
  return leaders.length === 1 ? leaders[0]! : null;
}

// ---------------------------------------------------------------------------
// Punten
// ---------------------------------------------------------------------------

/** Punten die iedereen kan zien (zonder verborgen overwinningspuntkaarten). */
export function publicPoints(s: GameState, p: PlayerId): number {
  let points = 0;
  for (const b of s.vertices) if (b?.owner === p) points += b.kind === 'city' ? 2 : 1;
  if (s.longestRoadHolder === p) points += SPECIAL_CARD_POINTS;
  if (s.largestArmyHolder === p) points += SPECIAL_CARD_POINTS;
  return points;
}

export function hiddenPoints(s: GameState, p: PlayerId): number {
  return s.players[p]!.devCards.filter((c) => c.type === 'victoryPoint').length;
}

export function totalPoints(s: GameState, p: PlayerId): number {
  return publicPoints(s, p) + hiddenPoints(s, p);
}

