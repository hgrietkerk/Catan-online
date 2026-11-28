/**
 * Eenvoudige, heuristische bot. Speelt redelijk (bouwt op goede plekken, spaart
 * voor steden, handelt met de bank, zet de rover bij de leider) en gebruikt
 * alleen informatie die een speler aan tafel ook heeft: de eigen hand en het
 * open bord. Bedoeld als tegenstander en als invaller voor afwezige spelers.
 */
import { otherVertex } from '../board/graph.js';
import { legalActions, mustDiscard } from '../legal.js';
import { COSTS, emptyResources } from '../resources.js';
import {
  getGraph,
  knightsPlayed,
  LARGEST_ARMY_MINIMUM,
  publicPoints,
  satisfiesDistanceRule,
  tradeRatio,
} from '../rules.js';
import {
  RESOURCES,
  TERRAIN_RESOURCE,
  type Action,
  type EdgeId,
  type GameState,
  type HexId,
  type PlayerId,
  type Resource,
  type ResourceCount,
  type VertexId,
} from '../types.js';
import type { Random } from './random.js';

type Goal = 'city' | 'settlement' | 'devCard' | 'road';

const pips = (n: number | null) => (n === null ? 0 : 6 - Math.abs(7 - n));

/** Kies de actie van speler `p`, of `null` als die nu niets hoeft te doen. */
export function chooseBotAction(s: GameState, p: PlayerId, random: Random): Action | null {
  const toDiscard = mustDiscard(s, p);
  if (toDiscard > 0) return { type: 'discard', resources: chooseDiscard(s, p, toDiscard) };

  const legal = legalActions(s, p);
  if (legal.length === 0) return null;
  const of = <T extends Action['type']>(type: T) => legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);

  // Buiten de eigen beurt: alleen reageren op een ruilaanbod.
  if (s.currentPlayer !== p) return respondToTrade(s, p, legal);

  switch (s.phase) {
    case 'setupSettlement':
      return best(of('placeSettlement'), (a) => vertexValue(s, a.vertex, p), random);
    case 'setupRoad':
    case 'roadBuilding':
      return best(of('placeRoad'), (a) => roadValue(s, a.edge, p), random);
    case 'roll': {
      const knight = of('playKnight')[0];
      if (knight && (robberHurtsMe(s, p) || knightWinsArmy(s, p))) return knight;
      return { type: 'rollDice' };
    }
    case 'moveRobber':
      return best(of('moveRobber'), (a) => robberValue(s, a.hex, p), random);
    case 'steal':
      return best(of('steal'), (a) => publicPoints(s, a.victim) * 10 + totalCards(s, a.victim), random);
    case 'main':
      return mainPhase(s, p, legal, random);
    default:
      return legal[0]!;
  }
}

// ---------------------------------------------------------------------------

function mainPhase(s: GameState, p: PlayerId, legal: Action[], random: Random): Action {
  const of = <T extends Action['type']>(type: T) => legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);
  if (s.tradeOffer?.from === p) return { type: 'cancelTrade' };

  const city = best(of('buildCity'), (a) => vertexValue(s, a.vertex, p), random);
  if (city) return city;
  const settlement = best(of('placeSettlement'), (a) => vertexValue(s, a.vertex, p), random);
  if (settlement) return settlement;

  const goal = chooseGoal(s, p);
  const roads = of('placeRoad').filter((a) => roadValue(s, a.edge, p) > 0);
  if (goal === 'road' && roads.length > 0) return best(roads, (a) => roadValue(s, a.edge, p), random)!;

  // Ontwikkelingskaarten spelen
  if (of('playKnight').length && (robberHurtsMe(s, p) || knightWinsArmy(s, p))) return { type: 'playKnight' };
  if (of('playRoadBuilding').length && roads.length > 0) return { type: 'playRoadBuilding' };
  const missing = missingFor(s, p, goal);
  const plenty = of('playYearOfPlenty');
  if (plenty.length) {
    // Twee kaarten die het meest ontbreken (in de volgorde die legalActions gebruikt).
    const wanted = RESOURCES.flatMap((r) => Array<Resource>(Math.min(2, missing[r])).fill(r))
      .sort((a, b) => missing[b] - missing[a])
      .slice(0, 2)
      .sort((a, b) => RESOURCES.indexOf(a) - RESOURCES.indexOf(b));
    if (wanted.length > 0) {
      const match =
        plenty.find((x) => x.resources[0] === wanted[0] && x.resources[1] === (wanted[1] ?? wanted[0])) ??
        plenty.find((x) => x.resources.includes(wanted[0]!));
      if (match) return match;
    }
  }
  if (of('playMonopoly').length) {
    const need = RESOURCES.filter((r) => missing[r] > 0).sort((x, y) => missing[y] - missing[x]);
    if (need[0]) return { type: 'playMonopoly', resource: need[0] };
  }

  // Kopen als het doel niet te bouwen is
  if (of('buyDevCard').length && (goal === 'devCard' || goal === 'road')) return { type: 'buyDevCard' };

  const trade = bankTradeFor(s, p, goal, legal);
  if (trade) return trade;

  if (of('buyDevCard').length && totalCards(s, p) > s.config.discardLimit) return { type: 'buyDevCard' };
  if (roads.length > 0 && totalCards(s, p) > s.config.discardLimit) return best(roads, (a) => roadValue(s, a.edge, p), random)!;

  return { type: 'endTurn' };
}

