/**
 * Terugblik na afloop: de ultra-bot speelt het spel na en zet per speler op een rij wat
 * **pech** was en wat aan **eigen keuzes** lag. Alles in kaarten: wat je gemiddeld had
 * gekregen, zodat pech en keuzes naast elkaar te leggen zijn.
 *
 * Pech, buiten je macht:
 * - de dobbelstenen: gekregen kaarten tegenover wat je gebouwen gemiddeld opleveren;
 * - de rover die anderen op je tegels zetten;
 * - kaarten die anderen stalen of met een monopolie pakten;
 * - afleggen bij een 7 die je in je eigen beurt niet kon voorkomen.
 *
 * Eigen keuzes, met wat het kostte:
 * - een startplek met duidelijk minder kansstipjes dan de beste plek (zoals de bot kiest);
 * - een stad of dorp dat je kon bouwen, maar liet liggen (de opbrengst tot je wél bouwde);
 * - je beurt eindigen met te veel kaarten terwijl je nog iets kon kopen, en dan afleggen bij een 7;
 * - de rover op je eigen tegel zetten;
 * - een ridder laten liggen terwijl de rover op jouw tegel stond;
 * - ontwikkelingskaarten die je aan het eind nog had (en had kunnen spelen).
 */
import { applyAction } from '../game.js';
import { legalActions } from '../legal.js';
import { getGraph } from '../rules.js';
import {
  TERRAIN_RESOURCE,
  type Action,
  type DevCardType,
  type GameEvent,
  type GameState,
  type HexId,
  type PlayerId,
  type Resource,
  type VertexId,
} from '../types.js';
import { hexText, spotPips, spotText } from './advice.js';
import { production, robberHurtsMe, totalCards } from './simple.js';
import { openingValue } from './ultra.js';

/** Eén zet uit het spel: wie, en wat. */
export interface LoggedAction {
  player: PlayerId;
  action: Action;
}

export type LuckKind = 'dice' | 'robber' | 'stolen' | 'discard' | 'monopoly';
export type ChoiceKind = 'opening' | 'city' | 'settlement' | 'hand' | 'ownRobber' | 'knight' | 'devCards';

export interface ReviewItem<K extends string = string> {
  kind: K;
  /** Beurt waarin het speelde (0 = opbouw). */
  turn: number;
  title: string;
  detail: string;
  /** In hele kaarten: positief = in je voordeel, negatief = kostte je. */
  cards: number;
}

/** Vooral pech, vooral eigen keuzes, allebei, weinig van beide, of juist geluk. */
export type ReviewVerdict = 'pech' | 'keuzes' | 'beide' | 'weinig' | 'geluk';

export interface PlayerReview {
  player: PlayerId;
  /** Kaarten uit dobbelworpen: gekregen, en wat je gebouwen gemiddeld hadden opgeleverd. */
  dice: { got: number; expected: number };
  /** Netto geluk in kaarten (som van `luckItems`; negatief = pech). */
  luck: number;
  /** Wat eigen keuzes naar schatting kostten, in kaarten (≥ 0; som van `choiceItems`). */
  choices: number;
  verdict: ReviewVerdict;
  /** "Vooral pech". */
  headline: string;
  /** Eén zin met de getallen. */
  summary: string;
  /** Pech en geluk; de dobbelstenen staan altijd vooraan. */
  luckItems: ReviewItem<LuckKind>[];
  /** Eigen keuzes, de duurste eerst. */
  choiceItems: ReviewItem<ChoiceKind>[];
}

export interface GameReview {
  /** Aantal dobbelworpen in het spel. */
  rolls: number;
  players: PlayerReview[];
}

const NL: Record<Resource, string> = { wood: 'hout', brick: 'baksteen', wool: 'wol', grain: 'graan', ore: 'erts' };
const CARD_NL: Record<Exclude<DevCardType, 'victoryPoint'>, string> = {
  knight: 'ridder',
  roadBuilding: 'stratenbouw',
  yearOfPlenty: 'uitvinding',
  monopoly: 'monopolie',
};
/** Wat een ontwikkelingskaart kost. */
const DEV_CARD_PRICE = 3;

/** Kans dat een getal valt bij één worp. */
const chance = (n: number) => (6 - Math.abs(7 - n)) / 36;
const cardsText = (n: number) => (n === 1 ? '1 kaart' : `${n} kaarten`);
const decimal = (x: number) => String(Math.round(x * 10) / 10).replace('.', ',');

