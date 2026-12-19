/**
 * "Ultra": een bot die speelt om te winnen, ook van andere bots. Gebaseerd op
 * de strategie die Claude gebruikte toen hij zelf speelde, en per onderdeel
 * gemeten over duizenden gesimuleerde spellen (alleen wat hielp, bleef):
 *
 * - Opening: plekken met de beste opbrengst (kansstipjes, schaarse grondstoffen,
 *   verschillende getallen) en bij het tweede dorp aanvullen wat ontbreekt;
 *   zonder hout of baksteen kom je niet vooruit. Havens tellen mee als je die
 *   grondstof veel hebt.
 * - Ridders: meteen spelen, liefst vóór het gooien: de rover weg van je eigen
 *   tegels, naar de koploper, en op weg naar de grootste riddermacht.
 * - Rover: nooit bij jezelf, wel bij wie voorstaat en veel opbrengt; stelen van
 *   wie het dichtst bij winnen is en de meeste kaarten heeft.
 * - Langste route: zodra die binnen bereik is, wegen kiezen die de route verlengen
 *   (stratenbouw helpt daarbij).
 * - Steden wegen zwaarder dan bij de moeilijke bot; uitvinding en monopolie
 *   gericht inzetten om een gebouw af te maken.
 * - Ruilen: zelf alleen een voorstel als er nog maar één kaart ontbreekt;
 *   aanbiedingen van anderen aannemen als je er een stad of dorp mee afmaakt,
 *   er dichter bij komt of er kaarten bij krijgt (zonder weg te geven wat je
 *   doel nodig heeft); anders een tegenbod dat wel helpt. Nooit helpen wie
 *   bijna wint.
 * - Handbeheer: geen beurt eindigen met meer kaarten dan de limiet.
 *
 * Gemeten (zie de README van de engine): duidelijk sterker dan "moeilijk", maar
 * met dobbelstenen wint niemand altijd.
 *
 * Gebruikt alleen informatie die een speler aan tafel ook heeft: de eigen hand,
 * het open bord, aantallen kaarten van anderen en wat er op tafel ligt.
 */
import { otherVertex } from '../board/graph.js';
import { legalActions, mustDiscard } from '../legal.js';
import { COSTS, emptyResources, hasResources, totalResources } from '../resources.js';
import {
  getGraph,
  hiddenPoints,
  knightsPlayed,
  longestRoadLength,
  LONGEST_ROAD_MINIMUM,
  isTradeRequest,
  publicPoints,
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
import {
  bankTradeFor,
  best,
  buildPhaseAction,
  isSpot,
  knightWinsArmy,
  missingFor,
  nearWinCutoff,
  nearWinnerFree,
  nearWinners,
  production,
  reachableSpots,
  robberHurtsMe,
  robberTargets,
  scarcity,
  totalCards,
  touchesOwnRoad,
  vertexValue,
  wouldTrade,
  type Goal,
} from './simple.js';
import { answerOffer, tradeNeeds } from './trading.js';

const pips = (n: number | null) => (n === null ? 0 : 6 - Math.abs(7 - n));

/** Afgestelde waarden (gemeten tegen drie moeilijke bots). */
const TUNING = {
  /** Waarde per doel: steden het zwaarst. */
  worth: { city: 2.0, settlement: 1.5, devCard: 0.6, road: 0.7 } as Record<Goal, number>,
  /** Gewicht van extra lengte voor de langste route, en hoeveel wegen "binnen bereik" is. */
  roadGain: 5,
  raceReach: 3,
  /** Opening: gewicht per grondstof (graan en erts voor steden), bonus voor een nieuwe grondstof. */
  weights: { wood: 1.05, brick: 1.05, wool: 0.85, grain: 1.15, ore: 1.1 } as ResourceCount,
  newResource: 1.45,
  /** Straf als het tweede dorp nog steeds geen hout of baksteen oplevert. */
  woodBrickPenalty: 3,
};

const COST: Record<Goal, Partial<ResourceCount>> = {
  city: COSTS.city,
  settlement: COSTS.settlement,
  devCard: COSTS.devCard,
  road: COSTS.road,
};

export function chooseUltraAction(s: GameState, p: PlayerId, random: Random): Action | null {
  const toDiscard = mustDiscard(s, p);
  if (toDiscard > 0) return { type: 'discard', resources: discard(s, p, toDiscard) };

  const legal = legalActions(s, p);
  if (legal.length === 0) return null;
  const of = <T extends Action['type']>(type: T) => legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);
  if (s.phase === 'specialBuild') return buildPhaseAction(s, p, legal, random, 'ultra');

  if (s.currentPlayer !== p) return respond(s, p, legal);

  switch (s.phase) {
    case 'setupSettlement':
      return best(of('placeSettlement'), (a) => openingValue(s, a.vertex, p), random);
    case 'setupRoad':
    case 'roadBuilding':
      return best(of('placeRoad'), (a) => roadValue(s, a.edge, p), random);
    case 'roll':
      if (of('playKnight').length && wantsKnight(s, p)) return { type: 'playKnight' };
      return { type: 'rollDice' };
    case 'moveRobber':
      return best(robberTargets(s, p, of('moveRobber'), 'ultra'), (a) => robberValue(s, a.hex, p), random);
    case 'steal': {
      // Van wie bijna wint, als die er staat; anders van wie voorstaat en kaarten heeft.
      const threats = nearWinners(s, p, 'ultra');
      const steals = of('steal');
      const fromThreat = steals.filter((a) => a.victim === threats.find((q) => steals.some((x) => x.victim === q)));
      return best(fromThreat.length > 0 ? fromThreat : steals, (a) => publicPoints(s, a.victim) * 2 + totalCards(s, a.victim), random);
    }
    case 'main':
      if (of('playKnight').length && wantsKnight(s, p)) return { type: 'playKnight' };
      return mainPhase(s, p, legal, random);
    default:
      return legal[0]!;
  }
}

