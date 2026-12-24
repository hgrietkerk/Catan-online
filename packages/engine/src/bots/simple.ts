/**
 * Eenvoudige, heuristische bot. Speelt redelijk (bouwt op goede plekken, spaart
 * voor steden, handelt met de bank, zet de rover bij de leider) en gebruikt
 * alleen informatie die een speler aan tafel ook heeft: de eigen hand en het
 * open bord. Bedoeld als tegenstander en als invaller voor afwezige spelers.
 */
import { otherVertex } from '../board/graph.js';
import { legalActions, mustDiscard } from '../legal.js';
import { COSTS, emptyResources, hasResources, totalResources } from '../resources.js';
import {
  getGraph,
  isTradeRequest,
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
  type TradeOffer,
  type TradeTerms,
  type VertexId,
} from '../types.js';
import type { Random } from './random.js';
import { answerOffer, counterTerms, tradeNeeds } from './trading.js';
import { chooseUltraAction } from './ultra.js';

export type Goal = 'city' | 'settlement' | 'devCard' | 'road';

/**
 * Speelsterkte: "easy" maakt bewust foutjes, "hard" speelt scherper dan "normal",
 * "ultra" speelt om te winnen (zie `ultra.ts`).
 */
export type BotLevel = 'easy' | 'normal' | 'hard' | 'ultra';
export const BOT_LEVELS: readonly BotLevel[] = ['easy', 'normal', 'hard', 'ultra'];

const pips = (n: number | null) => (n === null ? 0 : 6 - Math.abs(7 - n));

/** Kies de actie van speler `p`, of `null` als die nu niets hoeft te doen. */
export function chooseBotAction(s: GameState, p: PlayerId, random: Random, level: BotLevel = 'normal'): Action | null {
  if (level === 'ultra') return chooseUltraAction(s, p, random);
  const toDiscard = mustDiscard(s, p);
  if (toDiscard > 0) return { type: 'discard', resources: chooseDiscard(s, p, toDiscard, level) };

  const legal = legalActions(s, p);
  if (legal.length === 0) return null;
  const of = <T extends Action['type']>(type: T) => legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);
  if (s.phase === 'specialBuild') return buildPhaseAction(s, p, legal, random, level);

  // Buiten de eigen beurt: alleen reageren op een ruilaanbod.
  if (s.currentPlayer !== p) return respondToTrade(s, p, legal, level);

  if (level === 'easy') {
    const sloppy = easyMistake(s, p, legal, random);
    if (sloppy) return sloppy;
  }

  switch (s.phase) {
    case 'setupSettlement':
      return best(of('placeSettlement'), (a) => vertexValue(s, a.vertex, p, level), random);
    case 'setupRoad':
    case 'roadBuilding':
      return best(of('placeRoad'), (a) => roadValue(s, a.edge, p, level), random);
    case 'roll': {
      const knight = of('playKnight')[0];
      if (knight && (robberHurtsMe(s, p) || knightWinsArmy(s, p) || nearWinnerFree(s, p, level))) return knight;
      return { type: 'rollDice' };
    }
    case 'moveRobber':
      return best(robberTargets(s, p, of('moveRobber'), level), (a) => robberValue(s, a.hex, p, level), random);
    case 'steal':
      return stealFrom(s, of('steal'), random);
    case 'main':
      return level === 'hard' ? hardMainPhase(s, p, legal, random) : mainPhase(s, p, legal, random);
    default:
      return legal[0]!;
  }
}

/**
 * Bouwronde (5–6 spelers): een stad of dorp als het kan; met te veel kaarten
 * voor een 7 ook een ontwikkelingskaart of nuttige weg; anders klaar.
 */
export function buildPhaseAction(s: GameState, p: PlayerId, legal: Action[], random: Random, level: BotLevel): Action | null {
  if (legal.length === 0) return null;
  const of = <T extends Action['type']>(type: T) => legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);
  const city = best(of('buildCity'), (a) => vertexValue(s, a.vertex, p, 'hard'), random);
  if (city) return city;
  const settlement = best(of('placeSettlement'), (a) => vertexValue(s, a.vertex, p, 'hard'), random);
  if (settlement) return settlement;
  if (level !== 'easy' && totalCards(s, p) > s.config.discardLimit) {
    if (of('buyDevCard').length) return { type: 'buyDevCard' };
    const roads = of('placeRoad').filter((a) => roadValue(s, a.edge, p, level === 'ultra' ? 'hard' : level) > 0);
    if (roads.length > 0) return best(roads, (a) => roadValue(s, a.edge, p, level === 'ultra' ? 'hard' : level), random);
  }
  return { type: 'endTurn' };
}