/** "a", "a en b", "a, b en c". */
function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} en ${items.at(-1)}`;
}

/** Grondstoffen rond een hoekpunt. */
function resourcesAt(s: GameState, v: VertexId): Set<Resource> {
  const result = new Set<Resource>();
  for (const h of getGraph(s).vertices[v]!.hexes) {
    const r = TERRAIN_RESOURCE[s.board.hexes[h]!.terrain];
    if (r) result.add(r);
  }
  return result;
}

/** Per speler, per tegel: hoeveel kaarten een worp op die tegel oplevert (dorp 1, stad 2). */
function yields(s: GameState): number[][] {
  const g = getGraph(s);
  const result = s.players.map(() => new Array<number>(s.board.hexes.length).fill(0));
  s.vertices.forEach((b, v) => {
    if (!b) return;
    for (const h of g.vertices[v]!.hexes) if (s.board.hexes[h]!.number !== null) result[b.owner]![h]! += b.kind === 'city' ? 2 : 1;
  });
  return result;
}

const canClearRobber = (s: GameState, p: PlayerId) => robberHurtsMe(s, p) && legalActions(s, p).some((a) => a.type === 'playKnight');

interface Missed {
  turn: number;
  where: string;
  pips: number;
  cost: number;
}

interface Opening {
  first: boolean;
  chosen: string;
  best: string;
  chosenPips: number;
  bestPips: number;
  fresh: Resource[];
  cost: number;
}

interface Tally {
  got: number;
  expected: number;
  /** Per getal (2–12): gekregen en gemiddeld te verwachten kaarten. */
  byNumber: { got: number; expected: number }[];
  blocked: number;
  blockedRolls: number;
  blockedBy: number[];
  stolenBy: number[];
  discardLuck: number;
  monopolyBy: number[];
  choices: ReviewItem<ChoiceKind>[];
  openings: Opening[];
  city: Missed | null;
  settlement: Missed | null;
  /** Beurt geëindigd met te veel kaarten terwijl er nog iets te kopen viel. */
  risk: { turn: number; cards: number; discarded: number } | null;
  ownRobber: { turn: number; hex: HexId; cost: number } | null;
  knight: { turn: number; hex: HexId; cost: number } | null;
}

function newTally(players: number): Tally {
  return {
    got: 0,
    expected: 0,
    byNumber: Array.from({ length: 13 }, () => ({ got: 0, expected: 0 })),
    blocked: 0,
    blockedRolls: 0,
    blockedBy: new Array<number>(players).fill(0),
    stolenBy: new Array<number>(players).fill(0),
    discardLuck: 0,
    monopolyBy: new Array<number>(players).fill(0),
    choices: [],
    openings: [],
    city: null,
    settlement: null,
    risk: null,
    ownRobber: null,
    knight: null,
  };
}

/**
 * Speel het spel na vanaf de beginstand en geef per speler de terugblik. `null` als het
 * logboek niet bij de beginstand past (een zet wordt geweigerd).
 */
export function reviewGame(initial: GameState, log: readonly LoggedAction[], names: readonly string[] = []): GameReview | null {
  const n = initial.config.playerCount;
  const tallies = Array.from({ length: n }, () => newTally(n));
  const rolledCount = new Array<number>(13).fill(0);
  let rolls = 0;
  let robberBy: PlayerId | null = null;
  let s = initial;
  const name = (q: PlayerId) => names[q] ?? `speler ${q + 1}`;

  const finishCity = (q: PlayerId, builtOn: number | null) => {
    const m = tallies[q]!.city;
    tallies[q]!.city = null;
    const cost = Math.round(m?.cost ?? 0);
    if (!m || cost < 1) return;
    tallies[q]!.choices.push({
      kind: 'city',
      turn: m.turn,
      title: 'Stad laten liggen',
      detail:
        `Je kon in beurt ${m.turn} een stad bouwen bij ${m.where}, maar je eindigde je beurt. ` +
        `${builtOn === null ? 'Daarna bouwde je geen stad meer' : `Je volgende stad kwam pas in beurt ${builtOn}`}: zo'n ${cardsText(cost)} opbrengst gemist.`,
      cards: -cost,
    });
  };
  const finishSettlement = (q: PlayerId, builtOn: number | null) => {
    const m = tallies[q]!.settlement;
    tallies[q]!.settlement = null;
    const cost = Math.round(m?.cost ?? 0);
    if (!m || cost < 1) return;
    tallies[q]!.choices.push({
      kind: 'settlement',
      turn: m.turn,
      title: 'Dorp laten liggen',
      detail:
        `Je kon in beurt ${m.turn} een dorp bouwen bij ${m.where}, maar je eindigde je beurt. ` +
        `${builtOn === null ? 'Daarna bouwde je geen dorp meer' : `Je volgende dorp kwam pas in beurt ${builtOn}`}: zo'n ${cardsText(cost)} opbrengst gemist.`,
      cards: -cost,
    });
  };
  const finishRisk = (q: PlayerId) => {
    const r = tallies[q]!.risk;
    tallies[q]!.risk = null;
    if (!r || r.discarded === 0) return;
    tallies[q]!.choices.push({
      kind: 'hand',
      turn: r.turn,
      title: 'Te veel kaarten bij een 7',
      detail: `Je eindigde beurt ${r.turn} met ${r.cards} kaarten, terwijl je nog iets kon bouwen of kopen. Na een 7 moest je er ${r.discarded} afleggen.`,
      cards: -r.discarded,
    });
  };
  const finishRobber = (state: GameState) => {
    for (const t of tallies) {
      const own = t.ownRobber;
      t.ownRobber = null;
      if (own && Math.round(own.cost) >= 1) {
        const cost = Math.round(own.cost);
        t.choices.push({
          kind: 'ownRobber',
          turn: own.turn,
          title: 'Rover op je eigen tegel',
          detail: `Je zette de rover in beurt ${own.turn} op ${hexText(state, own.hex)}, naast je eigen gebouw. Dat kostte je zelf zo'n ${cardsText(cost)}.`,
          cards: -cost,
        });
      }
      const knight = t.knight;
      t.knight = null;
      if (knight && Math.round(knight.cost) >= 1) {
        const cost = Math.round(knight.cost);
        t.choices.push({
          kind: 'knight',
          turn: knight.turn,
          title: 'Ridder bleef liggen',
          detail: `Vanaf beurt ${knight.turn} stond de rover op ${hexText(state, knight.hex)}, naast jouw gebouw, terwijl je een ridder had om hem weg te zetten. Zo miste je zo'n ${cardsText(cost)}.`,
          cards: -cost,
        });
      }
    }
  };

  const onRoll = (before: GameState, roll: number, gains: GameEvent | undefined) => {
    rolls++;
    rolledCount[roll]!++;
    const perHex = yields(before);
    tallies.forEach((t, q) => {
      let blocked = 0;
      perHex[q]!.forEach((w, h) => {
        if (w === 0) return;
        const number = before.board.hexes[h]!.number!;
        const value = chance(number) * w;
        if (h === before.robber) blocked += value;
        else {
          t.expected += value;
          t.byNumber[number]!.expected += value;
        }
      });
      const got = gains?.type === 'resourcesProduced' ? Object.values(gains.gains[q]!).reduce((a, b) => a + b, 0) : 0;
      t.got += got;
      t.byNumber[roll]!.got += got;
      if (blocked > 0) {
        if (robberBy === q && t.ownRobber) t.ownRobber.cost += blocked;
        else if (t.knight) t.knight.cost += blocked;
        else {
          t.blocked += blocked;
          t.blockedRolls++;
          if (robberBy !== null) t.blockedBy[robberBy]! += blocked;
        }
      }
      if (t.city) t.city.cost += t.city.pips / 36;
      if (t.settlement) t.settlement.cost += t.settlement.pips / 36;
      for (const o of t.openings) o.cost += (o.bestPips - o.chosenPips) / 36;
    });
  };

  for (const { player: q, action } of log) {
    const before = s;
    const t = tallies[q];
    if (!t) return null;

    // Keuzes vóór de zet, met de stand zoals de speler die zag.
    if (action.type === 'placeSettlement' && before.phase === 'setupSettlement') {
      const options = legalActions(before, q).flatMap((a) => (a.type === 'placeSettlement' ? [a.vertex] : []));
      let best = action.vertex;
      for (const v of options) if (openingValue(before, v, q) > openingValue(before, best, q)) best = v;
      const chosenPips = spotPips(before, action.vertex);
      const bestPips = spotPips(before, best);
      if (openingValue(before, best, q) - openingValue(before, action.vertex, q) >= 1.5 && bestPips - chosenPips >= 2) {
        const have = production(before, q);
        const chosen = resourcesAt(before, action.vertex);
        const fresh = [...resourcesAt(before, best)].filter((r) => !chosen.has(r) && have[r] === 0);
        t.openings.push({
          first: !before.vertices.some((b) => b?.owner === q),
          chosen: spotText(before, action.vertex),
          best: spotText(before, best),
          chosenPips,
          bestPips,
          fresh,
          cost: 0,
        });
      }
    }
    if (action.type === 'rollDice' && !t.knight && canClearRobber(before, q)) {
      t.knight = { turn: before.turn, hex: before.robber, cost: 0 };
    }
    if (action.type === 'endTurn' && before.phase === 'main') {
      if (!t.knight && canClearRobber(before, q)) t.knight = { turn: before.turn, hex: before.robber, cost: 0 };
      const legal = legalActions(before, q);
      const bestSpot = (type: 'buildCity' | 'placeSettlement') => {
        let best: VertexId | null = null;
        for (const a of legal) {
          if (a.type !== type) continue;
          if (best === null || spotPips(before, a.vertex) > spotPips(before, best)) best = a.vertex;
        }
        return best;
      };
      const city = t.city ? null : bestSpot('buildCity');
      if (city !== null) t.city = { turn: before.turn, where: spotText(before, city), pips: spotPips(before, city), cost: 0 };
      const settlement = t.settlement ? null : bestSpot('placeSettlement');
      if (settlement !== null) {
        t.settlement = { turn: before.turn, where: spotText(before, settlement), pips: spotPips(before, settlement), cost: 0 };
      }
      finishRisk(q);
      const cards = totalCards(before, q);
      const canSpend = legal.some((a) => a.type === 'buildCity' || a.type === 'placeSettlement' || a.type === 'placeRoad' || a.type === 'buyDevCard');
      if (cards > before.config.discardLimit && canSpend) t.risk = { turn: before.turn, cards, discarded: 0 };
    }

    const result = applyAction(before, q, action);
    if (!result.ok) return null;
    s = result.state;

    for (const e of result.events) {
      switch (e.type) {
        case 'diceRolled':
          onRoll(before, e.dice[0] + e.dice[1], result.events.find((x) => x.type === 'resourcesProduced'));
          break;
        case 'discarded': {
          const count = Object.values(e.resources).reduce((a, b) => a + b, 0);
          const risk = tallies[e.player]!.risk;
          if (risk) risk.discarded += count;
          else tallies[e.player]!.discardLuck += count;
          break;
        }
        case 'robberMoved':
          finishRobber(before);
          robberBy = e.player;
          if (robberHurtsMe(s, e.player)) tallies[e.player]!.ownRobber = { turn: before.turn, hex: e.hex, cost: 0 };
          break;
        case 'stolen':
          tallies[e.victim]!.stolenBy[e.thief]!++;
          break;
        case 'monopolyResolved':
          e.taken.forEach((k, victim) => {
            if (victim !== e.player && k > 0) tallies[victim]!.monopolyBy[e.player]! += k;
          });
          break;
        case 'cityBuilt':
          finishCity(e.player, before.turn);
          break;
        case 'settlementPlaced':
          if (before.phase !== 'setupSettlement') finishSettlement(e.player, before.turn);
          break;
        default:
          break;
      }
    }
  }

  // Wat nog openstaat bij het einde.
  finishRobber(s);
  for (let q = 0; q < n; q++) {
    finishCity(q, null);
    finishSettlement(q, null);
    finishRisk(q);
    const t = tallies[q]!;
    t.openings.forEach((o) => {
      const cost = Math.round(o.cost);
      if (cost < 1) return;
      const extra = o.fresh.length > 0 ? `, en ook ${list(o.fresh.map((r) => NL[r]))}` : '';
      t.choices.push({
        kind: 'opening',
        turn: 0,
        title: `Zwakke plek voor je ${o.first ? 'eerste' : 'tweede'} dorp`,
        detail:
          `Je koos ${o.chosen} (${o.chosenPips} kansstipjes). Bij ${o.best} had je ${o.bestPips} kansstipjes gehad${extra}. ` +
          `Over het hele spel scheelde dat zo'n ${cardsText(cost)}.`,
        cards: -cost,
      });
    });
    if (s.phase === 'gameOver' && s.winner !== q) {
      const unused = s.players[q]!.devCards.filter((c) => c.type !== 'victoryPoint' && c.boughtOnTurn + n < s.turn);
      if (unused.length > 0) {
        const kinds = new Map<string, number>();
        for (const c of unused) kinds.set(CARD_NL[c.type as keyof typeof CARD_NL], (kinds.get(CARD_NL[c.type as keyof typeof CARD_NL]) ?? 0) + 1);
        const what = list([...kinds].map(([label, k]) => (k === 1 ? `een ${label}` : `${k}× ${label}`)));
        const cost = unused.length * DEV_CARD_PRICE;
        t.choices.push({
          kind: 'devCards',
          turn: s.turn,
          title: unused.length === 1 ? 'Ongebruikte ontwikkelingskaart' : 'Ongebruikte ontwikkelingskaarten',
          detail: `Aan het eind had je nog ${what}, terwijl je ${unused.length === 1 ? 'hem' : 'ze'} eerder had kunnen spelen. Je betaalde er ${cardsText(cost)} voor.`,
          cards: -cost,
        });
      }
    }
  }

  // De rover, stelen, afleggen en monopolie treffen iedereen wel eens, en wie meer heeft
  // verliest meer. Pech is wat je méér kwijt was dan normaal bij jouw opbrengst (zoals het
  // aan deze tafel ging); minder dan normaal is geluk.
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const income = tallies.map((t) => t.got);
  const lost = {
    robber: tallies.map((t) => t.blocked),
    stolen: tallies.map((t) => sum(t.stolenBy)),
    discard: tallies.map((t) => t.discardLuck),
    monopoly: tallies.map((t) => sum(t.monopolyBy)),
  };
  /** Kaarten t.o.v. normaal (positief = minder kwijt dan normaal), en of het de moeite van noemen is. */
  const compare = (xs: number[], base: number[], q: PlayerId) => {
    const rate = sum(base) > 0 ? sum(xs) / sum(base) : 0;
    const normal = rate * base[q]!;
    const cards = Math.round(normal - xs[q]!) || 0;
    return { cards, show: Math.round(xs[q]!) > 0 || cards !== 0, normal: decimal(normal) };
  };

  const players = tallies.map((t, q): PlayerReview => {
    const luckItems: ReviewItem<LuckKind>[] = [diceItem(t, rolls, rolledCount)];
    const robber = compare(lost.robber, tallies.map((x) => x.expected + x.blocked), q);
    if (robber.show) {
      const blocked = Math.round(t.blocked);
      const by = t.blockedBy.reduce((best, v, p) => (v > (t.blockedBy[best] ?? 0) ? p : best), 0);
      const who = t.blockedBy[by]! > 0 ? `, het vaakst door ${name(by)}` : '';
      luckItems.push({
        kind: 'robber',
        turn: 0,
        title: blocked > 0 ? `De rover kostte je ${cardsText(blocked)}` : 'De rover liet je met rust',
        detail:
          (blocked > 0
            ? `De rover van anderen stond ${t.blockedRolls} worpen lang op jouw tegels${who}; zoveel hadden die tegels gemiddeld opgeleverd. `
            : 'De rover van anderen kostte je niets. ') + `Met jouw gebouwen is zo'n ${robber.normal} normaal.`,
        cards: robber.cards,
      });
    }
    const stolen = compare(lost.stolen, income, q);
    if (stolen.show) {
      const k = lost.stolen[q]!;
      const by = t.stolenBy.flatMap((c, p) => (c > 0 ? [`${name(p)} (${c})`] : []));
      luckItems.push({
        kind: 'stolen',
        turn: 0,
        title: k > 0 ? `${cardsText(k)} gestolen` : 'Niets van je gestolen',
        detail: `${k > 0 ? `Gestolen door ${list(by)}. ` : ''}Met zoveel kaarten als jij kreeg, is zo'n ${stolen.normal} normaal.`,
        cards: stolen.cards,
      });
    }
    // Afleggen: alleen pech als het meer was dan normaal én je het niet kon voorkomen. Wie
    // niets aflegt, heeft dat meestal aan zichzelf te danken (of had weinig kaarten): geen geluk.
    const discard = compare(lost.discard, income, q);
    if (t.discardLuck > 0) {
      luckItems.push({
        kind: 'discard',
        turn: 0,
        title: `${cardsText(t.discardLuck)} afgelegd bij een 7`,
        detail: `Je had toen meer dan ${s.config.discardLimit} kaarten, maar in je eigen beurt kon je ze niet kwijt. Met zoveel kaarten als jij kreeg, is zo'n ${discard.normal} normaal.`,
        cards: Math.min(0, discard.cards),
      });
    }
    const monopoly = compare(lost.monopoly, income, q);
    if (monopoly.show) {
      const k = lost.monopoly[q]!;
      const by = t.monopolyBy.flatMap((c, p) => (c > 0 ? [name(p)] : []));
      luckItems.push({
        kind: 'monopoly',
        turn: 0,
        title: k > 0 ? `${cardsText(k)} kwijt aan een monopolie` : 'Geen kaarten kwijt aan een monopolie',
        detail: `${k > 0 ? `Gespeeld door ${list(by)}. ` : ''}Met zoveel kaarten als jij kreeg, is zo'n ${monopoly.normal} normaal.`,
        cards: monopoly.cards,
      });
    }
    const choiceItems = [...t.choices].sort((a, b) => a.cards - b.cards || a.turn - b.turn);
    const luck = luckItems.reduce((a, i) => a + i.cards, 0);
    const choices = -choiceItems.reduce((a, i) => a + i.cards, 0) || 0;
    return {
      player: q,
      dice: { got: t.got, expected: Math.round(t.expected * 10) / 10 },
      luck,
      choices,
      ...verdict(luck, choices),
      luckItems,
      choiceItems,
    };
  });
  return { rolls, players };
}

