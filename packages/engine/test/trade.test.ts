import { describe, expect, it } from 'vitest';
import { legalActions, tradeRatio } from '../src/index.js';
import { act, actWithEvents, expectError, give, graph, hand, midGame } from './helpers.js';

const portVertex = (coastalIndex: number) => graph.edges[graph.coastalEdges[coastalIndex]!]!.vertices[0];

describe('handel met de bank', () => {
  it('standaard 4:1', () => {
    const s = midGame();
    give(s, 0, { wood: 4 });
    expect(tradeRatio(s, 0, 'wood')).toBe(4);
    const next = act(s, 0, { type: 'bankTrade', give: 'wood', receive: 'ore' });
    expect(next.players[0]!.hand).toEqual(hand({ ore: 1 }));
    expect(next.bank.wood).toBe(19);
    expect(next.bank.ore).toBe(18);
  });

  it('3:1 met een algemene haven en 2:1 met een specifieke haven', () => {
    const s = midGame();
    s.vertices[portVertex(0)] = { owner: 0, kind: 'settlement' }; // algemeen
    expect(tradeRatio(s, 0, 'brick')).toBe(3);
    s.vertices[portVertex(3)] = { owner: 0, kind: 'city' }; // hout 2:1
    expect(tradeRatio(s, 0, 'wood')).toBe(2);
    expect(tradeRatio(s, 0, 'ore')).toBe(3);
    expect(tradeRatio(s, 1, 'wood')).toBe(4);

    give(s, 0, { wood: 2 });
    const next = act(s, 0, { type: 'bankTrade', give: 'wood', receive: 'grain' });
    expect(next.players[0]!.hand).toEqual(hand({ grain: 1 }));
  });

  it('weigert ongeldige ruilen', () => {
    const s = midGame();
    give(s, 0, { wood: 3 });
    expectError(s, 0, { type: 'bankTrade', give: 'wood', receive: 'ore' }, 'INSUFFICIENT_RESOURCES');
    expectError(s, 0, { type: 'bankTrade', give: 'wood', receive: 'wood' }, 'INVALID_TRADE');
    expectError(s, 0, { type: 'bankTrade', give: 'gold' as never, receive: 'ore' }, 'INVALID_TRADE');
    give(s, 0, { wood: 1 });
    s.bank.ore = 0;
    expectError(s, 0, { type: 'bankTrade', give: 'wood', receive: 'ore' }, 'BANK_EMPTY');
  });
});