/** Waar spaart de bot voor? */
function chooseGoal(s: GameState, p: PlayerId): Goal {
  const me = s.players[p]!;
  const hasSettlement = s.vertices.some((b) => b?.owner === p && b.kind === 'settlement');
  const hasSpot = me.pieces.settlements > 0 && reachableSpots(s, p).length > 0;
  const hand = me.hand;
  // Wie al dicht bij een stad zit, spaart daarvoor; anders eerst uitbreiden.
  if (hasSettlement && me.pieces.cities > 0 && hand.ore >= 2 && hand.grain >= 1) return 'city';
  if (hasSpot && s.vertices.some((v, id) => v === null && satisfiesDistanceRule(s, id) && touchesOwnRoad(s, p, id))) return 'settlement';
  if (hasSpot) return 'road';
  if (hasSettlement && me.pieces.cities > 0) return 'city';
  return s.devDeck.length > 0 ? 'devCard' : 'road';
}

function missingFor(s: GameState, p: PlayerId, goal: Goal): ResourceCount {
  const cost = goal === 'devCard' ? COSTS.devCard : COSTS[goal];
  const hand = s.players[p]!.hand;
  const missing = emptyResources();
  for (const r of RESOURCES) missing[r] = Math.max(0, ((cost as Partial<ResourceCount>)[r] ?? 0) - hand[r]);
  return missing;
}

/** Ruil overschot met de bank voor wat ontbreekt voor het doel. */
function bankTradeFor(s: GameState, p: PlayerId, goal: Goal, legal: Action[]): Action | null {
  const missing = missingFor(s, p, goal);
  const want = RESOURCES.filter((r) => missing[r] > 0 && s.bank[r] > 0).sort((a, b) => missing[b] - missing[a]);
  if (want.length === 0) return null;
  const cost = (goal === 'devCard' ? COSTS.devCard : COSTS[goal]) as Partial<ResourceCount>;
  const hand = s.players[p]!.hand;
  const surplus = RESOURCES.filter((r) => hand[r] - (cost[r] ?? 0) >= tradeRatio(s, p, r)).sort(
    (a, b) => hand[b] - (cost[b] ?? 0) - (hand[a] - (cost[a] ?? 0)),
  );
  for (const give of surplus) {
    const action = legal.find((a) => a.type === 'bankTrade' && a.give === give && a.receive === want[0]);
    if (action) return action;
  }
  return null;
}

function respondToTrade(s: GameState, p: PlayerId, legal: Action[]): Action | null {
  const offer = s.tradeOffer;
  const reject = legal.find((a) => a.type === 'respondTrade' && !a.accept) ?? null;
  const accept = legal.find((a) => a.type === 'respondTrade' && a.accept);
  if (!offer || !accept) return reject;
  if (publicPoints(s, offer.from) >= s.config.victoryPointsToWin - 2) return reject;
  const goal = chooseGoal(s, p);
  const missing = missingFor(s, p, goal);
  const cost = (goal === 'devCard' ? COSTS.devCard : COSTS[goal]) as Partial<ResourceCount>;
  const hand = s.players[p]!.hand;
  const helps = RESOURCES.some((r) => offer.give[r] > 0 && missing[r] > 0);
  const affordable = RESOURCES.every((r) => hand[r] - offer.receive[r] >= (cost[r] ?? 0) || offer.receive[r] === 0);
  const fair = RESOURCES.reduce((n, r) => n + offer.give[r], 0) >= RESOURCES.reduce((n, r) => n + offer.receive[r], 0);
  return helps && affordable && fair ? accept : reject;
}

