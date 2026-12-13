import { applyAction } from '../game.js';
import { legalActions, mustDiscard } from '../legal.js';
import { hasResources } from '../resources.js';
import { isTradeRequest } from '../rules.js';
import { RESOURCES, type Action, type GameEvent, type GameState, type PlayerId, type Resource } from '../types.js';

/** Bron van willekeur voor bots: een functie die een getal in [0, 1) geeft. */
export type Random = () => number;

/** Eenvoudige seeded random voor bots en simulaties (mulberry32). */
export function createRandom(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WEIGHTS: Partial<Record<Action['type'], number>> = {
  buildCity: 60,
  placeSettlement: 50,
  confirmTrade: 30,
  buyDevCard: 12,
  playKnight: 6,
  playRoadBuilding: 6,
  playMonopoly: 1,
  playYearOfPlenty: 1,
  placeRoad: 8,
  bankTrade: 2,
  cancelTrade: 1,
  endTurn: 4,
};

/**
 * Kiest een willekeurige (gewogen) legale actie. Bedoeld om de engine te testen
 * en als noodvervanger voor spelers die de verbinding verliezen — niet om te winnen.
 */
export function chooseRandomAction(s: GameState, p: PlayerId, random: Random): Action | null {
  const toDiscard = mustDiscard(s, p);
  if (toDiscard > 0) return { type: 'discard', resources: randomCards(s.players[p]!.hand, toDiscard, random) };

  const options = legalActions(s, p);

  // Af en toe een 1-op-1 ruilaanbod doen, en soms alleen een vraag ("ik wil een steen").
  const chance = random();
  if (s.phase === 'main' && s.currentPlayer === p && !s.tradeOffer && chance < 0.05) {
    const hand = s.players[p]!.hand;
    const have = RESOURCES.filter((r) => hand[r] > 0);
    if (have.length > 0) {
      const give = pick(have, random);
      const receive = pick(RESOURCES.filter((r) => r !== give), random);
      return { type: 'offerTrade', give: chance < 0.015 ? {} : { [give]: 1 }, receive: { [receive]: 1 } };
    }
  }

  // Af en toe een tegenbod: één eigen kaart voor wat er aangeboden werd. Op een vraag ("ik wil een steen")
  // vaker: geef wat gevraagd wordt, voor één willekeurige andere kaart.
  const offer = s.tradeOffer;
  if (s.phase === 'main' && offer && offer.responses[p] === 'pending') {
    const hand = s.players[p]!.hand;
    if (isTradeRequest(offer)) {
      if (hasResources(hand, offer.receive) && random() < 0.5) {
        const wish = pick(
          RESOURCES.filter((r) => offer.receive[r] === 0),
          random,
        );
        return { type: 'counterTrade', offerId: offer.id, give: { ...offer.receive }, receive: { [wish]: 1 } };
      }
    } else if (random() < 0.15) {
      const mine = RESOURCES.filter((r) => hand[r] > 0 && offer.give[r] === 0);
      if (mine.length > 0) return { type: 'counterTrade', offerId: offer.id, give: { [pick(mine, random)]: 1 }, receive: offer.give };
    }
  }

  if (options.length === 0) return null;
  // Tijdens opbouw, rover en stelen: uniform kiezen.
  if (s.phase !== 'main' && s.phase !== 'roll') return pick(options, random);

  const weightOf = (a: Action) => (a.type === 'respondTrade' ? 1 : (WEIGHTS[a.type] ?? 1));
  const total = options.reduce((sum, a) => sum + weightOf(a), 0);
  let r = random() * total;
  for (const a of options) {
    r -= weightOf(a);
    if (r < 0) return a;
  }
  return options[options.length - 1]!;
}

function pick<T>(items: readonly T[], random: Random): T {
  return items[Math.floor(random() * items.length)]!;
}

function randomCards(hand: Record<Resource, number>, count: number, random: Random): Partial<Record<Resource, number>> {
  const pool = RESOURCES.flatMap((r) => Array<Resource>(hand[r]).fill(r));
  const result: Partial<Record<Resource, number>> = {};
  for (let i = 0; i < count; i++) {
    const [card] = pool.splice(Math.floor(random() * pool.length), 1);
    result[card!] = (result[card!] ?? 0) + 1;
  }
  return result;
}

export interface SimulationStep {
  player: PlayerId;
  action: Action;
  events: GameEvent[];
  state: GameState;
}

/** Een bot-strategie: kies de actie van speler `p` (of `null` als er niets te doen is). */
export type BotChooser = (s: GameState, p: PlayerId, random: Random) => Action | null;

export interface SimulationOptions {
  maxSteps?: number;
  /** Strategie per speler (standaard: willekeurig voor iedereen). */
  bots?: BotChooser | BotChooser[];
  /** Wordt na elke geaccepteerde actie aangeroepen (handig voor invariant-tests). */
  onStep?: (step: SimulationStep) => void;
}

/**
 * Speelt een volledig spel met random-bots. Geeft de eindstatus en het aantal
 * stappen. Gooit een fout als een bot een actie kiest die de engine weigert.
 */
export function simulateGame(initial: GameState, random: Random, options: SimulationOptions = {}) {
  const maxSteps = options.maxSteps ?? 50_000;
  let state = initial;
  let steps = 0;

  while (state.phase !== 'gameOver' && steps < maxSteps) {
    const player = nextActor(state, random);
    const chooser = Array.isArray(options.bots) ? options.bots[player] : options.bots;
    const action = (chooser ?? chooseRandomAction)(state, player, random);
    if (!action) throw new Error(`Speler ${player} heeft geen actie in fase ${state.phase}`);
    const result = applyAction(state, player, action);
    if (!result.ok) {
      throw new Error(`Bot-actie geweigerd: ${JSON.stringify(action)} → ${result.error.code}: ${result.error.message}`);
    }
    state = result.state;
    steps++;
    options.onStep?.({ player, action, events: result.events, state });
  }
  return { state, steps };
}

/** Wie moet er nu handelen? Afleggers eerst, dan open ruilreacties, dan de actieve speler. */
function nextActor(s: GameState, random: Random): PlayerId {
  if (s.phase === 'discard') return s.pendingDiscards.findIndex((n) => n > 0);
  if (s.phase === 'specialBuild') return s.buildQueue![0]!;
  const offer = s.tradeOffer;
  if (s.phase === 'main' && offer) {
    const pending = offer.responses.flatMap((r, p) => (r === 'pending' ? [p] : []));
    if (pending.length > 0) return pick(pending, random);
  }
  return s.currentPlayer;
}