describe('handel tussen spelers', () => {
  const setup = () => {
    const s = midGame();
    give(s, 0, { wood: 2 });
    give(s, 1, { ore: 1 });
    give(s, 2, { ore: 1 });
    return s;
  };

  it('aanbieden, accepteren en bevestigen', () => {
    let s = act(setup(), 0, { type: 'offerTrade', give: { wood: 2 }, receive: { ore: 1 } });
    const id = s.tradeOffer!.id;
    expect(s.tradeOffer!.responses).toEqual([null, 'pending', 'pending', 'pending']);
    expect(legalActions(s, 3)).toEqual([{ type: 'respondTrade', offerId: id, accept: false }]); // heeft geen erts

    expectError(s, 3, { type: 'respondTrade', offerId: id, accept: true }, 'INSUFFICIENT_RESOURCES');
    expectError(s, 0, { type: 'respondTrade', offerId: id, accept: true }, 'INVALID_TRADE');
    s = act(s, 1, { type: 'respondTrade', offerId: id, accept: false });
    s = act(s, 2, { type: 'respondTrade', offerId: id, accept: true });
    // Eén keer reageren; daarna heb je hier niets meer te doen.
    expectError(s, 2, { type: 'respondTrade', offerId: id, accept: false }, 'INVALID_TRADE');
    expect(legalActions(s, 2)).toEqual([]);
    expectError(s, 0, { type: 'confirmTrade', offerId: id, partner: 1 }, 'INVALID_TRADE');
    expectError(s, 2, { type: 'confirmTrade', offerId: id, partner: 2 }, 'NOT_YOUR_TURN');

    const { state, events } = actWithEvents(s, 0, { type: 'confirmTrade', offerId: id, partner: 2 });
    expect(state.players[0]!.hand).toEqual(hand({ ore: 1 }));
    expect(state.players[2]!.hand).toEqual(hand({ wood: 2 }));
    expect(state.tradeOffer).toBeNull();
    expect(events[0]).toMatchObject({ type: 'tradeCompleted', from: 0, partner: 2 });
  });

  it('bevestigen faalt als de partner de kaarten inmiddels niet meer heeft', () => {
    let s = act(setup(), 0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 } });
    s = act(s, 1, { type: 'respondTrade', offerId: s.tradeOffer!.id, accept: true });
    s.players[1]!.hand.ore = 0;
    s.bank.ore++;
    expectError(s, 0, { type: 'confirmTrade', offerId: s.tradeOffer!.id, partner: 1 }, 'INSUFFICIENT_RESOURCES');
  });

  it('aanbod aan specifieke spelers', () => {
    const s = act(setup(), 0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 }, to: [2] });
    expect(s.tradeOffer!.responses).toEqual([null, null, 'pending', null]);
    expectError(s, 1, { type: 'respondTrade', offerId: s.tradeOffer!.id, accept: true }, 'INVALID_TRADE');
  });

  it('weigert ongeldige aanbiedingen', () => {
    const s = setup();
    expectError(s, 0, { type: 'offerTrade', give: { wood: 3 }, receive: { ore: 1 } }, 'INSUFFICIENT_RESOURCES');
    expectError(s, 0, { type: 'offerTrade', give: { wood: 1 }, receive: {} }, 'INVALID_TRADE');
    expectError(s, 0, { type: 'offerTrade', give: { wood: 1 }, receive: { wood: 1, ore: 1 } }, 'INVALID_TRADE');
    expectError(s, 0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 }, to: [0] }, 'INVALID_TRADE');
    expectError(s, 0, { type: 'offerTrade', give: { wood: 1.5 }, receive: { ore: 1 } }, 'INVALID_TRADE');
    expectError(s, 1, { type: 'offerTrade', give: { ore: 1 }, receive: { wood: 1 } }, 'NOT_YOUR_TURN');
  });

  it('tegenbod: de ontvanger stelt andere voorwaarden voor, de aanbieder bevestigt', () => {
    let s = act(setup(), 0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 } });
    const id = s.tradeOffer!.id;
    give(s, 1, { wool: 1 });
    // Bram wil 2 hout voor zijn erts (en doet er 1 wol bij).
    const countered = actWithEvents(s, 1, { type: 'counterTrade', offerId: id, give: { ore: 1, wool: 1 }, receive: { wood: 2 } });
    s = countered.state;
    expect(countered.events).toEqual([
      { type: 'tradeCountered', offerId: id, player: 1, give: hand({ ore: 1, wool: 1 }), receive: hand({ wood: 2 }) },
    ]);
    expect(s.tradeOffer!.responses[1]).toBe('countered');
    expect(legalActions(s, 1)).toEqual([]); // nu is de aanbieder aan zet
    expect(legalActions(s, 0)).toContainEqual({ type: 'confirmTrade', offerId: id, partner: 1 });

    // Het tegenbod bijstellen mag zolang het aanbod openstaat.
    s = act(s, 1, { type: 'counterTrade', offerId: id, give: { ore: 1 }, receive: { wood: 2 } });
    expect(s.tradeOffer!.counters![1]).toEqual({ give: hand({ ore: 1 }), receive: hand({ wood: 2 }) });

    const { state, events } = actWithEvents(s, 0, { type: 'confirmTrade', offerId: id, partner: 1 });
    expect(state.players[0]!.hand).toEqual(hand({ ore: 1 }));
    expect(state.players[1]!.hand).toEqual(hand({ wood: 2, wool: 1 })); // de wol zat niet meer in het bijgestelde bod
    expect(events[0]).toEqual({ type: 'tradeCompleted', offerId: id, from: 0, partner: 1, give: hand({ wood: 2 }), receive: hand({ ore: 1 }) });
  });

  it('tegenbod: alleen ontvangers, met kaarten die ze hebben, en niet na een reactie', () => {
    let s = act(setup(), 0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 }, to: [1, 2] });
    const id = s.tradeOffer!.id;
    const counter = (receive: object, giveCards: object = { ore: 1 }) => ({ type: 'counterTrade' as const, offerId: id, give: giveCards, receive });
    expectError(s, 0, counter({ wood: 2 }), 'INVALID_TRADE'); // de aanbieder zelf
    expectError(s, 3, counter({ wood: 2 }), 'INVALID_TRADE'); // niet gericht aan speler 3
    expectError(s, 1, counter({ wood: 2 }, { ore: 2 }), 'INSUFFICIENT_RESOURCES');
    expectError(s, 1, counter({}), 'INVALID_TRADE');
    expectError(s, 1, counter({ ore: 1 }), 'INVALID_TRADE'); // zelfde grondstof aan beide kanten
    expectError(s, 1, { type: 'counterTrade', offerId: id + 1, give: { ore: 1 }, receive: { wood: 2 } }, 'NO_TRADE_OFFER');
    s = act(s, 2, { type: 'respondTrade', offerId: id, accept: false });
    expectError(s, 2, counter({ wood: 2 }), 'INVALID_TRADE');
    // Het tegenbod vraagt meer dan de aanbieder heeft: niet te bevestigen.
    s = act(s, 1, counter({ wood: 3 }));
    expect(legalActions(s, 0).some((a) => a.type === 'confirmTrade')).toBe(false);
    expectError(s, 0, { type: 'confirmTrade', offerId: id, partner: 1 }, 'INSUFFICIENT_RESOURCES');
  });

  it('tegenbod afwijzen: het voorstel blijft staan en de ander kan er alsnog op ingaan', () => {
    let s = act(setup(), 0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 } });
    const id = s.tradeOffer!.id;
    s = act(s, 1, { type: 'counterTrade', offerId: id, give: { ore: 1 }, receive: { wood: 2 } });
    expect(legalActions(s, 0)).toContainEqual({ type: 'declineCounter', offerId: id, partner: 1 });
    expect(legalActions(s, 0)).not.toContainEqual({ type: 'declineCounter', offerId: id, partner: 2 }); // Cem deed geen tegenbod

    const declined = actWithEvents(s, 0, { type: 'declineCounter', offerId: id, partner: 1 });
    s = declined.state;
    expect(declined.events).toEqual([{ type: 'counterDeclined', offerId: id, from: 0, partner: 1 }]);
    expect(s.tradeOffer!.responses[1]).toBe('pending');
    expect(s.tradeOffer!.counters![1]).toBeNull();
    expect(s.tradeOffer!.declined).toEqual([false, true, false, false]);
    expect(legalActions(s, 0).some((a) => a.type === 'confirmTrade' || a.type === 'declineCounter')).toBe(false);

    // Bram gaat alsnog op het oorspronkelijke voorstel in.
    expect(legalActions(s, 1)).toContainEqual({ type: 'respondTrade', offerId: id, accept: true });
    s = act(s, 1, { type: 'respondTrade', offerId: id, accept: true });
    const { state } = actWithEvents(s, 0, { type: 'confirmTrade', offerId: id, partner: 1 });
    expect(state.players[0]!.hand).toEqual(hand({ wood: 1, ore: 1 }));
  });

  it('tegenbod afwijzen: alleen de aanbieder, alleen een echt tegenbod; daarna mag een nieuw tegenbod', () => {
    let s = act(setup(), 0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 } });
    const id = s.tradeOffer!.id;
    const decline = { type: 'declineCounter' as const, offerId: id, partner: 1 };
    expectError(s, 0, decline, 'INVALID_TRADE'); // nog geen tegenbod
    s = act(s, 1, { type: 'counterTrade', offerId: id, give: { ore: 1 }, receive: { wood: 2 } });
    expectError(s, 1, decline, 'NOT_YOUR_TURN');
    expectError(s, 0, { ...decline, offerId: id + 1 }, 'NO_TRADE_OFFER');
    expectError(s, 0, { ...decline, partner: 9 }, 'INVALID_TRADE');
    s = act(s, 0, decline);
    s = act(s, 1, { type: 'counterTrade', offerId: id, give: { ore: 1 }, receive: { wood: 1, brick: 0 } });
    expect(s.tradeOffer!.responses[1]).toBe('countered');
  });

  it('een nieuw aanbod of het einde van de beurt annuleert het open aanbod', () => {
    let s = act(setup(), 0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 } });
    const first = s.tradeOffer!.id;
    const replaced = actWithEvents(s, 0, { type: 'offerTrade', give: { wood: 2 }, receive: { ore: 1 } });
    expect(replaced.events[0]).toEqual({ type: 'tradeCancelled', offerId: first });
    expectError(replaced.state, 1, { type: 'respondTrade', offerId: first, accept: true }, 'NO_TRADE_OFFER');

    s = act(replaced.state, 0, { type: 'endTurn' });
    expect(s.tradeOffer).toBeNull();
  });
});
