/**
 * Trainingsmodus: wat de ultra-bot nu zou doen, en waarom, in gewone taal.
 *
 * De zet is precies die van de ultra-bot (`chooseUltraAction`); de uitleg gebruikt
 * dezelfde afwegingen (opbrengst in kansstipjes, het doel waarvoor je spaart, de
 * koploper, handbeheer). Net als de bot alleen met informatie die de speler aan
 * tafel ook heeft: de eigen hand, het open bord en het aantal kaarten van anderen.
 */
import { otherVertex } from '../board/graph.js';
import { legalActions, mustDiscard } from '../legal.js';
import { COSTS, emptyResources, hasResources } from '../resources.js';
import { getGraph, isTradeRequest, LONGEST_ROAD_MINIMUM, publicPoints, tradeRatio } from '../rules.js';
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
import { createRandom } from './random.js';
import { isSpot, knightWinsArmy, missingFor, production, robberHurtsMe, totalCards, type Goal } from './simple.js';
import {
  chooseGoal,
  chooseUltraAction,
  judgeTrade,
  longestGain,
  nearWin,
  openingValue,
  roadRaceOpen,
  spotValue,
} from './ultra.js';

export interface Advice {
  /** Wat de ultra-bot nu zou doen; `null` = even wachten (bijv. op antwoorden op je ruilvoorstel). */
  action: Action | null;
  /** Wat te doen, in één zin: "Bouw een stad bij 8 graan en 5 erts." */
  title: string;
  /** Waarom, in een paar korte zinnen. */
  reasons: string[];
  /** Waar je in je beurt voor spaart (en wat je nog mist), of `null`. */
  plan: string | null;
}

const NL: Record<Resource, string> = { wood: 'hout', brick: 'baksteen', wool: 'wol', grain: 'graan', ore: 'erts' };
const GOAL_NL: Record<Goal, string> = { city: 'een stad', settlement: 'een dorp', devCard: 'een ontwikkelingskaart', road: 'een weg' };
const COST: Record<Goal, Partial<ResourceCount>> = { city: COSTS.city, settlement: COSTS.settlement, devCard: COSTS.devCard, road: COSTS.road };

const pips = (n: number | null) => (n === null ? 0 : 6 - Math.abs(7 - n));

