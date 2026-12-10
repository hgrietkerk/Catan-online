import { describe, expect, it } from 'vitest';
import { tradeGain, tradeHelperAnswer, type GameState } from '../src/index.js';
import { act, give, hexEdge, hexVertex, midGame } from './helpers.js';

/** Speler 1 met een weg linksboven (daar is plek voor een dorp) en een dorp rechtsonder (wordt een stad). */
function table(): GameState {
  const s = midGame();
  s.edges[hexEdge(0, 0)] = 1;
  s.vertices[hexVertex(18, 3)] = { owner: 1, kind: 'settlement' };
  return s;
}

/** Speler 0 doet speler 1 (en de rest) een voorstel. */
const offer = (s: GameState, gives: Parameters<typeof give>[2], wants: Parameters<typeof give>[2]) => {
  give(s, 0, gives);
  return act(s, 0, { type: 'offerTrade', give: gives, receive: wants });
};

describe('Bot voor mij bij ruilen', () => {
  it('ja als het een dorp oplevert', () => {
    const s = table();
    give(s, 1, { wood: 1, brick: 1, wool: 1, ore: 1 });
    const next = offer(s, { grain: 1 }, { ore: 1 });
    expect(tradeGain(next, 1, next.tradeOffer!.give, next.tradeOffer!.receive)).toBe('settlement');
    expect(tradeHelperAnswer(next, 1)).toBe(true);
  });

  it('ja als het een stad oplevert', () => {
    const s = table();
    give(s, 1, { ore: 2, grain: 2, wood: 1 });
    const next = offer(s, { ore: 1 }, { wood: 1 });
    expect(tradeGain(next, 1, next.tradeOffer!.give, next.tradeOffer!.receive)).toBe('city');
    expect(tradeHelperAnswer(next, 1)).toBe(true);
  });

  it('nee als je er niets door kunt bouwen', () => {
    const s = table();
    give(s, 1, { wood: 1, wool: 1 });
    const next = offer(s, { brick: 1 }, { wool: 1 });
    expect(tradeHelperAnswer(next, 1)).toBe(false);
  });

  it('nee zonder plek voor een dorp', () => {
    const s = table();
    s.edges[hexEdge(0, 0)] = null;
    give(s, 1, { wood: 1, brick: 1, wool: 1, ore: 1 });
    expect(tradeHelperAnswer(offer(s, { grain: 1 }, { ore: 1 }), 1)).toBe(false);
  });

  it('nee als je de gevraagde kaarten niet hebt', () => {
    const s = table();
    give(s, 1, { wood: 1, brick: 1, wool: 1 });
    expect(tradeHelperAnswer(offer(s, { grain: 1 }, { ore: 1 }), 1)).toBe(false);
  });

  it('nee als je een stad die je al kon bouwen, inruilt voor een dorp', () => {
    const s = table();
    give(s, 1, { ore: 3, grain: 2, wood: 1, brick: 1 });
    expect(tradeHelperAnswer(offer(s, { wool: 1 }, { ore: 1 }), 1)).toBe(false);
  });

  it('niets te beantwoorden: geen voorstel, of al geantwoord', () => {
    const s = table();
    give(s, 1, { wood: 1, brick: 1, wool: 1, ore: 1 });
    expect(tradeHelperAnswer(s, 1)).toBeNull();
    const next = offer(s, { grain: 1 }, { ore: 1 });
    expect(tradeHelperAnswer(next, 0)).toBeNull();
    const answered = act(next, 1, { type: 'respondTrade', offerId: next.tradeOffer!.id, accept: false });
    expect(tradeHelperAnswer(answered, 1)).toBeNull();
  });
});
