import { describe, expect, it } from 'vitest';
import {
  chooseBotAction,
  createRandom,
  isTradeRequest,
  legalActions,
  requestReply,
  tradeHelperAnswer,
  tradeHelperCounter,
  type Action,
} from '../src/index.js';
import { act, actWithEvents, expectError, give, hand, hexVertex, midGame } from './helpers.js';

/** Speler 0 is aan zet en vraagt 1 steen; Bram (1) en Cem (2) hebben steen, Dewi (3) niet. */
function asked() {
  const s = midGame();
  give(s, 0, { wood: 2, ore: 1 });
  give(s, 1, { brick: 1 });
  give(s, 2, { brick: 2 });
  const { state, events } = actWithEvents(s, 0, { type: 'offerTrade', give: {}, receive: { brick: 1 } });
  return { s: state, id: state.tradeOffer!.id, events };
}

describe('vragen: "ik wil een steen"', () => {
  it('een aanbod zonder iets te geven is een vraag', () => {
    const { s, events } = asked();
    expect(isTradeRequest(s.tradeOffer!)).toBe(true);
    expect(s.tradeOffer!.give).toEqual(hand({}));
    expect(events[0]).toMatchObject({ type: 'tradeOffered', offer: { from: 0, receive: hand({ brick: 1 }) } });
    expect(isTradeRequest({ give: hand({ wood: 1 }) })).toBe(false);
    // Iets willen hebben moet wel.
    expectError(midGame(), 0, { type: 'offerTrade', give: {}, receive: {} }, 'INVALID_TRADE');
  });

  it('zomaar ja zeggen kan niet (dan geef je iets weg); wel een bod doen of nee zeggen', () => {
    const { s, id } = asked();
    expect(legalActions(s, 1)).toEqual([{ type: 'respondTrade', offerId: id, accept: false }]);
    expectError(s, 1, { type: 'respondTrade', offerId: id, accept: true }, 'INVALID_TRADE');
    const next = act(s, 3, { type: 'respondTrade', offerId: id, accept: false });
    expect(next.tradeOffer!.responses[3]).toBe('rejected');
  });

  it('wie het heeft zegt wat die ervoor wil; de vrager kiest het bod dat hij wil betalen', () => {
    const { s, id } = asked();
    let st = act(s, 1, { type: 'counterTrade', offerId: id, give: { brick: 1 }, receive: { wood: 2 } });
    st = act(st, 2, { type: 'counterTrade', offerId: id, give: { brick: 1 }, receive: { ore: 1 } });
    st = act(st, 3, { type: 'respondTrade', offerId: id, accept: false });
    expect(st.tradeOffer!.responses).toEqual([null, 'countered', 'countered', 'rejected']);
    // Beide biedingen zijn te betalen; de vrager kiest Cem (1 erts in plaats van 2 hout).
    const confirms = legalActions(st, 0).filter((a) => a.type === 'confirmTrade');
    expect(confirms).toEqual([
      { type: 'confirmTrade', offerId: id, partner: 1 },
      { type: 'confirmTrade', offerId: id, partner: 2 },
    ]);
    const { state, events } = actWithEvents(st, 0, { type: 'confirmTrade', offerId: id, partner: 2 });
    expect(state.players[0]!.hand).toEqual(hand({ wood: 2, brick: 1 }));
    expect(state.players[2]!.hand).toEqual(hand({ brick: 1, ore: 1 }));
    expect(state.tradeOffer).toBeNull();
    expect(events[0]).toEqual({
      type: 'tradeCompleted',
      offerId: id,
      from: 0,
      partner: 2,
      give: hand({ ore: 1 }),
      receive: hand({ brick: 1 }),
    });
  });

  it('een bod dat de vrager niet kan betalen, is niet te kiezen', () => {
    const { s, id } = asked();
    const st = act(s, 1, { type: 'counterTrade', offerId: id, give: { brick: 1 }, receive: { grain: 1 } });
    expect(legalActions(st, 0).some((a) => a.type === 'confirmTrade')).toBe(false);
    expectError(st, 0, { type: 'confirmTrade', offerId: id, partner: 1 }, 'INSUFFICIENT_RESOURCES');
  });
});

