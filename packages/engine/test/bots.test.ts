import { describe, expect, it } from 'vitest';
import {
  applyAction,
  chooseBotAction,
  chooseRandomAction,
  createGame,
  createRandom,
  legalActions,
  simulateGame,
  totalResources,
  vertexValue,
} from '../src/index.js';
import { give, hexVertex, midGame, newGame } from './helpers.js';

const random = createRandom(1);

describe('heuristische bot', () => {
  it('vier bots spelen volledige spellen met alleen legale acties, in een redelijk aantal beurten', () => {
    const turns: number[] = [];
    for (let game = 0; game < 30; game++) {
      const { state } = simulateGame(createGame({ playerCount: 4, seed: `bot-${game}` }), createRandom(game), {
        bots: chooseBotAction, // simulateGame gooit een fout bij een geweigerde actie
      });
      expect(state.phase).toBe('gameOver');
      turns.push(state.turn);
    }
    const average = turns.reduce((a, b) => a + b, 0) / turns.length;
    expect(average).toBeLessThan(120);
  });

  it('verslaat willekeurige spelers ruim', () => {
    let wins = 0;
    for (let game = 0; game < 40; game++) {
      const seat = game % 4;
      const bots = [0, 1, 2, 3].map((p) => (p === seat ? chooseBotAction : chooseRandomAction));
      const { state } = simulateGame(createGame({ playerCount: 4, seed: `vs-${game}` }), createRandom(game), { bots });
      if (state.winner === seat) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(34);
  });

  it('kiest bij de opbouw het beste hoekpunt', () => {
    const s = newGame();
    const action = chooseBotAction(s, 0, random);
    expect(action?.type).toBe('placeSettlement');
    const values = legalActions(s, 0).map((a) => vertexValue(s, (a as { vertex: number }).vertex, 0));
    expect(vertexValue(s, (action as { vertex: number }).vertex, 0)).toBe(Math.max(...values));
  });

  it('legt af wat niet nodig is voor een stad en houdt erts en graan', () => {
    const s = midGame();
    s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };
    give(s, 1, { ore: 3, grain: 2, wood: 4, wool: 1 });
    s.phase = 'discard';
    s.pendingDiscards = [0, 5, 0, 0];
    const action = chooseBotAction(s, 1, random);
    expect(action?.type).toBe('discard');
    const cards = (action as { resources: Record<string, number> }).resources;
    expect(cards.ore ?? 0).toBe(0);
    expect(cards.grain ?? 0).toBe(0);
    expect(applyAction(s, 1, action!).ok).toBe(true);
  });

  it('zet de rover nooit bij een eigen gebouw als het anders kan', () => {
    const s = midGame();
    s.phase = 'moveRobber';
    s.vertices[hexVertex(10, 0)] = { owner: 0, kind: 'city' };
    s.vertices[hexVertex(4, 3)] = { owner: 1, kind: 'settlement' };
    give(s, 1, { wood: 1 });
    const action = chooseBotAction(s, 0, random) as { type: string; hex: number };
    expect(action.type).toBe('moveRobber');
    expect(action.hex).not.toBe(10);
  });

  it('accepteert een eerlijke ruil die helpt, maar niet van iemand die bijna wint', () => {
    const s = midGame();
    s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };
    give(s, 0, { ore: 1 });
    give(s, 1, { ore: 2, grain: 2, wool: 3 });
    let state = applyAction(s, 0, { type: 'offerTrade', give: { ore: 1 }, receive: { wool: 1 } });
    expect(state.ok).toBe(true);
    if (!state.ok) return;
    expect(chooseBotAction(state.state, 1, random)).toMatchObject({ type: 'respondTrade', accept: true });

    // Zelfde aanbod van een speler met 8 zichtbare punten: weigeren.
    const leader = midGame();
    leader.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };
    for (const c of [0, 2, 4]) leader.vertices[hexVertex(9, c)] = { owner: 0, kind: 'city' };
    leader.vertices[hexVertex(0, 0)] = { owner: 0, kind: 'city' };
    give(leader, 0, { ore: 1 });
    give(leader, 1, { ore: 2, grain: 2, wool: 3 });
    state = applyAction(leader, 0, { type: 'offerTrade', give: { ore: 1 }, receive: { wool: 1 } });
    if (!state.ok) throw new Error(state.error.message);
    expect(chooseBotAction(state.state, 1, random)).toMatchObject({ type: 'respondTrade', accept: false });
  });

  it('trekt een eigen open ruilaanbod in en beëindigt dan de beurt (invaller)', () => {
    const s = midGame();
    give(s, 0, { wood: 1 });
    const offered = applyAction(s, 0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 } });
    if (!offered.ok) throw new Error();
    expect(chooseBotAction(offered.state, 0, random)).toEqual({ type: 'cancelTrade' });
    expect(chooseBotAction(midGame(), 0, random)).toEqual({ type: 'endTurn' });
  });

  it('doet niets als er niets te doen is', () => {
    const s = midGame();
    expect(chooseBotAction(s, 2, random)).toBeNull();
    expect(totalResources(s.players[2]!.hand)).toBe(0);
  });
});