function diceItem(t: Tally, rolls: number, rolledCount: number[]): ReviewItem<LuckKind> {
  const diff = Math.round(t.got - t.expected) || 0;
  const title =
    diff === 0 ? 'Dobbelstenen: precies gemiddeld' : `Dobbelstenen: ${cardsText(Math.abs(diff))} ${diff < 0 ? 'minder' : 'meer'} dan gemiddeld`;
  let detail = `Je kreeg ${cardsText(t.got)} uit ${rolls} worpen; gemiddeld hadden je gebouwen er ${decimal(t.expected)} opgeleverd.`;
  // Het getal dat het meest tegen (of mee) viel.
  let pick = 0;
  for (let number = 2; number <= 12; number++) {
    const d = t.byNumber[number]!.got - t.byNumber[number]!.expected;
    const current = pick ? t.byNumber[pick]!.got - t.byNumber[pick]!.expected : 0;
    if (diff < 0 ? d < current : d > current) pick = number;
  }
  if (pick && Math.abs(t.byNumber[pick]!.got - t.byNumber[pick]!.expected) >= 2) {
    detail += ` Vooral de ${pick} viel ${diff < 0 ? 'tegen' : 'mee'}: ${rolledCount[pick]} keer, gemiddeld ${decimal(rolls * chance(pick))} keer.`;
  }
  return { kind: 'dice', turn: 0, title, detail, cards: diff };
}