// ---------------------------------------------------------------------------
// Hoofdfase
// ---------------------------------------------------------------------------

function mainPhase(s: GameState, p: PlayerId, legal: Action[], random: Random): Action | null {
  const of = <T extends Action['type']>(type: T) => legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);

  // Eigen ruilaanbod: bevestigen met wie meedoet (de zwakste eerst), anders wachten of intrekken.
  const offer = s.tradeOffer;
  if (offer?.from === p) {
    const partners = of('confirmTrade')
      .filter((a) => {
        const counter = offer.responses[a.partner] === 'countered' ? offer.counters?.[a.partner] : null;
        return !counter || wouldTrade(s, p, counter.give, counter.receive, a.partner, 'hard');
      })
      .sort((a, b) => publicPoints(s, a.partner) - publicPoints(s, b.partner));
    if (partners[0]) return partners[0];
    if (offer.responses.some((r) => r === 'pending')) return null;
    return { type: 'cancelTrade' };
  }

  // Punten en productie eerst: steden, dan dorpen (havens tellen mee).
  const city = best(of('buildCity'), (a) => vertexValue(s, a.vertex, p, 'hard'), random);
  if (city) return city;
  const settlement = best(of('placeSettlement'), (a) => spotValue(s, a.vertex, p), random);
  if (settlement) return settlement;

  const roads = of('placeRoad').filter((a) => roadValue(s, a.edge, p) > 0);
  const goal = chooseGoal(s, p);

  if (of('playRoadBuilding').length && roads.length > 0) return { type: 'playRoadBuilding' };
  const plenty = yearOfPlenty(s, p, of('playYearOfPlenty'), goal);
  if (plenty) return plenty;
  const monopoly = monopolyChoice(s, p, goal);
  if (monopoly && of('playMonopoly').length) return { type: 'playMonopoly', resource: monopoly };

  if (goal === 'road' && roads.length > 0) return best(roads, (a) => roadValue(s, a.edge, p), random)!;
  if (goal === 'devCard' && of('buyDevCard').length) return { type: 'buyDevCard' };

  // Eén ruilvoorstel per beurt, en alleen als er nog maar één kaart ontbreekt.
  if (!s.tradeOffer && (s.tradeOffersThisTurn ?? 0) === 0 && distanceTo(s, p, goal) <= 1.25) {
    const proposal = tradeProposal(s, p, goal);
    if (proposal) return proposal;
  }

  const trade = bankTradeFor(s, p, goal, legal);
  if (trade) return trade;

  // Handbeheer: niet met te veel kaarten de beurt uit (een 7 kost dan de helft).
  if (totalCards(s, p) > s.config.discardLimit) {
    if (of('buyDevCard').length) return { type: 'buyDevCard' };
    if (roads.length > 0) return best(roads, (a) => roadValue(s, a.edge, p), random)!;
    for (const other of ['city', 'settlement', 'devCard', 'road'] as Goal[]) {
      const t = bankTradeFor(s, p, other, legal);
      if (t) return t;
    }
  }
  return { type: 'endTurn' };
}