function chooseDiscard(s: GameState, p: PlayerId, count: number): Partial<ResourceCount> {
  const hand = { ...s.players[p]!.hand };
  const cost = (() => {
    const goal = chooseGoal(s, p);
    return (goal === 'devCard' ? COSTS.devCard : COSTS[goal]) as Partial<ResourceCount>;
  })();
  const result = emptyResources();
  for (let i = 0; i < count; i++) {
    // Leg af van de soort met het grootste overschot ten opzichte van het doel.
    const r = RESOURCES.filter((x) => hand[x] > 0).sort((a, b) => hand[b] - (cost[b] ?? 0) - (hand[a] - (cost[a] ?? 0)))[0]!;
    hand[r]--;
    result[r]++;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Waarderingen
// ---------------------------------------------------------------------------

/** Wat levert speler `p` nu op, in pips per grondstof? */
function production(s: GameState, p: PlayerId): ResourceCount {
  const g = getGraph(s);
  const result = emptyResources();
  s.vertices.forEach((b, v) => {
    if (b?.owner !== p) return;
    for (const h of g.vertices[v]!.hexes) {
      const tile = s.board.hexes[h]!;
      const r = TERRAIN_RESOURCE[tile.terrain];
      if (r) result[r] += pips(tile.number) * (b.kind === 'city' ? 2 : 1);
    }
  });
  return result;
}

/** Hoe goed is een hoekpunt voor speler `p` (opbrengst, variatie, haven)? */
export function vertexValue(s: GameState, v: VertexId, p: PlayerId): number {
  const g = getGraph(s);
  const have = production(s, p);
  let score = 0;
  const kinds = new Set<Resource>();
  for (const h of g.vertices[v]!.hexes) {
    const tile = s.board.hexes[h]!;
    const r = TERRAIN_RESOURCE[tile.terrain];
    if (!r) continue;
    let value = pips(tile.number) * (h === s.robber ? 0.5 : 1);
    if (have[r] === 0) value *= 1.3; // nieuwe grondstof
    if ((r === 'ore' || r === 'grain') && value > 0) value *= 1.1; // steden
    score += value;
    kinds.add(r);
  }
  score += kinds.size * 0.5;
  for (const port of s.board.ports) {
    if (!g.edges[port.edge]!.vertices.includes(v)) continue;
    if (port.type === 'generic') score += 1;
    else if (have[port.type] >= 4) score += 2;
  }
  return score;
}

/** Waarde van een weg: hoe dicht brengt hij ons bij een goede, nog vrije bouwplek? */
function roadValue(s: GameState, e: EdgeId, p: PlayerId): number {
  const g = getGraph(s);
  let bestValue = 0;
  for (const v of g.edges[e]!.vertices) {
    if (isSpot(s, v)) bestValue = Math.max(bestValue, vertexValue(s, v, p));
    for (const next of g.vertices[v]!.edges) {
      if (next === e || (s.edges[next] !== null && s.edges[next] !== p)) continue;
      const u = otherVertex(g, next, v);
      if (isSpot(s, u)) bestValue = Math.max(bestValue, vertexValue(s, u, p) * 0.7);
    }
  }
  return bestValue;
}

function isSpot(s: GameState, v: VertexId) {
  return s.vertices[v] === null && satisfiesDistanceRule(s, v);
}

function touchesOwnRoad(s: GameState, p: PlayerId, v: VertexId) {
  return getGraph(s).vertices[v]!.edges.some((e) => s.edges[e] === p);
}

/** Vrije bouwplekken binnen twee wegen van ons netwerk. */
function reachableSpots(s: GameState, p: PlayerId): VertexId[] {
  const g = getGraph(s);
  const network = new Set<VertexId>();
  s.edges.forEach((owner, e) => owner === p && g.edges[e]!.vertices.forEach((v) => network.add(v)));
  const result = new Set<VertexId>();
  for (const v of network) {
    if (isSpot(s, v)) result.add(v);
    for (const n of g.vertices[v]!.neighbors) {
      if (isSpot(s, n)) result.add(n);
      for (const m of g.vertices[n]!.neighbors) if (isSpot(s, m)) result.add(m);
    }
  }
  return [...result];
}

function robberValue(s: GameState, hex: HexId, p: PlayerId): number {
  const g = getGraph(s);
  const tile = s.board.hexes[hex]!;
  if (tile.number === null) return -5;
  let score = 0;
  for (const v of g.hexes[hex]!.vertices) {
    const b = s.vertices[v];
    if (!b) continue;
    const weight = (b.kind === 'city' ? 2 : 1) * pips(tile.number);
    if (b.owner === p) score -= weight * 3;
    else score += weight * (1 + publicPoints(s, b.owner) / 4) + (totalCards(s, b.owner) > 0 ? 1 : 0);
  }
  return score;
}

function robberHurtsMe(s: GameState, p: PlayerId): boolean {
  const g = getGraph(s);
  return g.hexes[s.robber]!.vertices.some((v) => s.vertices[v]?.owner === p) && s.board.hexes[s.robber]!.number !== null;
}

function knightWinsArmy(s: GameState, p: PlayerId): boolean {
  const mine = knightsPlayed(s, p) + 1;
  const holder = s.largestArmyHolder;
  return mine >= LARGEST_ARMY_MINIMUM && holder !== p && (holder === null || mine > knightsPlayed(s, holder));
}

function totalCards(s: GameState, p: PlayerId): number {
  const hand = s.players[p]!.hand;
  return RESOURCES.reduce((n, r) => n + hand[r], 0);
}

function best<T>(items: T[], score: (item: T) => number, random: Random): T | null {
  let top: T[] = [];
  let topScore = -Infinity;
  for (const item of items) {
    const value = score(item);
    if (value > topScore + 1e-9) {
      top = [item];
      topScore = value;
    } else if (Math.abs(value - topScore) <= 1e-9) top.push(item);
  }
  return top.length ? top[Math.floor(random() * top.length)]! : null;
}