// ---------------------------------------------------------------------------
// Makkelijk: bewuste, "menselijke" foutjes bovenop de normale bot
// ---------------------------------------------------------------------------

function easyMistake(s: GameState, p: PlayerId, legal: Action[], random: Random): Action | null {
  const of = <T extends Action['type']>(type: T) => legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);
  switch (s.phase) {
    case 'setupSettlement': {
      // Niet de beste plek, maar een redelijke uit de bovenste helft.
      const ranked = [...of('placeSettlement')].sort((a, b) => vertexValue(s, b.vertex, p) - vertexValue(s, a.vertex, p));
      const top = ranked.slice(0, Math.max(1, Math.ceil(ranked.length / 2)));
      return top[Math.floor(random() * top.length)] ?? null;
    }
    case 'roll':
      return { type: 'rollDice' }; // speelt geen ridder vóór het gooien
    case 'moveRobber':
    case 'steal':
      return random() < 0.6 ? legal[Math.floor(random() * legal.length)]! : null;
    case 'main':
      if (s.tradeOffer?.from === p) return { type: 'cancelTrade' };
      // Laat regelmatig kansen liggen.
      if (random() < 0.2) return { type: 'endTurn' };
      // En speelt ontwikkelingskaarten zelden.
      if (random() < 0.7) {
        const calm = legal.filter((a) => !a.type.startsWith('play'));
        return mainPhase(s, p, calm, random);
      }
      return null;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Moeilijk: dichtstbijzijnde doel, handbeheer, scherpere bankhandel
// ---------------------------------------------------------------------------

const GOAL_COST: Record<Goal, Partial<ResourceCount>> = {
  city: COSTS.city,
  settlement: COSTS.settlement,
  road: COSTS.road,
  devCard: COSTS.devCard,
};

/**
 * Hoeveel beurten "werk" kost een doel nog? Ontbrekende kaarten, min wat met
 * overschot via de bank (of haven) te ruilen is.
 */
function distanceTo(s: GameState, p: PlayerId, goal: Goal): number {
  const cost = GOAL_COST[goal];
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

function tradeProposal(s: GameState, p: PlayerId, goal: Goal): Action | null {
  const cost = GOAL_COST[goal];
  const missing = missingFor(s, p, goal);
  const hand = s.players[p]!.hand;
  const want = RESOURCES.filter((r) => missing[r] > 0).sort((a, b) => missing[b] - missing[a])[0];
  const spare = RESOURCES.filter((r) => missing[r] === 0 && hand[r] - (cost[r] ?? 0) >= 1).sort(
    (a, b) => hand[b] - (cost[b] ?? 0) - (hand[a] - (cost[a] ?? 0)),
  )[0];
  if (!want || !spare) return null;
  return { type: 'offerTrade', give: { [spare]: 1 }, receive: { [want]: 1 } };
}

function hardGoals(s: GameState, p: PlayerId): Goal[] {
  const me = s.players[p]!;
  const goals: Goal[] = [];
  const hasSettlement = s.vertices.some((b) => b?.owner === p && b.kind === 'settlement');
  const spots = me.pieces.settlements > 0 ? reachableSpots(s, p) : [];
  const spotOnRoad = spots.some((v) => touchesOwnRoad(s, p, v));
  if (hasSettlement && me.pieces.cities > 0) goals.push('city');
  if (spotOnRoad) goals.push('settlement');
  if (!spotOnRoad && spots.length > 0 && me.pieces.roads > 0) goals.push('road');
  if (s.devDeck.length > 0) goals.push('devCard');
  return goals.length ? goals : ['road'];
}

function chooseGoalHard(s: GameState, p: PlayerId): Goal {
  // Waarde per doel: punten en extra productie wegen zwaarder dan een weg of kaart.
  const worth: Record<Goal, number> = { city: 1.6, settlement: 1.5, devCard: 0.6, road: 0.7 };
  let bestGoal: Goal = 'road';
  let bestScore = Infinity;
  for (const goal of hardGoals(s, p)) {
    const score = distanceTo(s, p, goal) / worth[goal];
    if (score < bestScore) {
      bestScore = score;
      bestGoal = goal;
    }
  }
  return bestGoal;
}

function hardMainPhase(s: GameState, p: PlayerId, legal: Action[], random: Random): Action | null {
  const of = <T extends Action['type']>(type: T) => legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);

  // Eigen ruilaanbod afhandelen: bevestigen met wie accepteert of een goed tegenbod doet
  // (de zwakste eerst), wachten zolang er nog reacties openstaan (null), anders intrekken.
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

  // Altijd eerst punten en productie.
  const city = best(of('buildCity'), (a) => vertexValue(s, a.vertex, p, 'hard'), random);
  const settlement = best(of('placeSettlement'), (a) => vertexValue(s, a.vertex, p, 'hard'), random);
  if (city) return city;
  if (settlement) return settlement;

  const roads = of('placeRoad').filter((a) => roadValue(s, a.edge, p, 'hard') > 0);
  const goal = chooseGoalHard(s, p);

  if (of('playKnight').length && (robberHurtsMe(s, p) || knightWinsArmy(s, p) || nearWinnerFree(s, p, 'hard'))) {
    return { type: 'playKnight' };
  }
  if (of('playRoadBuilding').length && roads.length > 0) return { type: 'playRoadBuilding' };
  const missing = missingFor(s, p, goal);
  const plenty = of('playYearOfPlenty');
  if (plenty.length) {
    const wanted = RESOURCES.flatMap((r) => Array<Resource>(Math.min(2, missing[r])).fill(r))
      .slice(0, 2)
      .sort((a, b) => RESOURCES.indexOf(a) - RESOURCES.indexOf(b));
    const match = wanted.length
      ? plenty.find((x) => x.resources[0] === wanted[0] && x.resources[1] === (wanted[1] ?? wanted[0])) ??
        plenty.find((x) => x.resources.includes(wanted[0]!))
      : undefined;
    if (match) return match;
  }
  if (of('playMonopoly').length) {
    const need = RESOURCES.filter((r) => missing[r] > 0).sort((x, y) => missing[y] - missing[x]);
    if (need[0] && missing[need[0]]! >= 2) return { type: 'playMonopoly', resource: need[0] };
  }

  if (goal === 'road' && roads.length > 0) return best(roads, (a) => roadValue(s, a.edge, p, 'hard'), random)!;
  if (goal === 'devCard' && of('buyDevCard').length) return { type: 'buyDevCard' };

  // Eén 1-op-1 ruilvoorstel per beurt: overschot tegen wat ontbreekt.
  if (!s.tradeOffer && (s.tradeOffersThisTurn ?? 0) === 0) {
    const proposal = tradeProposal(s, p, goal);
    if (proposal) return proposal;
  }

  const trade = bankTradeFor(s, p, goal, legal);
  if (trade) return trade;

  // Handbeheer: niet met te veel kaarten de beurt uit (een 7 kost dan de helft).
  if (totalCards(s, p) > s.config.discardLimit) {
    if (of('buyDevCard').length) return { type: 'buyDevCard' };
    if (roads.length > 0) return best(roads, (a) => roadValue(s, a.edge, p, 'hard'), random)!;
    for (const other of hardGoals(s, p)) {
      const t = bankTradeFor(s, p, other, legal);
      if (t) return t;
    }
  }
  return { type: 'endTurn' };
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
  if (of('playKnight').length && (robberHurtsMe(s, p) || knightWinsArmy(s, p) || nearWinnerFree(s, p, 'normal'))) {
    return { type: 'playKnight' };
  }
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

export function missingFor(s: GameState, p: PlayerId, goal: Goal): ResourceCount {
  const cost = goal === 'devCard' ? COSTS.devCard : COSTS[goal];
  const hand = s.players[p]!.hand;
  const missing = emptyResources();
  for (const r of RESOURCES) missing[r] = Math.max(0, ((cost as Partial<ResourceCount>)[r] ?? 0) - hand[r]);
  return missing;
}

/** Ruil overschot met de bank voor wat ontbreekt voor het doel. */
export function bankTradeFor(s: GameState, p: PlayerId, goal: Goal, legal: Action[]): Action | null {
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

/** Op een aanbod: ja als het helpt (of gul is), anders een tegenbod dat wel helpt, anders nee. */
function respondToTrade(s: GameState, p: PlayerId, legal: Action[], level: BotLevel = 'normal'): Action | null {
  const offer = s.tradeOffer;
  if (!offer) return legal.find((a) => a.type === 'respondTrade' && !a.accept) ?? null;
  return answerOffer(s, p, legal, (gets, gives) => wouldTrade(s, p, gets, gives, offer.from, level), needsFor(s, p, level));
}

/** Wat deze bot mist en wat hij kan missen, voor zijn doel. */
function needsFor(s: GameState, p: PlayerId, level: BotLevel) {
  const goal = level === 'hard' ? chooseGoalHard(s, p) : chooseGoal(s, p);
  return tradeNeeds(s.players[p]!.hand, (goal === 'devCard' ? COSTS.devCard : COSTS[goal]) as Partial<ResourceCount>);
}

/**
 * Op een vraag ("ik wil een steen"): wat deze bot ervoor wil hebben, of `null` (dan zegt hij nee). Hij geeft
 * wat gevraagd wordt en vraagt evenveel kaarten terug van wat hij het meest mist voor zijn doel, als die ruil
 * hem helpt en hij er niets voor opgeeft wat hij zelf nodig heeft. Wat de vrager heeft, weet hij niet.
 */
export function requestReply(s: GameState, p: PlayerId, offer: TradeOffer, level: BotLevel): TradeTerms | null {
  return counterTerms(s, p, offer, (gets, gives) => wouldTrade(s, p, gets, gives, offer.from, level), needsFor(s, p, level));
}

/**
 * Zou speler `p` deze ruil met `partner` doen? `gets` krijgt p, `gives` geeft p.
 * Gebruikt voor reacties op aanbiedingen, voor tegenbiedingen en voor tegenbiedingen op een eigen aanbod.
 *
 * Ja als de ruil helpt (p krijgt iets wat hij mist voor zijn doel, geeft niets weg wat dat doel nodig heeft
 * en krijgt minstens evenveel kaarten), of als hij gul is: p krijgt meer kaarten dan hij geeft en geeft
 * alleen wat hij over heeft. Nooit met wie bijna wint (behalve makkelijk: die let daar niet op).
 */
export function wouldTrade(s: GameState, p: PlayerId, gets: ResourceCount, gives: ResourceCount, partner: PlayerId, level: BotLevel): boolean {
  const hand = s.players[p]!.hand;
  if (!hasResources(hand, gives)) return false;
  if (refusesNearWinner(s, partner, level)) return false;
  const goal = level === 'hard' ? chooseGoalHard(s, p) : chooseGoal(s, p);
  const missing = missingFor(s, p, goal);
  const cost = (goal === 'devCard' ? COSTS.devCard : COSTS[goal]) as Partial<ResourceCount>;
  // Helpt de ruil: iets wat hij mist voor zijn doel, of voor een ander gebouw dat hij kan maken.
  const helps = RESOURCES.some((r) => gets[r] > 0 && (missing[r] > 0 || otherGoalsMiss(s, p, goal, r)));
  const spare = RESOURCES.every((r) => gives[r] === 0 || hand[r] - gives[r] >= (cost[r] ?? 0));
  const got = totalResources(gets);
  const given = totalResources(gives);
  const generous = got > given && spare;
  if (level === 'easy') return helps || generous; // vriendelijk: let niet op eerlijkheid
  return (helps && spare && got >= given) || generous;
}

/** Ruilt een bot van dit niveau niet met `partner` omdat die bijna wint? (Ook voor de uitleg bij zijn nee.) */
export function refusesNearWinner(s: GameState, partner: PlayerId, level: BotLevel): boolean {
  const cutoff = nearWinCutoff(s, level);
  return cutoff !== null && publicPoints(s, partner) >= cutoff;
}

/**
 * Mist `p` deze grondstof voor een ander gebouw dan zijn doel dat hij nu zou kunnen maken (een stad op een eigen
 * dorp, een dorp aan zijn wegen, of een ontwikkelingskaart)? Wegen tellen niet: die komen vanzelf.
 */
function otherGoalsMiss(s: GameState, p: PlayerId, goal: Goal, r: Resource): boolean {
  const me = s.players[p]!;
  const others: Goal[] = [];
  if (me.pieces.cities > 0 && s.vertices.some((b) => b?.owner === p && b.kind === 'settlement')) others.push('city');
  if (me.pieces.settlements > 0 && reachableSpots(s, p).some((v) => touchesOwnRoad(s, p, v))) others.push('settlement');
  if (s.devDeck.length > 0) others.push('devCard');
  return others.some((g) => g !== goal && missingFor(s, p, g)[r] > 0);
}

function chooseDiscard(s: GameState, p: PlayerId, count: number, level: BotLevel = 'normal'): Partial<ResourceCount> {
  const hand = { ...s.players[p]!.hand };
  const cost = (() => {
    const goal = level === 'hard' ? chooseGoalHard(s, p) : chooseGoal(s, p);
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
export function production(s: GameState, p: PlayerId): ResourceCount {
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

/**
 * Hoe schaars is elke grondstof op dit bord? Factor rond 1: zeldzame
 * grondstoffen (weinig pips op het hele bord) zijn meer waard.
 */
export function scarcity(s: GameState): ResourceCount {
  const total = emptyResources();
  for (const tile of s.board.hexes) {
    const r = TERRAIN_RESOURCE[tile.terrain];
    if (r) total[r] += pips(tile.number);
  }
  const mean = RESOURCES.reduce((n, r) => n + total[r], 0) / RESOURCES.length;
  const result = emptyResources();
  for (const r of RESOURCES) result[r] = Math.min(1.5, Math.max(0.7, mean / Math.max(1, total[r])));
  return result;
}

/** Hoe goed is een hoekpunt voor speler `p` (opbrengst, variatie, haven)? */
export function vertexValue(s: GameState, v: VertexId, p: PlayerId, level: BotLevel = 'normal'): number {
  const g = getGraph(s);
  const have = production(s, p);
  const rare = level === 'hard' ? scarcity(s) : null;
  let score = 0;
  const kinds = new Set<Resource>();
  for (const h of g.vertices[v]!.hexes) {
    const tile = s.board.hexes[h]!;
    const r = TERRAIN_RESOURCE[tile.terrain];
    if (!r) continue;
    let value = pips(tile.number) * (h === s.robber ? 0.5 : 1);
    if (rare) value *= rare[r];
    if (have[r] === 0) value *= rare ? 1.5 : 1.3; // nieuwe grondstof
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
function roadValue(s: GameState, e: EdgeId, p: PlayerId, level: BotLevel = 'normal'): number {
  const g = getGraph(s);
  let bestValue = 0;
  for (const v of g.edges[e]!.vertices) {
    if (isSpot(s, v)) bestValue = Math.max(bestValue, vertexValue(s, v, p, level));
    for (const next of g.vertices[v]!.edges) {
      if (next === e || (s.edges[next] !== null && s.edges[next] !== p)) continue;
      const u = otherVertex(g, next, v);
      if (isSpot(s, u)) bestValue = Math.max(bestValue, vertexValue(s, u, p, level) * 0.7);
    }
  }
  return bestValue;
}

export function isSpot(s: GameState, v: VertexId) {
  return s.vertices[v] === null && satisfiesDistanceRule(s, v);
}

export function touchesOwnRoad(s: GameState, p: PlayerId, v: VertexId) {
  return getGraph(s).vertices[v]!.edges.some((e) => s.edges[e] === p);
}

/** Vrije bouwplekken binnen twee wegen van ons netwerk. */
export function reachableSpots(s: GameState, p: PlayerId): VertexId[] {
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

function robberValue(s: GameState, hex: HexId, p: PlayerId, level: BotLevel = 'normal'): number {
  const leaderWeight = level === 'hard' ? 2 : 4;
  const g = getGraph(s);
  const tile = s.board.hexes[hex]!;
  if (tile.number === null) return -5;
  let score = 0;
  for (const v of g.hexes[hex]!.vertices) {
    const b = s.vertices[v];
    if (!b) continue;
    const weight = (b.kind === 'city' ? 2 : 1) * pips(tile.number);
    if (b.owner === p) score -= weight * 3;
    else score += weight * (1 + publicPoints(s, b.owner) / leaderWeight) + (totalCards(s, b.owner) > 0 ? 1 : 0);
  }
  return score;
}

/**
 * Vanaf zoveel open punten ziet een bot iemand als bijna-winnaar: daar ruilt hij niet meer mee, en daar gaat de
 * rover heen (en hij speelt er een ridder voor). Makkelijk let daar niet op (`null`).
 */
export function nearWinCutoff(s: GameState, level: BotLevel): number | null {
  return nearWinCutoffFor(level, s.config.victoryPointsToWin);
}

/** Hetzelfde, los van een spelstand (voor het scherm: waarom een bot nee zegt). */
export function nearWinCutoffFor(level: BotLevel, victoryPointsToWin: number): number | null {
  if (level === 'easy') return null;
  return victoryPointsToWin - (level === 'normal' ? 2 : 3);
}

/** De tegenstanders van `p` die bijna winnen, met de meeste open punten eerst. */
export function nearWinners(s: GameState, p: PlayerId, level: BotLevel): PlayerId[] {
  const cutoff = nearWinCutoff(s, level);
  if (cutoff === null) return [];
  return s.players
    .map((pl) => pl.id)
    .filter((q) => q !== p && publicPoints(s, q) >= cutoff)
    .sort((a, b) => publicPoints(s, b) - publicPoints(s, a));
}

/** Raakt de rover op `hex` speler `q` (een gebouw van q aan een tegel met een getal)? */
function hexHits(s: GameState, hex: HexId, q: PlayerId): boolean {
  if (s.board.hexes[hex]!.number === null) return false;
  return getGraph(s).hexes[hex]!.vertices.some((v) => s.vertices[v]?.owner === q);
}

/**
 * Rover-zetten die wie bijna wint raken: eerst de bijna-winnaar met de meeste punten; is die niet te raken, dan
 * de volgende. Wint er niemand bijna (of is niemand te raken), dan alle zetten.
 */
export function robberTargets<T extends { hex: HexId }>(s: GameState, p: PlayerId, moves: T[], level: BotLevel): T[] {
  for (const q of nearWinners(s, p, level)) {
    const hits = moves.filter((m) => hexHits(s, m.hex, q));
    if (hits.length > 0) return hits;
  }
  return moves;
}

/**
 * Wint iemand bijna en staat de rover nog niet bij hem, terwijl dat wel kan? Dan is een ridder de moeite waard.
 */
export function nearWinnerFree(s: GameState, p: PlayerId, level: BotLevel): boolean {
  const threats = nearWinners(s, p, level);
  if (threats.length === 0 || threats.some((q) => hexHits(s, s.robber, q))) return false;
  return s.board.hexes.some((_, hex) => hex !== s.robber && hexHits(s, hex, threats[0]!));
}

/**
 * Van wie stelen: van wie de meeste open punten heeft (dus ook van wie bijna wint). Staan ze gelijk, dan
 * willekeurig, niet van wie de meeste kaarten heeft: dat trof steeds wie spaart (vaak een mens).
 */
export function stealFrom<T extends { victim: PlayerId }>(s: GameState, steals: T[], random: Random): T | null {
  return best(steals, (a) => publicPoints(s, a.victim), random);
}

export function robberHurtsMe(s: GameState, p: PlayerId): boolean {
  const g = getGraph(s);
  return g.hexes[s.robber]!.vertices.some((v) => s.vertices[v]?.owner === p) && s.board.hexes[s.robber]!.number !== null;
}

export function knightWinsArmy(s: GameState, p: PlayerId): boolean {
  const mine = knightsPlayed(s, p) + 1;
  const holder = s.largestArmyHolder;
  return mine >= LARGEST_ARMY_MINIMUM && holder !== p && (holder === null || mine > knightsPlayed(s, holder));
}

export function totalCards(s: GameState, p: PlayerId): number {
  const hand = s.players[p]!.hand;
  return RESOURCES.reduce((n, r) => n + hand[r], 0);
}

export function best<T>(items: T[], score: (item: T) => number, random: Random): T | null {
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