/** Het doel dat het snelst haalbaar is, gewogen naar wat het oplevert (steden het meest). */
export function chooseGoal(s: GameState, p: PlayerId): Goal {
  return goalChoice(s, p).goal;
}

/** Het doel van `chooseGoal` en hoe ver het nog weg is (lager is dichterbij, gewogen naar wat het oplevert). */
/** De doelen die `p` nu kan nastreven. */
function goalOptions(s: GameState, p: PlayerId): Goal[] {
  const me = s.players[p]!;
  const goals: Goal[] = [];
  const hasSettlement = s.vertices.some((b) => b?.owner === p && b.kind === 'settlement');
  const spots = me.pieces.settlements > 0 ? reachableSpots(s, p) : [];
  const spotOnRoad = spots.some((v) => touchesOwnRoad(s, p, v));
  if (hasSettlement && me.pieces.cities > 0) goals.push('city');
  if (spotOnRoad) goals.push('settlement');
  if (!spotOnRoad && spots.length > 0 && me.pieces.roads > 0) goals.push('road');
  if (s.devDeck.length > 0) goals.push('devCard');
  return goals;
}

function goalChoice(s: GameState, p: PlayerId): { goal: Goal; score: number } {
  const goals = goalOptions(s, p);
  if (goals.length === 0) return { goal: 'road', score: distanceTo(s, p, 'road') / TUNING.worth.road };
  let bestGoal: Goal = goals[0]!;
  let bestScore = Infinity;
  for (const goal of goals) {
    const score = distanceTo(s, p, goal) / TUNING.worth[goal];
    if (score < bestScore) {
      bestScore = score;
      bestGoal = goal;
    }
  }
  return { goal: bestGoal, score: bestScore };
}

/** Hoeveel "werk" een doel nog is: ontbrekende kaarten min wat met overschot te ruilen valt. */
export function distanceTo(s: GameState, p: PlayerId, goal: Goal): number {
  const cost = COST[goal];
  const hand = s.players[p]!.hand;
  let missing = 0;
  let tradable = 0;
  for (const r of RESOURCES) {
    const need = cost[r] ?? 0;
    missing += Math.max(0, need - hand[r]);
    tradable += Math.floor(Math.max(0, hand[r] - need) / tradeRatio(s, p, r));
  }
  return Math.max(0, missing - tradable) + missing * 0.25;
}

/** 1-op-1: overschot tegen wat ontbreekt; niet aan wie bijna wint. */
function tradeProposal(s: GameState, p: PlayerId, goal: Goal): Action | null {
  const cost = COST[goal];
  const missing = missingFor(s, p, goal);
  const hand = s.players[p]!.hand;
  const want = RESOURCES.filter((r) => missing[r] > 0).sort((a, b) => missing[b] - missing[a])[0];
  const spare = RESOURCES.filter((r) => missing[r] === 0 && hand[r] - (cost[r] ?? 0) >= 1).sort(
    (a, b) => hand[b] - (cost[b] ?? 0) - (hand[a] - (cost[a] ?? 0)),
  )[0];
  const to = s.players.map((pl) => pl.id).filter((id) => id !== p && !nearWin(s, id));
  if (!want || !spare || to.length === 0) return null;
  return { type: 'offerTrade', give: { [spare]: 1 }, receive: { [want]: 1 }, to };
}

/** Uitvinding: de twee kaarten die een stad of dorp afmaken (of het doel dichterbij brengen). */
function yearOfPlenty(s: GameState, p: PlayerId, options: Extract<Action, { type: 'playYearOfPlenty' }>[], goal: Goal): Action | null {
  if (options.length === 0) return null;
  const hand = s.players[p]!.hand;
  for (const target of ['city', 'settlement', goal, 'devCard'] as Goal[]) {
    const cost = COST[target];
    const wanted = RESOURCES.flatMap((r) => Array<Resource>(Math.max(0, (cost[r] ?? 0) - hand[r])).fill(r));
    if (wanted.length === 0 || wanted.length > 2) continue;
    if (target === 'city' && !s.vertices.some((b) => b?.owner === p && b.kind === 'settlement')) continue;
    if (target === 'settlement' && !reachableSpots(s, p).some((v) => touchesOwnRoad(s, p, v))) continue;
    const pair = [wanted[0]!, wanted[1] ?? wanted[0]!].sort((a, b) => RESOURCES.indexOf(a) - RESOURCES.indexOf(b));
    const match =
      options.find((o) => o.resources[0] === pair[0] && o.resources[1] === pair[1]) ??
      options.find((o) => o.resources.includes(pair[0]!));
    if (match) return match;
  }
  return null;
}

