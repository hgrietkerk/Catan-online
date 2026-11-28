import { describe, expect, it } from 'vitest';
import { eventsFor, totalPoints, type DevCardType, type GameState } from '../src/index.js';
import { act, actWithEvents, CENTER_HEX, expectError, give, hand, hexEdge, hexVertex, midGame } from './helpers.js';

function withCard(type: DevCardType, boughtOnTurn = 0, s: GameState = midGame()): GameState {
  s.players[0]!.devCards.push({ type, boughtOnTurn });
  return s;
}

describe('ontwikkelingskaarten kopen', () => {
  it('kost wol + graan + erts en de kaart blijft geheim voor anderen', () => {
    const s = midGame();
    give(s, 0, { wool: 1, grain: 1, ore: 1 });
    const top = s.devDeck[s.devDeck.length - 1]!;
    const { state, events } = actWithEvents(s, 0, { type: 'buyDevCard' });
    expect(state.devDeck).toHaveLength(24);
    expect(state.players[0]!.devCards).toEqual([{ type: top, boughtOnTurn: 1 }]);
    expect(state.players[0]!.hand).toEqual(hand({}));
    expect(eventsFor(events, 0)).toEqual([{ type: 'devCardBought', player: 0, card: top }]);
    expect(eventsFor(events, 1)).toEqual([{ type: 'devCardBought', player: 0, card: null }]);
    expectError(state, 0, { type: 'buyDevCard' }, 'INSUFFICIENT_RESOURCES');
  });

  it('niet als de stapel op is', () => {
    const s = midGame();
    give(s, 0, { wool: 1, grain: 1, ore: 1 });
    s.devDeck = [];
    expectError(s, 0, { type: 'buyDevCard' }, 'NO_DEV_CARD');
  });
});

describe('ontwikkelingskaarten spelen', () => {
  it('niet in de beurt waarin de kaart gekocht is', () => {
    const s = withCard('monopoly', 1);
    expectError(s, 0, { type: 'playMonopoly', resource: 'ore' }, 'NO_DEV_CARD');
  });

  it('maximaal één per beurt', () => {
    let s = withCard('monopoly');
    s = withCard('yearOfPlenty', 0, s);
    s = act(s, 0, { type: 'playMonopoly', resource: 'ore' });
    expectError(s, 0, { type: 'playYearOfPlenty', resources: ['ore', 'ore'] }, 'DEV_CARD_ALREADY_PLAYED');
  });

  it('overwinningspuntkaarten worden niet gespeeld maar tellen mee', () => {
    const s = withCard('victoryPoint');
    expectError(s, 0, { type: 'playKnight' }, 'NO_DEV_CARD');
    expect(totalPoints(s, 0)).toBe(1);
  });

  it('ridder vóór het gooien: rover verplaatsen, daarna alsnog gooien', () => {
    const s = withCard('knight');
    s.phase = 'roll';
    s.hasRolled = false;
    let next = act(s, 0, { type: 'playKnight' });
    expect(next.phase).toBe('moveRobber');
    next = act(next, 0, { type: 'moveRobber', hex: 0 });
    expect(next.phase).toBe('roll');
    expect(next.players[0]!.playedDevCards).toEqual(['knight']);
  });

  it('grootste riddermacht bij 3 ridders, overgenomen bij strikt meer', () => {
    let s = midGame();
    s.players[0]!.playedDevCards = ['knight', 'knight'];
    s.players[1]!.playedDevCards = ['knight', 'knight', 'knight'];
    s.largestArmyHolder = 1;
    s = withCard('knight', 0, s);
    const tie = actWithEvents(s, 0, { type: 'playKnight' });
    expect(tie.state.largestArmyHolder).toBe(1); // 3 = 3: houder blijft

    s.players[0]!.playedDevCards.push('knight'); // 3 ridders, speelt de 4e
    const more = actWithEvents(s, 0, { type: 'playKnight' });
    expect(more.state.largestArmyHolder).toBe(0);
    expect(more.events).toContainEqual({ type: 'largestArmyChanged', player: 0, knights: 4 });
    expect(totalPoints(more.state, 0)).toBe(2);
  });

  it('monopolie neemt alle kaarten van één soort van de anderen', () => {
    const s = withCard('monopoly');
    give(s, 0, { ore: 1 });
    give(s, 1, { ore: 2, wood: 1 });
    give(s, 3, { ore: 3 });
    const { state, events } = actWithEvents(s, 0, { type: 'playMonopoly', resource: 'ore' });
    expect(state.players.map((p) => p.hand.ore)).toEqual([6, 0, 0, 0]);
    expect(state.players[1]!.hand.wood).toBe(1);
    expect(events).toContainEqual({ type: 'monopolyResolved', player: 0, resource: 'ore', taken: [0, 2, 0, 3] });
  });

  it('uitvinding geeft twee grondstoffen uit de bank', () => {
    const s = withCard('yearOfPlenty');
    const state = act(s, 0, { type: 'playYearOfPlenty', resources: ['brick', 'brick'] });
    expect(state.players[0]!.hand).toEqual(hand({ brick: 2 }));
    expect(state.bank.brick).toBe(17);

    const empty = withCard('yearOfPlenty');
    empty.bank.ore = 1;
    expectError(empty, 0, { type: 'playYearOfPlenty', resources: ['ore', 'ore'] }, 'BANK_EMPTY');
    expectError(empty, 0, { type: 'playYearOfPlenty', resources: ['ore'] as never }, 'INVALID_ACTION');
  });

  it('stratenbouw: twee gratis wegen', () => {
    const s = withCard('roadBuilding');
    s.vertices[hexVertex(CENTER_HEX, 0)] = { owner: 0, kind: 'settlement' };
    let state = act(s, 0, { type: 'playRoadBuilding' });
    expect(state.phase).toBe('roadBuilding');
    expectError(state, 0, { type: 'endTurn' }, 'WRONG_PHASE');
    state = act(state, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 0) });
    expect(state.phase).toBe('roadBuilding');
    state = act(state, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 1) });
    expect(state.phase).toBe('main');
    expect(state.players[0]!.hand).toEqual(hand({}));
    expect(state.players[0]!.pieces.roads).toBe(13);
  });

  it('stratenbouw met maar één weg in de voorraad', () => {
    const s = withCard('roadBuilding');
    s.vertices[hexVertex(CENTER_HEX, 0)] = { owner: 0, kind: 'settlement' };
    s.players[0]!.pieces.roads = 1;
    let state = act(s, 0, { type: 'playRoadBuilding' });
    state = act(state, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 0) });
    expect(state.phase).toBe('main');
  });
});