/** "a", "a en b", "a, b en c". */
function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} en ${items.at(-1)}`;
}

/** "2 hout en 1 erts". */
function cards(count: Partial<ResourceCount>): string {
  return list(RESOURCES.filter((r) => (count[r] ?? 0) > 0).map((r) => `${count[r]} ${NL[r]}`));
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Waarom een ruil (jij krijgt `gets`, je geeft `gives`) wel of niet goed is, in één zin (`judgeTrade`). */
function tradeReason(s: GameState, p: PlayerId, gets: ResourceCount, gives: ResourceCount, partner: PlayerId, from: string): string {
  const { why } = judgeTrade(s, p, gets, gives, partner);
  const goal = chooseGoal(s, p);
  switch (why) {
    case 'build': {
      const hand = { ...s.players[p]!.hand };
      for (const r of RESOURCES) hand[r] += gets[r] - gives[r];
      const what = hasResources(hand, COSTS.city) && !hasResources(s.players[p]!.hand, COSTS.city) ? 'een stad' : 'een dorp';
      return `Daarmee kun je ${what} bouwen.`;
    }
    case 'closer':
      return `Zo kom je dichter bij ${GOAL_NL[goal]}.`;
    case 'generous':
      return 'Je krijgt meer kaarten dan je geeft, en je geeft alleen wat je over hebt.';
    case 'useful':
      return 'Dat kun je goed gebruiken voor een ander gebouw, en je geeft niets weg wat je nodig hebt.';
    case 'nearWin':
      return `${from} staat met ${publicPoints(s, partner)} punten bijna te winnen: help die niet.`;
    case 'unfair':
      return 'Je geeft meer dan je krijgt.';
    case 'needed':
      return `${capital(cards(gives))} heb je zelf nodig voor ${GOAL_NL[goal]}.`;
    case 'missing':
      return `Je hebt geen ${cards(gives)}.`;
    default:
      return 'Het brengt je niet dichter bij wat je wilt bouwen.';
  }
}

/** De tegels rond een hoekpunt, de beste eerst: "8 graan, 6 en 4 hout en 5 erts". */
export function spotText(s: GameState, v: VertexId): string {
  const byResource = new Map<Resource, number[]>();
  for (const t of tilesAt(s, v).sort((a, b) => pips(b.number) - pips(a.number))) {
    byResource.set(t.resource, [...(byResource.get(t.resource) ?? []), t.number]);
  }
  const parts = [...byResource].map(([r, numbers]) => `${list(numbers.map(String))} ${NL[r]}`);
  return parts.length > 0 ? list(parts) : 'de kust';
}

function tilesAt(s: GameState, v: VertexId): { hex: HexId; resource: Resource; number: number }[] {
  return getGraph(s).vertices[v]!.hexes.flatMap((hex) => {
    const tile = s.board.hexes[hex]!;
    const resource = TERRAIN_RESOURCE[tile.terrain];
    return resource && tile.number !== null ? [{ hex, resource, number: tile.number }] : [];
  });
}

/** Kansstipjes van een hoekpunt: hoe vaak de getallen eromheen vallen (van 36 worpen). */
export const spotPips = (s: GameState, v: VertexId) => tilesAt(s, v).reduce((n, t) => n + pips(t.number), 0);

/** "de graantegel met de 6". */
export function hexText(s: GameState, h: HexId): string {
  const tile = s.board.hexes[h]!;
  const resource = TERRAIN_RESOURCE[tile.terrain];
  return resource && tile.number !== null ? `de ${NL[resource]}tegel met de ${tile.number}` : 'de woestijn';
}

function portText(s: GameState, v: VertexId): string | null {
  const g = getGraph(s);
  const port = s.board.ports.find((pt) => g.edges[pt.edge]!.vertices.includes(v));
  if (!port) return null;
  return port.type === 'generic' ? 'een 3:1-haven' : `een haven voor ${NL[port.type]} (2:1)`;
}

/** Grondstoffen die deze plek oplevert en die je nu nog nergens van krijgt. */
function newResources(s: GameState, p: PlayerId, v: VertexId): Resource[] {
  const have = production(s, p);
  return [...new Set(tilesAt(s, v).map((t) => t.resource))].filter((r) => have[r] === 0);
}

/** Waar een weg naartoe leidt: de beste vrije plek op één of twee stappen (zoals de bot rekent). */
function roadTarget(s: GameState, e: EdgeId, p: PlayerId): VertexId | null {
  const g = getGraph(s);
  let target: VertexId | null = null;
  let bestValue = 0;
  for (const v of g.edges[e]!.vertices) {
    if (s.vertices[v] && s.vertices[v]!.owner !== p) continue;
    if (isSpot(s, v) && spotValue(s, v, p) > bestValue) {
      bestValue = spotValue(s, v, p);
      target = v;
    }
    for (const next of g.vertices[v]!.edges) {
      if (next === e || (s.edges[next] !== null && s.edges[next] !== p)) continue;
      const u = otherVertex(g, next, v);
      if (isSpot(s, u) && spotValue(s, u, p) * 0.6 > bestValue) {
        bestValue = spotValue(s, u, p) * 0.6;
        target = u;
      }
    }
  }
  return target;
}

function planText(s: GameState, p: PlayerId): string {
  const goal = chooseGoal(s, p);
  const missing = cards(missingFor(s, p, goal));
  return missing ? `Je spaart voor ${GOAL_NL[goal]}: je mist nog ${missing}.` : `Je kunt ${GOAL_NL[goal]} al betalen.`;
}

const lowestPoints = (s: GameState) => Math.min(...s.players.map((pl) => publicPoints(s, pl.id)));

function tooManyCards(s: GameState, p: PlayerId): string | null {
  const total = totalCards(s, p);
  return total > s.config.discardLimit
    ? `Je hebt ${total} kaarten: valt er een 7, dan moet je de helft afleggen. Geef ze liever nu uit.`
    : null;
}

function knightReasons(s: GameState, p: PlayerId): string[] {
  if (robberHurtsMe(s, p)) return [`De rover staat op ${hexText(s, s.robber)}, naast jouw gebouw: met je ridder haal je hem weg.`];
  if (knightWinsArmy(s, p)) return ['Met deze ridder krijg je de grootste riddermacht: 2 punten.'];
  return ['Elke ridder telt mee voor de grootste riddermacht, en je mag iemand een kaart afpakken.'];
}

/** Waarvoor helpt het krijgen van `r` (voor bankruil en monopolie)? Het doel, of een ander dat `r` nodig heeft. */
function goalNeeding(s: GameState, p: PlayerId, r: Resource): Goal {
  const goal = chooseGoal(s, p);
  if (missingFor(s, p, goal)[r] > 0) return goal;
  return (['city', 'settlement', 'devCard', 'road'] as Goal[]).find((g) => missingFor(s, p, g)[r] > 0) ?? goal;
}

/**
 * Het advies van de ultra-bot voor speler `p`, of `null` als die nu niets hoeft te doen.
 * `names`: namen van de spelers (voor de uitleg).
 */
export function adviseAction(s: GameState, p: PlayerId, names: readonly string[] = []): Advice | null {
  const toDiscard = mustDiscard(s, p);
  if (toDiscard === 0 && legalActions(s, p).length === 0) return null;
  // Vaste toevalsbron per stand: bij gelijke keuzes blijft het advies hetzelfde.
  const action = chooseUltraAction(s, p, createRandom(s.version * 31 + p + 1));
  const name = (q: PlayerId) => names[q] ?? `speler ${q + 1}`;
  const myTurn = s.currentPlayer === p && (s.phase === 'main' || s.phase === 'roll');
  const advice = (title: string, reasons: (string | null | false)[], plan = myTurn ? planText(s, p) : null): Advice => ({
    action,
    title,
    reasons: reasons.filter((r): r is string => typeof r === 'string' && r.length > 0),
    plan,
  });

  if (!action) {
    if (s.tradeOffer?.from === p) {
      return advice('Wacht op antwoorden op je ruilvoorstel.', ['Wie meedoet of een goed tegenbod doet, kies je daarna.']);
    }
    return advice('Even afwachten.', []);
  }

  switch (action.type) {
    case 'placeSettlement': {
      const v = action.vertex;
      const fresh = newResources(s, p, v);
      const port = portText(s, v);
      if (s.phase === 'setupSettlement') {
        const first = !s.vertices.some((b) => b?.owner === p);
        // Ook goed: de beste andere plek die op andere tegels ligt (niet de buurhoek met dezelfde tegels).
        const others = legalActions(s, p)
          .filter((a): a is Extract<Action, { type: 'placeSettlement' }> => a.type === 'placeSettlement' && a.vertex !== v)
          .filter((a) => spotText(s, a.vertex) !== spotText(s, v))
          .sort((a, b) => openingValue(s, b.vertex, p) - openingValue(s, a.vertex, p));
        return advice(
          `Zet je ${first ? 'eerste' : 'tweede'} dorp bij ${spotText(s, v)}.`,
          [
            `Samen ${spotPips(s, v)} kansstipjes: hoe meer stipjes, hoe vaker die getallen vallen (6 en 8 het vaakst).`,
            first ? 'Het is de beste vrije plek: veel opbrengst en verschillende grondstoffen.' : null,
            !first && fresh.length > 0 ? `Je krijgt er ${list(fresh.map((r) => NL[r]))} bij, wat je eerste dorp niet oplevert.` : null,
            !first && fresh.some((r) => r === 'wood' || r === 'brick') ? 'Hout en baksteen heb je nodig voor wegen en dorpen.' : null,
            port && `Met ${port} ruil je goedkoper met de bank.`,
            others[0] && `Ook goed: bij ${spotText(s, others[0].vertex)}.`,
          ],
          null,
        );
      }
      return advice(
        `Bouw een dorp bij ${spotText(s, v)}.`,
        [
          `Een dorp is 1 punt en levert ${spotPips(s, v)} kansstipjes op.`,
          fresh.length > 0 && `Je krijgt er ${list(fresh.map((r) => NL[r]))} bij.`,
          port && `Met ${port} ruil je daarna goedkoper.`,
        ],
        null,
      );
    }

    case 'buildCity':
      return advice(
        `Bouw een stad bij ${spotText(s, action.vertex)}.`,
        [
          `Een stad is 2 punten (een dorp 1) en levert dubbel op: hier ${spotPips(s, action.vertex)} kansstipjes extra.`,
          'Steden eerst: zo kom je het snelst aan punten.',
        ],
        null,
      );

    case 'placeRoad': {
      const target = roadTarget(s, action.edge, p);
      const longer = roadRaceOpen(s, p) && longestGain(s, action.edge, p) > 0;
      const setup = s.phase === 'setupRoad';
      const title = target !== null
        ? `Leg ${setup ? 'je' : 'een'} weg richting ${spotText(s, target)}.`
        : `Leg ${setup ? 'je' : 'een'} weg op de aangegeven plek.`;
      return advice(
        title,
        [
          target !== null && 'Daar is een goede vrije plek voor een volgend dorp.',
          longer && `De weg maakt je route langer: de langste route (minstens ${LONGEST_ROAD_MINIMUM} wegen) is 2 punten waard.`,
          s.phase === 'roadBuilding' && 'Deze weg is gratis (stratenbouw).',
          s.phase === 'main' && tooManyCards(s, p),
        ],
        null,
      );
    }

    case 'rollDice': {
      const hasKnight = legalActions(s, p).some((a) => a.type === 'playKnight');
      return advice('Gooi de dobbelstenen.', [hasKnight && 'Je ridder kun je bewaren: je hebt de grootste riddermacht al ruim.']);
    }

    case 'playKnight':
      return advice(s.phase === 'roll' ? 'Speel eerst je ridder, dan gooien.' : 'Speel je ridder.', knightReasons(s, p));

    case 'moveRobber': {
      const g = getGraph(s);
      const owners = [...new Set(g.hexes[action.hex]!.vertices.flatMap((v) => (s.vertices[v] ? [s.vertices[v]!.owner] : [])))];
      const victims = owners.filter((q) => q !== p);
      const leaderPoints = Math.max(...s.players.filter((pl) => pl.id !== p).map((pl) => publicPoints(s, pl.id)));
      // Alleen "staat voor" als die echt meer punten heeft dan een ander.
      const leader = leaderPoints > lowestPoints(s) ? victims.find((q) => publicPoints(s, q) === leaderPoints) : undefined;
      const number = s.board.hexes[action.hex]!.number;
      return advice(`Zet de rover op ${hexText(s, action.hex)}.`, [
        victims.length > 0 && `Daar ${victims.length === 1 ? 'staat' : 'staan'} ${list(victims.map(name))}.`,
        leader !== undefined && `${name(leader)} staat voor met ${leaderPoints} punten: die rem je af.`,
        pips(number) >= 4 && `Een ${number} valt vaak: dat kost veel opbrengst.`,
        !owners.includes(p) && 'Jij hebt daar zelf niets staan.',
      ]);
    }

    case 'steal': {
      const victim = action.victim;
      const pts = publicPoints(s, victim);
      const count = totalCards(s, victim);
      const leads = pts > lowestPoints(s) && s.players.every((pl) => pl.id === p || publicPoints(s, pl.id) <= pts);
      const tied = legalActions(s, p).some((a) => a.type === 'steal' && a.victim !== victim && publicPoints(s, a.victim) === pts);
      return advice(`Steel van ${name(victim)}.`, [
        `${name(victim)} heeft ${pts} ${pts === 1 ? 'punt' : 'punten'} en ${count} ${count === 1 ? 'kaart' : 'kaarten'}.`,
        leads
          ? 'Wie het dichtst bij winnen is, rem je zo het meest af.'
          : tied
            ? 'Ze staan gelijk: dan maakt het weinig uit van wie je steelt.'
            : 'Van wie hier staat, heeft die de meeste punten.',
      ]);
    }

    case 'discard': {
      const goal = chooseGoal(s, p);
      const keep = cards(Object.fromEntries(RESOURCES.map((r) => [r, Math.min(s.players[p]!.hand[r], COST[goal][r] ?? 0)])));
      return advice(
        `Leg af: ${cards(action.resources)}.`,
        [
          keep ? `Je spaart voor ${GOAL_NL[goal]}: daarvoor houd je ${keep} vast.` : `Je spaart voor ${GOAL_NL[goal]}.`,
          action.resources.grain || action.resources.ore
            ? 'Leg af waar je het meest van hebt.'
            : 'Leg af waar je het meest van hebt; graan en erts (voor steden) houd je het liefst.',
        ],
        null,
      );
    }

    case 'buyDevCard': {
      const tooMany = tooManyCards(s, p);
      return advice(
        'Koop een ontwikkelingskaart.',
        [tooMany ?? 'Voor een stad of dorp mis je nog te veel. Een kaart kan een ridder, een punt of een handige actie zijn.'],
        null,
      );
    }

    case 'playRoadBuilding':
      return advice('Speel stratenbouw: twee gratis wegen.', [
        'Daarmee kom je dichter bij een goede vrije plek voor een dorp.',
        roadRaceOpen(s, p) && 'En je route wordt langer: de langste route is 2 punten waard.',
      ]);

    case 'playYearOfPlenty': {
      const hand = { ...s.players[p]!.hand };
      for (const r of action.resources) hand[r]++;
      const goal = chooseGoal(s, p);
      const done = hasResources(hand, COSTS.city) ? 'een stad' : hasResources(hand, COSTS.settlement) ? 'een dorp' : null;
      const take = action.resources[0] === action.resources[1] ? `2 ${NL[action.resources[0]]}` : list(action.resources.map((r) => NL[r]));
      return advice(`Speel uitvinding en neem ${take}.`, [
        done ? `Daarmee kun je meteen ${done} bouwen.` : `Dat brengt je dichter bij ${GOAL_NL[goal]}.`,
      ]);
    }

    case 'playMonopoly': {
      const r = action.resource;
      const goal = goalNeeding(s, p, r);
      return advice(`Speel monopolie op ${NL[r]}.`, [
        `De anderen krijgen veel ${NL[r]} binnen (naar waar ze bouwen): er valt waarschijnlijk veel te halen.`,
        missingFor(s, p, goal)[r] > 0 ? `${capital(NL[r])} heb je nodig voor ${GOAL_NL[goal]}.` : 'Wat je over hebt, ruil je daarna met de bank.',
      ]);
    }

    case 'bankTrade': {
      const ratio = tradeRatio(s, p, action.give);
      const goal = goalNeeding(s, p, action.receive);
      return advice(`Ruil ${ratio} ${NL[action.give]} met de bank voor 1 ${NL[action.receive]}.`, [
        `${capital(NL[action.receive])} heb je nodig voor ${GOAL_NL[goal]}; ${NL[action.give]} heb je over.`,
        ratio < 4 && `Dankzij je haven kost het maar ${ratio} kaarten.`,
        tooManyCards(s, p),
      ]);
    }

    case 'offerTrade': {
      const goal = chooseGoal(s, p);
      const excluded = s.players.map((pl) => pl.id).filter((q) => q !== p && action.to && !action.to.includes(q));
      return advice(`Stel een ruil voor: ${cards(action.give)} voor ${cards(action.receive)}.`, [
        `Je mist nog maar één kaart voor ${GOAL_NL[goal]}.`,
        excluded.length > 0 && `Niet aan ${list(excluded.map(name))}: ${excluded.length === 1 ? 'die staat' : 'die staan'} bijna te winnen.`,
        'Een eerlijke ruil van één tegen één wordt vaak aangenomen.',
      ]);
    }

    case 'confirmTrade': {
      const offer = s.tradeOffer;
      const partner = action.partner;
      const countered = offer?.responses[partner] === 'countered';
      const willing = offer?.responses.filter((r) => r === 'accepted' || r === 'countered').length ?? 0;
      const bid = offer && isTradeRequest(offer) ? 'bod' : 'tegenbod';
      return advice(`Ruil met ${name(partner)}.`, [
        countered ? `Het ${bid} van ${name(partner)} is goed genoeg.` : `${name(partner)} neemt je voorstel aan.`,
        willing > 1 && 'Kies wie de minste punten heeft: zo help je de koploper niet.',
      ]);
    }

    case 'cancelTrade':
      return advice('Trek je ruilvoorstel in.', ['Niemand neemt het aan, en de tegenbiedingen helpen je niet.']);

    case 'counterTrade': {
      const offer = s.tradeOffer;
      const from = offer ? name(offer.from) : 'de ander';
      const full = (c: Partial<ResourceCount>): ResourceCount => ({ ...emptyResources(), ...c });
      const helps = offer ? tradeReason(s, p, full(action.receive), full(action.give), offer.from, from) : null;
      // Op een vraag ("ik wil een steen"): zeg wat je ervoor wilt hebben.
      if (!offer || isTradeRequest(offer)) {
        return advice(`Geef ${from} ${cards(action.give)}, als je er ${cards(action.receive)} voor krijgt.`, [
          helps,
          `${from} beslist daarna of het die ruil waard is.`,
        ], null);
      }
      // Op een aanbod: waarom niet zo, en wat wel.
      return advice(`Doe ${from} een tegenbod: ${cards(action.give)} voor ${cards(action.receive)}.`, [
        tradeReason(s, p, offer.give, offer.receive, offer.from, from),
        helps,
        `${from} beslist daarna of het die ruil waard is.`,
      ], null);
    }

    case 'respondTrade': {
      const offer = s.tradeOffer;
      if (!offer) return advice(action.accept ? 'Neem het aanbod aan.' : 'Sla het aanbod af.', [], null);
      const from = name(offer.from);
      if (isTradeRequest(offer)) {
        const has = hasResources(s.players[p]!.hand, offer.receive);
        const reason = !has
          ? `Je hebt geen ${cards(offer.receive)}.`
          : nearWin(s, offer.from)
            ? `${from} staat met ${publicPoints(s, offer.from)} punten bijna te winnen: help die niet.`
            : 'Er is niets wat je ervoor terug kunt vragen dat je verder helpt.';
        return advice(`Zeg nee tegen de vraag van ${from}.`, [reason], null);
      }
      const reason = tradeReason(s, p, offer.give, offer.receive, offer.from, from);
      if (action.accept) return advice(`Neem het aanbod van ${from} aan.`, [reason], null);
      return advice(`Sla het aanbod van ${from} af.`, [
        reason,
        !nearWin(s, offer.from) && 'Er is ook geen tegenbod dat je verder helpt.',
      ], null);
    }

    case 'endTurn':
      if (s.phase === 'specialBuild') return advice('Klaar met bouwen.', ['Er is nu niets wat de moeite waard is om te bouwen.'], null);
      return advice('Beëindig je beurt.', [
        totalCards(s, p) > 0 && totalCards(s, p) <= s.config.discardLimit && 'Je kaarten houd je: zo spaar je verder.',
      ]);

    default:
      return advice('Doe de aangegeven zet.', []);
  }
}