/** Monopolie op wat we nodig hebben, als de anderen daar (naar schatting) genoeg van hebben. */
export function monopolyChoice(s: GameState, p: PlayerId, goal: Goal): Resource | null {
  const cost = COST[goal];
  const hand = s.players[p]!.hand;
  let bestR: Resource | null = null;
  let bestScore = 0;
  for (const r of RESOURCES) {
    // Schatting uit open informatie: kaarten van anderen, verdeeld naar wat ze produceren.
    let expected = 0;
    for (const other of s.players) {
      if (other.id === p) continue;
      const prod = production(s, other.id);
      const total = RESOURCES.reduce((n, x) => n + prod[x], 0);
      if (total > 0) expected += totalCards(s, other.id) * (prod[r] / total);
    }
    const need = Math.max(0, (cost[r] ?? 0) - hand[r]);
    const score = (expected * (need > 0 ? 1.5 : 0.6)) / tradeRatio(s, p, r);
    if (score > bestScore) {
      bestScore = score;
      bestR = r;
    }
  }
  return bestScore >= 1.5 ? bestR : null;
}

// ---------------------------------------------------------------------------
// Ruilen met andere spelers en afleggen
// ---------------------------------------------------------------------------

export function nearWin(s: GameState, p: PlayerId): boolean {
  return publicPoints(s, p) >= nearWinCutoff(s, 'ultra')!;
}

/** Maakt deze ruil (wij krijgen `gets`, geven `gives`) een stad of dorp betaalbaar? */
export function completesBuild(s: GameState, p: PlayerId, gets: ResourceCount, gives: ResourceCount): boolean {
  const before = s.players[p]!.hand;
  const hand = { ...before };
  for (const r of RESOURCES) hand[r] += gets[r] - gives[r];
  if (RESOURCES.some((r) => hand[r] < 0)) return false;
  const hasSettlement = s.vertices.some((b) => b?.owner === p && b.kind === 'settlement');
  const spotOnRoad = reachableSpots(s, p).some((v) => touchesOwnRoad(s, p, v));
  return (
    (hasSettlement && hasResources(hand, COSTS.city) && !hasResources(before, COSTS.city)) ||
    (spotOnRoad && hasResources(hand, COSTS.settlement) && !hasResources(before, COSTS.settlement))
  );
}

/** Op een aanbod: ja als de ruil ons helpt (`judgeTrade`), anders een tegenbod dat wel helpt, anders nee. */
function respond(s: GameState, p: PlayerId, legal: Action[]): Action | null {
  const offer = s.tradeOffer;
  if (!offer) return legal.find((a) => a.type === 'respondTrade' && !a.accept) ?? null;
  const judge = (gets: ResourceCount, gives: ResourceCount) => judgeTrade(s, p, gets, gives, offer.from).ok;
  return answerOffer(s, p, legal, judge, tradeNeeds(s.players[p]!.hand, COST[chooseGoal(s, p)]));
}

/** Waarom de ultra-bot een ruil wel doet (`build`, `closer`, `useful`, `generous`) of niet. */
export type TradeWhy = 'build' | 'closer' | 'useful' | 'generous' | 'missing' | 'nearWin' | 'unfair' | 'needed' | 'useless';

/**
 * Zou de ultra-bot deze ruil met `partner` doen (`gets` krijgt hij, `gives` geeft hij)? Ja als hij er een stad
 * of dorp mee afmaakt (en hooguit één kaart meer geeft dan hij krijgt), of als hij niet meer kaarten geeft dan
 * hij krijgt, niets weggeeft wat zijn doel nodig heeft en er dichter bij een gebouw mee komt of er kaarten
 * bij krijgt. Nooit met wie bijna wint.
 */
