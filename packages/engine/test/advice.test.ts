import { describe, expect, it } from 'vitest';
import { openingValue } from '../src/bots/ultra.js';
import {
  adviseAction,
  applyAction,
  chooseBotAction,
  createGame,
  createRandom,
  legalActions,
  mustDiscard,
  simulateGame,
  type Advice,
  type GameState,
  type PlayerId,
} from '../src/index.js';
import { give, hexVertex, midGame, newGame } from './helpers.js';

const NAMES = ['Anna', 'Bram', 'Cor', 'Dirk'];
const ultra = (s: GameState, p: PlayerId) => chooseBotAction(s, p, createRandom(s.version), 'ultra');

/** Geen kapotte stukjes tekst ("undefined", "NaN", lege redenen). */
function expectReadable(advice: Advice) {
  const texts = [advice.title, ...advice.reasons, ...(advice.plan ? [advice.plan] : [])];
  for (const text of texts) {
    expect(text.trim().length).toBeGreaterThan(0);
    expect(text).not.toMatch(/undefined|NaN|null|\[object/);
  }
}

describe('advies van de ultra-bot (trainingsmodus)', () => {
  it('geeft in hele spellen bij elke zet een legaal, leesbaar advies, en niets als je niets hoeft te doen', () => {
    for (let game = 0; game < 3; game++) {
      let checked = 0;
      simulateGame(createGame({ playerCount: 4, seed: `advies-${game}` }), createRandom(game), {
        bots: ultra,
        onStep: ({ state }) => {
          if (state.phase === 'gameOver') return;
          for (const p of [0, 1, 2, 3]) {
            const advice = adviseAction(state, p, NAMES);
            const hasTurn = mustDiscard(state, p) > 0 || legalActions(state, p).length > 0;
            if (!hasTurn) {
              expect(advice).toBeNull();
              continue;
            }
            expect(advice).not.toBeNull();
            expectReadable(advice!);
            if (advice!.action) {
              const result = applyAction(state, p, advice!.action);
              expect(result.ok, `${advice!.title} → ${JSON.stringify(advice!.action)}`).toBe(true);
            }
            checked++;
          }
        },
      });
      expect(checked).toBeGreaterThan(100);
    }
  });

  it('wijst bij de opbouw de beste plek aan, met kansstipjes en een alternatief', () => {
    const s = newGame();
    const advice = adviseAction(s, 0, NAMES)!;
    expect(advice.action?.type).toBe('placeSettlement');
    expect(advice.title).toMatch(/^Zet je eerste dorp bij /);
    const values = legalActions(s, 0).map((a) => openingValue(s, (a as { vertex: number }).vertex, 0));
    expect(openingValue(s, (advice.action as { vertex: number }).vertex, 0)).toBe(Math.max(...values));
    expect(advice.reasons.join(' ')).toMatch(/kansstipjes/);
    expect(advice.reasons.at(-1)).toMatch(/^Ook goed: bij /);
    expect(advice.plan).toBeNull();
  });

  it('is gelijk aan wat de ultra-bot doet, en blijft hetzelfde bij dezelfde stand', () => {
    const s = midGame();
    s.vertices[hexVertex(4, 0)] = { owner: 0, kind: 'settlement' };
    give(s, 0, { ore: 3, grain: 2 });
    const first = adviseAction(s, 0, NAMES)!;
    expect(first.action).toEqual({ type: 'buildCity', vertex: hexVertex(4, 0) });
    expect(first.title).toMatch(/^Bouw een stad bij /);
    expect(adviseAction(s, 0, NAMES)).toEqual(first);
  });

  it('zegt waar je voor spaart in je eigen beurt', () => {
    const s = midGame();
    s.vertices[hexVertex(4, 0)] = { owner: 0, kind: 'settlement' };
    give(s, 0, { ore: 1, grain: 1 });
    const advice = adviseAction(s, 0, NAMES)!;
    expect(advice.action?.type).toBe('endTurn');
    expect(advice.plan).toMatch(/^Je spaart voor een stad: je mist nog /);
  });

  it('zet de rover bij de koploper en noemt die bij naam', () => {
    const s = midGame();
    s.phase = 'moveRobber';
    s.vertices[hexVertex(10, 0)] = { owner: 2, kind: 'city' };
    s.vertices[hexVertex(10, 3)] = { owner: 2, kind: 'settlement' };
    give(s, 2, { wood: 2 });
    const advice = adviseAction(s, 0, NAMES)!;
    expect(advice.action).toEqual({ type: 'moveRobber', hex: 10 });
    expect(advice.title).toBe('Zet de rover op de ertstegel met de 8.');
    expect(advice.reasons.join(' ')).toMatch(/Cor staat voor met 3 punten/);
    expect(advice.reasons).toContain('Jij hebt daar zelf niets staan.');
  });

  it('raadt af om iemand te helpen die bijna wint', () => {
    let s = midGame();
    s.vertices[hexVertex(4, 0)] = { owner: 1, kind: 'settlement' };
    for (const corner of [0, 2, 4]) s.vertices[hexVertex(14, corner)] = { owner: 0, kind: 'city' };
    s.vertices[hexVertex(0, 0)] = { owner: 0, kind: 'city' };
    give(s, 0, { wood: 1 });
    give(s, 1, { ore: 3, grain: 1 });
    const offered = applyAction(s, 0, { type: 'offerTrade', give: { wood: 1 }, receive: { grain: 1 } });
    if (!offered.ok) throw new Error(offered.error.message);
    s = offered.state;
    const advice = adviseAction(s, 1, NAMES)!;
    expect(advice.action).toMatchObject({ type: 'respondTrade', accept: false });
    expect(advice.title).toBe('Sla het aanbod van Anna af.');
    expect(advice.reasons[0]).toMatch(/bijna te winnen/);
    // Anna wacht op antwoorden: geen zet, wel uitleg.
    const waiting = adviseAction(s, 0, NAMES)!;
    expect(waiting.action).toBeNull();
    expect(waiting.title).toMatch(/Wacht op antwoorden/);
  });

  it('zegt bij afleggen wat je houdt', () => {
    const s = midGame();
    s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };
    give(s, 1, { ore: 3, grain: 2, wood: 4, wool: 1 });
    s.phase = 'discard';
    s.pendingDiscards = [0, 5, 0, 0];
    const advice = adviseAction(s, 1, NAMES)!;
    expect(advice.action?.type).toBe('discard');
    expect(advice.title).toMatch(/^Leg af: /);
    expect(advice.reasons[0]).toMatch(/^Je spaart voor een stad: daarvoor houd je /);
  });

  it('geeft niets als je niet aan de beurt bent', () => {
    const s = midGame();
    expect(adviseAction(s, 1, NAMES)).toBeNull();
  });
});
