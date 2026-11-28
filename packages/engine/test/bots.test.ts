import { describe, expect, it } from 'vitest';
import {
  applyAction,
  BOT_LEVELS,
  chooseBotAction,
  chooseRandomAction,
  createGame,
  createRandom,
  legalActions,
  simulateGame,
  totalResources,
  vertexValue,
  type BotChooser,
  type BotLevel,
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

const level = (l: BotLevel): BotChooser => (s, p, r) => chooseBotAction(s, p, r, l);

/** Winstpercentage van één bot met niveau `test` tegen drie bots met niveau `others`. */
function winRate(test: BotLevel, others: BotLevel, games: number) {
  let wins = 0;
  for (let i = 0; i < games; i++) {
    const seat = i % 4;
    const bots = [0, 1, 2, 3].map((p) => level(p === seat ? test : others));
    const { state } = simulateGame(createGame({ playerCount: 4, seed: `niveau-${test}-${others}-${i}` }), createRandom(i * 7 + 1), { bots });
    expect(state.phase).toBe('gameOver');
    if (state.winner === seat) wins++;
  }
  return wins / games;
}

describe('botniveaus', () => {
  it('elk niveau speelt volledige spellen met alleen legale acties', () => {
    for (const l of BOT_LEVELS) {
      for (let game = 0; game < 8; game++) {
        const { state } = simulateGame(createGame({ playerCount: 4, seed: `lv-${l}-${game}` }), createRandom(game), { bots: level(l) });
        expect(state.phase).toBe('gameOver');
      }
    }
  });

  it('ultra wint duidelijk vaker dan eerlijk (25%) van moeilijke bots en vaker dan moeilijk van normale', () => {
    // Gemeten over 2400 nieuwe spellen: ±34% tegen moeilijk, ±53% tegen normaal, ±95% tegen makkelijk.
    // De spellen zijn vast (seeds), dus deze uitkomst is elke keer hetzelfde.
    expect(winRate('ultra', 'hard', 320)).toBeGreaterThan(0.29);
    expect(winRate('ultra', 'normal', 160)).toBeGreaterThan(0.45);
  }, 120_000);

  it('moeilijk wint vaker dan eerlijk (25%) van normale bots, makkelijk veel minder', () => {
    // Gemeten over 700+ spellen: moeilijk ±38%, makkelijk ±1%. Hier een kleinere steekproef met ruime marge.
    expect(winRate('hard', 'normal', 240)).toBeGreaterThan(0.3);
    expect(winRate('easy', 'normal', 120)).toBeLessThan(0.12);
  });

  it('moeilijk doet een ruilvoorstel, wacht op reacties en bevestigt met wie accepteert', () => {
    const s = midGame();
    s.vertices[hexVertex(10, 0)] = { owner: 0, kind: 'settlement' };
    s.vertices[hexVertex(4, 3)] = { owner: 1, kind: 'settlement' };
    // Speler 0 mist één erts voor een stad en heeft baksteen over.
    give(s, 0, { grain: 2, ore: 2, brick: 2 });
    give(s, 1, { ore: 2 });
    const offer = chooseBotAction(s, 0, random, 'hard');
    expect(offer).toMatchObject({ type: 'offerTrade', give: { brick: 1 }, receive: { ore: 1 } });
    const offered = applyAction(s, 0, offer!);
    if (!offered.ok) throw new Error(offered.error.message);

    // Nog reacties open: wachten.
    expect(chooseBotAction(offered.state, 0, random, 'hard')).toBeNull();
    // Hooguit één voorstel per beurt.
    expect(offered.state.tradeOffersThisTurn).toBe(1);

    const accepted = applyAction(offered.state, 1, { type: 'respondTrade', offerId: offered.state.tradeOffer!.id, accept: true });
    if (!accepted.ok) throw new Error(accepted.error.message);
    let st = accepted.state;
    for (const p of [2, 3]) {
      const r = applyAction(st, p, { type: 'respondTrade', offerId: st.tradeOffer!.id, accept: false });
      if (!r.ok) throw new Error(r.error.message);
      st = r.state;
    }
    expect(chooseBotAction(st, 0, random, 'hard')).toEqual({ type: 'confirmTrade', offerId: st.tradeOffer!.id, partner: 1 });
  });

  it('moeilijk neemt een goed tegenbod aan en laat een slecht tegenbod liggen', () => {
    const s = midGame();
    s.vertices[hexVertex(10, 0)] = { owner: 0, kind: 'settlement' };
    give(s, 0, { grain: 2, ore: 2, brick: 2, wood: 1 });
    give(s, 1, { ore: 2 });
    give(s, 2, { ore: 1 });
    const offered = applyAction(s, 0, { type: 'offerTrade', give: { brick: 1 }, receive: { ore: 1 } });
    if (!offered.ok) throw new Error(offered.error.message);
    const id = offered.state.tradeOffer!.id;
    const step = (st: typeof s, p: number, action: Parameters<typeof applyAction>[2]) => {
      const r = applyAction(st, p, action);
      if (!r.ok) throw new Error(r.error.message);
      return r.state;
    };
    // Bram wil 2 kaarten voor zijn erts: te duur. Cem wil hout i.p.v. baksteen: prima.
    let st = step(offered.state, 1, { type: 'counterTrade', offerId: id, give: { ore: 1 }, receive: { brick: 2 } });
    st = step(st, 3, { type: 'respondTrade', offerId: id, accept: false });
    expect(chooseBotAction(st, 0, random, 'hard')).toBeNull(); // Cem denkt nog na
    const bad = step(st, 2, { type: 'respondTrade', offerId: id, accept: false });
    expect(chooseBotAction(bad, 0, random, 'hard')).toEqual({ type: 'cancelTrade' });
    const good = step(st, 2, { type: 'counterTrade', offerId: id, give: { ore: 1 }, receive: { wood: 1 } });
    expect(chooseBotAction(good, 0, random, 'hard')).toEqual({ type: 'confirmTrade', offerId: id, partner: 2 });
  });
});