describe('vragen: bots', () => {
  /** Bram heeft een dorp en mist 1 erts voor een stad; hij heeft wel steen. */
  function botAsked() {
    const s = midGame();
    s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };
    give(s, 0, { ore: 2, wood: 1 });
    give(s, 1, { grain: 2, ore: 2, brick: 1 });
    const st = act(s, 0, { type: 'offerTrade', give: {}, receive: { brick: 1 } });
    return { s: st, id: st.tradeOffer!.id };
  }

  it('een bot biedt wat gevraagd wordt voor wat hij mist, en zegt nee als hij het niet heeft', () => {
    const { s, id } = botAsked();
    for (const level of ['easy', 'normal', 'hard'] as const) {
      const action = chooseBotAction(s, 1, createRandom(1), level) as Extract<Action, { type: 'counterTrade' }>;
      expect(action, level).toMatchObject({ type: 'counterTrade', offerId: id, give: hand({ brick: 1 }) });
      const wish = Object.entries(action.receive).filter(([, n]) => (n ?? 0) > 0);
      expect(wish, level).toHaveLength(1);
      expect(wish[0]![0]).not.toBe('brick');
      // Het bod is ook echt te doen.
      act(s, 1, action);
    }
    // Dewi heeft geen steen: nee.
    expect(chooseBotAction(s, 3, createRandom(1), 'normal')).toEqual({ type: 'respondTrade', offerId: id, accept: false });
    expect(requestReply(s, 3, s.tradeOffer!, 'normal')).toBeNull();
  });

  it('de ultra-bot biedt voor wat hem verder helpt: 1 erts voor de stad, of 1 wol voor een ontwikkelingskaart', () => {
    const { s, id } = botAsked();
    expect(chooseBotAction(s, 1, createRandom(1), 'ultra')).toEqual({
      type: 'counterTrade',
      offerId: id,
      give: hand({ brick: 1 }),
      receive: hand({ ore: 1 }),
    });
    // Zonder dorp is een stad er niet in: dan spaart hij voor een ontwikkelingskaart en mist hij wol.
    const bare = midGame();
    give(bare, 1, { grain: 2, ore: 2, brick: 1 });
    const st = act(bare, 0, { type: 'offerTrade', give: {}, receive: { brick: 1 } });
    expect(chooseBotAction(st, 1, createRandom(1), 'ultra')).toEqual({
      type: 'counterTrade',
      offerId: st.tradeOffer!.id,
      give: hand({ brick: 1 }),
      receive: hand({ wool: 1 }),
    });
    // Vraagt de koploper (8 punten), dan nee.
    for (const c of [0, 2, 4]) st.vertices[hexVertex(9, c)] = { owner: 0, kind: 'city' };
    st.vertices[hexVertex(0, 0)] = { owner: 0, kind: 'city' };
    expect(chooseBotAction(st, 1, createRandom(1), 'ultra')).toEqual({ type: 'respondTrade', offerId: st.tradeOffer!.id, accept: false });
  });

  it('de bot bij ruilen (voor een mens) doet hetzelfde bod, of zegt nee', () => {
    const { s } = botAsked();
    expect(tradeHelperAnswer(s, 1)).toBe(true);
    expect(tradeHelperCounter(s, 1)).toEqual({ give: hand({ brick: 1 }), receive: hand({ ore: 1 }) });
    expect(tradeHelperAnswer(s, 3)).toBe(false);
    expect(tradeHelperCounter(s, 3)).toBeNull();
  });

  it('een bot die zelf een vraag deed, kiest een goed bod (of trekt de vraag in)', () => {
    const { s, id } = botAsked();
    // Bram (mens hier) wil 1 erts voor zijn steen; speler 0 heeft erts over.
    const st = act(s, 1, { type: 'counterTrade', offerId: id, give: { brick: 1 }, receive: { ore: 1 } });
    const rest = act(act(st, 2, { type: 'respondTrade', offerId: id, accept: false }), 3, {
      type: 'respondTrade',
      offerId: id,
      accept: false,
    });
    const action = chooseBotAction(rest, 0, createRandom(1), 'normal');
    expect([{ type: 'confirmTrade', offerId: id, partner: 1 }, { type: 'cancelTrade' }]).toContainEqual(action);
  });
});