function verdict(luck: number, choices: number): Pick<PlayerReview, 'verdict' | 'headline' | 'summary'> {
  const bad = Math.max(0, -luck);
  const pech = `Pech kostte je zo'n ${cardsText(bad)}`;
  const keuzes = `je eigen keuzes zo'n ${cardsText(choices)}`;
  if (bad < 3 && choices < 3) {
    if (luck >= 3) {
      const cost = choices > 0 ? ` Je eigen keuzes kostten zo'n ${cardsText(choices)}.` : '';
      return { verdict: 'geluk', headline: 'Geluk gehad', summary: `Het zat je mee: zo'n ${cardsText(luck)} meer dan normaal.${cost}` };
    }
    return { verdict: 'weinig', headline: 'Weinig pech, weinig fouten', summary: 'Geen grote pech en geen duidelijke fouten: zo ging het spel gewoon.' };
  }
  if (bad >= choices * 2) {
    const own = choices > 0 ? `, ${keuzes}` : '; aan je eigen keuzes lag het niet';
    return { verdict: 'pech', headline: 'Vooral pech', summary: `${pech}${own}.` };
  }
  if (choices >= bad * 2) {
    return {
      verdict: 'keuzes',
      headline: 'Vooral eigen keuzes',
      summary:
        luck > 0
          ? `Je eigen keuzes kostten je zo'n ${cardsText(choices)}. Pech had je niet: het zat je zelfs ${cardsText(luck)} mee.`
          : bad > 0
            ? `Je eigen keuzes kostten je zo'n ${cardsText(choices)}, pech maar ${cardsText(bad)}.`
            : `Je eigen keuzes kostten je zo'n ${cardsText(choices)}. Pech had je niet.`,
    };
  }
  return { verdict: 'beide', headline: 'Pech én eigen keuzes', summary: `${pech}, ${keuzes}.` };
}