export function judgeTrade(s: GameState, p: PlayerId, gets: ResourceCount, gives: ResourceCount, partner: PlayerId): { ok: boolean; why: TradeWhy } {
  const hand = s.players[p]!.hand;
  if (!hasResources(hand, gives)) return { ok: false, why: 'missing' };
  if (nearWin(s, partner)) return { ok: false, why: 'nearWin' };
  const got = totalResources(gets);
  const given = totalResources(gives);
  if (given <= got + 1 && completesBuild(s, p, gets, gives)) return { ok: true, why: 'build' };
  if (given > got) return { ok: false, why: 'unfair' };
  const cost = COST[chooseGoal(s, p)];
  if (RESOURCES.some((r) => gives[r] > 0 && hand[r] - gives[r] < (cost[r] ?? 0))) return { ok: false, why: 'needed' };
  const after = { ...hand };
  for (const r of RESOURCES) after[r] += gets[r] - gives[r];
  const before = goalChoice(s, p).score;
  const then = goalChoice(withHand(s, p, after), p).score;
  if (then < before - 0.1) return { ok: true, why: 'closer' };
  if (got > given && then <= before + 1e-9) return { ok: true, why: 'generous' };
  // Evenveel kaarten, het doel komt niet verder weg, en een ander gebouw komt wel dichterbij.
  if (got === given && then <= before + 1e-9 && otherGoalCloser(s, p, after)) return { ok: true, why: 'useful' };
  return { ok: false, why: 'useless' };
}

/** Komt met deze hand een ander mogelijk doel (dan het gekozen) duidelijk dichterbij? Wegen tellen niet mee. */
function otherGoalCloser(s: GameState, p: PlayerId, after: ResourceCount): boolean {
  const goal = chooseGoal(s, p);
  const then = withHand(s, p, after);
  return goalOptions(s, p).some((g) => g !== goal && g !== 'road' && distanceTo(then, p, g) < distanceTo(s, p, g) - 0.1);
}

/** Dezelfde stand, maar met een andere hand voor `p` (om een ruil door te rekenen). */
function withHand(s: GameState, p: PlayerId, hand: ResourceCount): GameState {
  const players = s.players.slice();
  players[p] = { ...players[p]!, hand };
  return { ...s, players };
}