describe('winnen', () => {
  it('wie in de eigen beurt 10 punten haalt, wint — inclusief verborgen punten', () => {
    const s = midGame();
    // 4 steden (8) + 1 dorp (1) = 9 zichtbaar, plus één overwinningspuntkaart in de hand.
    [0, 2, 4].forEach((c) => (s.vertices[hexVertex(CENTER_HEX, c)] = { owner: 0, kind: 'city' }));
    s.vertices[hexVertex(0, 0)] = { owner: 0, kind: 'city' };
    s.vertices[hexVertex(18, 3)] = { owner: 0, kind: 'settlement' };
    s.edges[hexEdge(18, 2)] = 0;
    s.players[0]!.devCards.push({ type: 'victoryPoint', boughtOnTurn: 1 });
    give(s, 0, { wood: 1, brick: 1 });
    const { state, events } = actWithEvents(s, 0, { type: 'placeRoad', edge: hexEdge(18, 1) });
    expect(state.phase).toBe('gameOver');
    expect(state.winner).toBe(0);
    expect(events.at(-1)).toEqual({ type: 'gameWon', player: 0, points: 10 });
    expectError(state, 0, { type: 'endTurn' }, 'GAME_OVER');
  });

  it('niet tijdens de beurt van een ander, wel zodra de eigen beurt begint', () => {
    const s = midGame();
    s.players[1]!.devCards = Array.from({ length: 10 }, () => ({ type: 'victoryPoint' as const, boughtOnTurn: 0 }));
    give(s, 0, { wood: 4 });
    const during = act(s, 0, { type: 'bankTrade', give: 'wood', receive: 'ore' });
    expect(during.phase).toBe('main');
    expect(during.winner).toBeNull();

    const { state, events } = actWithEvents(during, 0, { type: 'endTurn' });
    expect(state.currentPlayer).toBe(1);
    expect(state.winner).toBe(1);
    expect(events.at(-1)).toEqual({ type: 'gameWon', player: 1, points: 10 });
  });
});