/** Afleggen: wat het verst boven het doel uitkomt; graan en erts het langst houden. */
function discard(s: GameState, p: PlayerId, count: number): Partial<ResourceCount> {
  const hand = { ...s.players[p]!.hand };
  const keep = COST[chooseGoal(s, p)];
  const w = TUNING.weights;
  const result = emptyResources();
  for (let i = 0; i < count; i++) {
    const r = RESOURCES.filter((x) => hand[x] > 0).sort(
      (a, b) => hand[b] - (keep[b] ?? 0) - w[b] * 0.3 - (hand[a] - (keep[a] ?? 0) - w[a] * 0.3),
    )[0]!;
    hand[r]--;
    result[r]++;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Bord: plekken, wegen, rover
// ---------------------------------------------------------------------------

/**
 * Waarde van een bouwplek: opbrengst (kansstipjes × grondstofgewicht × schaarste),
 * meer voor grondstoffen die we nog niet hebben, plus havens die bij onze productie passen.
 */
export function spotValue(s: GameState, v: VertexId, p: PlayerId): number {
  const g = getGraph(s);
  const have = production(s, p);
  const rare = scarcity(s);
  let score = 0;
  const kinds = new Set<Resource>();
  const numbers = new Set<number>();
  for (const h of g.vertices[v]!.hexes) {
    const tile = s.board.hexes[h]!;
    const r = TERRAIN_RESOURCE[tile.terrain];
    if (!r || tile.number === null) continue;
    let value = pips(tile.number) * TUNING.weights[r] * rare[r] * (h === s.robber ? 0.4 : 1);
    if (have[r] === 0) value *= TUNING.newResource;
    else if (have[r] >= 8) value *= 0.85; // daar hebben we al genoeg van
    score += value;
    kinds.add(r);
    numbers.add(tile.number);
  }
  score += kinds.size * 0.6 + numbers.size * 0.2;
  for (const port of s.board.ports) {
    if (!g.edges[port.edge]!.vertices.includes(v)) continue;
    if (port.type === 'generic') score += 1.2;
    else score += Math.min(4, have[port.type] / 2.5 + (kinds.has(port.type) ? 1 : 0));
  }
  return score;
}

/** Opening: opbrengst, en bij het tweede dorp aanvullen wat het eerste mist (hout en baksteen!). */
export function openingValue(s: GameState, v: VertexId, p: PlayerId): number {
  let score = spotValue(s, v, p);
  if (!s.vertices.some((b) => b?.owner === p)) return score;
  const have = production(s, p);
  const gets = new Set(
    getGraph(s).vertices[v]!.hexes.flatMap((h) => {
      const r = TERRAIN_RESOURCE[s.board.hexes[h]!.terrain];
      return r ? [r] : [];
    }),
  );
  for (const r of ['wood', 'brick'] as const) if (have[r] === 0 && !gets.has(r)) score -= TUNING.woodBrickPenalty;
  score += RESOURCES.filter((r) => have[r] > 0 || gets.has(r)).length * 0.8;
  return score;
}

/** Waarde van een weg: brengt hij ons bij een goede vrije plek, of verlengt hij de langste route? */
export function roadValue(s: GameState, e: EdgeId, p: PlayerId): number {
  const g = getGraph(s);
  let bestValue = 0;
  for (const v of g.edges[e]!.vertices) {
    if (s.vertices[v] && s.vertices[v]!.owner !== p) continue;
    if (isSpot(s, v)) bestValue = Math.max(bestValue, spotValue(s, v, p));
    for (const next of g.vertices[v]!.edges) {
      if (next === e || (s.edges[next] !== null && s.edges[next] !== p)) continue;
      const u = otherVertex(g, next, v);
      if (isSpot(s, u)) bestValue = Math.max(bestValue, spotValue(s, u, p) * 0.6);
    }
  }
  return bestValue + (roadRaceOpen(s, p) ? longestGain(s, e, p) * TUNING.roadGain : 0);
}

/** Hoeveel langer wordt onze langste route met deze weg? */
export function longestGain(s: GameState, e: EdgeId, p: PlayerId): number {
  if (s.edges[e] !== null) return 0;
  const before = longestRoadLength(s, p);
  s.edges[e] = p; // tijdelijk, voor de berekening
  const after = longestRoadLength(s, p);
  s.edges[e] = null;
  return after - before;
}

/** Is de langste route binnen bereik (of moeten we hem verdedigen)? */
export function roadRaceOpen(s: GameState, p: PlayerId): boolean {
  const mine = longestRoadLength(s, p);
  const holder = s.longestRoadHolder;
  const others = Math.max(0, ...s.players.filter((pl) => pl.id !== p).map((pl) => longestRoadLength(s, pl.id)));
  if (holder === p) return others >= mine - 1; // verdedigen
  const needed = Math.max(LONGEST_ROAD_MINIMUM, holder === null ? LONGEST_ROAD_MINIMUM : others + 1);
  return needed - mine <= TUNING.raceReach && s.players[p]!.pieces.roads >= needed - mine;
}

/** Ridders spelen zodra het kan: elke ridder telt voor de riddermacht en zet de rover bij een ander. */
export function wantsKnight(s: GameState, p: PlayerId): boolean {
  if (robberHurtsMe(s, p) || knightWinsArmy(s, p) || nearWinnerFree(s, p, 'ultra')) return true;
  if (s.largestArmyHolder === p) {
    // Al de grootste: alleen bijspelen als iemand dichtbij komt of het om de winst gaat.
    const rival = Math.max(0, ...s.players.filter((pl) => pl.id !== p).map((pl) => knightsPlayed(s, pl.id)));
    return rival >= knightsPlayed(s, p) - 1 || publicPoints(s, p) + hiddenPoints(s, p) >= s.config.victoryPointsToWin - 2;
  }
  return true;
}

/** Rover: nooit bij onszelf, wel bij wie voorstaat en veel opbrengt. */
export function robberValue(s: GameState, hex: HexId, p: PlayerId): number {
  const g = getGraph(s);
  const tile = s.board.hexes[hex]!;
  if (tile.number === null) return -10;
  const leaderPoints = Math.max(...s.players.filter((pl) => pl.id !== p).map((pl) => publicPoints(s, pl.id)));
  let score = 0;
  for (const v of g.hexes[hex]!.vertices) {
    const b = s.vertices[v];
    if (!b) continue;
    const weight = (b.kind === 'city' ? 2 : 1) * pips(tile.number);
    if (b.owner === p) score -= weight * 5;
    else {
      const pts = publicPoints(s, b.owner);
      score += weight * (1 + (pts === leaderPoints ? 0.8 : 0) + pts / 6) + (totalCards(s, b.owner) > 0 ? 1.5 : 0);
    }
  }
  return score;
}
