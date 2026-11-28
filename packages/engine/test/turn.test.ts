import { describe, expect, it } from 'vitest';
import { computeProduction, totalResources, type GameState } from '../src/index.js';
import {
  act,
  actWithEvents,
  CENTER_HEX,
  expectError,
  give,
  hand,
  hexEdge,
  hexVertex,
  midGame,
  rollTo,
} from './helpers.js';

/** Spel waarin speler 0 nog moet gooien. */
function beforeRoll(): GameState {
  const s = midGame();
  s.phase = 'roll';
  s.hasRolled = false;
  s.dice = null;
  return s;
}

describe('productie', () => {
  // Tegel 10 = gebergte met 8; tegel 7 = akker met 8.
  const setup = () => {
    const s = midGame();
    s.vertices[hexVertex(10, 0)] = { owner: 0, kind: 'settlement' };
    s.vertices[hexVertex(10, 3)] = { owner: 1, kind: 'city' };
    return s;
  };

  it('dorp levert 1 en stad 2 op', () => {
    const gains = computeProduction(setup(), 8);
    expect(gains[0]).toEqual(hand({ ore: 1 }));
    expect(gains[1]).toEqual(hand({ ore: 2 }));
    expect(gains[2]).toEqual(hand({}));
  });

  it('tegel met de rover produceert niet', () => {
    const s = setup();
    s.robber = 10;
    expect(computeProduction(s, 8).every((g) => totalResources(g) === 0)).toBe(true);
  });

  it('bij tekort in de bank krijgt niemand iets, tenzij er maar één ontvanger is', () => {
    const s = setup();
    s.bank.ore = 2; // nodig: 3, twee ontvangers
    expect(computeProduction(s, 8).map((g) => g.ore)).toEqual([0, 0, 0, 0]);

    s.vertices[hexVertex(10, 0)] = null; // alleen speler 1 (stad, wil 2)
    s.bank.ore = 1;
    expect(computeProduction(s, 8).map((g) => g.ore)).toEqual([0, 1, 0, 0]);
  });

  it('gooien deelt grondstoffen uit en gaat naar de hoofdfase', () => {
    const s = beforeRoll();
    s.vertices[hexVertex(10, 0)] = { owner: 2, kind: 'settlement' };
    const { state, events } = rollTo(s, 8);
    expect(state.phase).toBe('main');
    expect(state.players[2]!.hand.ore).toBe(1);
    expect(state.bank.ore).toBe(18);
    expect(events.map((e) => e.type)).toEqual(['diceRolled', 'resourcesProduced']);
    expectError(state, 0, { type: 'rollDice' }, 'WRONG_PHASE');
  });
});

describe('een 7 gooien', () => {
  it('spelers met meer dan 7 kaarten leggen de helft af, daarna rover en stelen', () => {
    const s = beforeRoll();
    give(s, 1, { wood: 5, ore: 4 }); // 9 kaarten → 4 afleggen
    give(s, 2, { grain: 7 }); // precies 7 → niets
    give(s, 3, { brick: 8 }); // 8 → 4
    s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };

    let state = rollTo(s, 7).state;
    expect(state.phase).toBe('discard');
    expect(state.pendingDiscards).toEqual([0, 4, 0, 4]);

    expectError(state, 0, { type: 'moveRobber', hex: 10 }, 'WRONG_PHASE');
    expectError(state, 2, { type: 'discard', resources: { grain: 1 } }, 'INVALID_DISCARD');
    expectError(state, 1, { type: 'discard', resources: { wood: 3 } }, 'INVALID_DISCARD');
    expectError(state, 1, { type: 'discard', resources: { grain: 4 } }, 'INSUFFICIENT_RESOURCES');
    expectError(state, 1, { type: 'discard', resources: { wood: -1, ore: 5 } as never }, 'INVALID_DISCARD');

    // Afleggen kan in willekeurige volgorde, ook door wie niet aan de beurt is.
    state = act(state, 3, { type: 'discard', resources: { brick: 4 } });
    expect(state.phase).toBe('discard');
    state = act(state, 1, { type: 'discard', resources: { wood: 2, ore: 2 } });
    expect(state.phase).toBe('moveRobber');
    expect(totalResources(state.players[1]!.hand)).toBe(5);

    expectError(state, 0, { type: 'moveRobber', hex: CENTER_HEX }, 'INVALID_ROBBER_MOVE');
    expectError(state, 1, { type: 'moveRobber', hex: 10 }, 'NOT_YOUR_TURN');

    // Eén slachtoffer: er wordt automatisch gestolen.
    const moved = actWithEvents(state, 0, { type: 'moveRobber', hex: 10 });
    expect(moved.state.phase).toBe('main');
    expect(moved.state.robber).toBe(10);
    expect(totalResources(moved.state.players[0]!.hand)).toBe(1);
    expect(totalResources(moved.state.players[1]!.hand)).toBe(4);
    const stolen = moved.events.find((e) => e.type === 'stolen');
    expect(stolen).toMatchObject({ thief: 0, victim: 1 });
  });

  it('met meerdere slachtoffers kiest de speler van wie hij steelt', () => {
    const s = beforeRoll();
    give(s, 1, { wood: 1 });
    give(s, 2, { ore: 1 });
    give(s, 3, { grain: 1 });
    s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };
    s.vertices[hexVertex(10, 3)] = { owner: 2, kind: 'city' };
    s.vertices[hexVertex(4, 0)] = { owner: 3, kind: 'settlement' }; // niet aan tegel 10

    let state = rollTo(s, 7).state;
    expect(state.phase).toBe('moveRobber');
    state = act(state, 0, { type: 'moveRobber', hex: 10 });
    expect(state.phase).toBe('steal');
    expectError(state, 0, { type: 'steal', victim: 3 }, 'INVALID_VICTIM');
    expectError(state, 0, { type: 'steal', victim: 0 }, 'INVALID_VICTIM');
    state = act(state, 0, { type: 'steal', victim: 2 });
    expect(state.players[0]!.hand.ore).toBe(1);
    expect(state.players[2]!.hand.ore).toBe(0);
    expect(state.phase).toBe('main');
  });

  it('zonder slachtoffers gaat het spel direct door', () => {
    const state = act(rollTo(beforeRoll(), 7).state, 0, { type: 'moveRobber', hex: 0 });
    expect(state.phase).toBe('main');
  });
});

describe('bouwen', () => {
  const withRoad = () => {
    const s = midGame();
    s.vertices[hexVertex(CENTER_HEX, 0)] = { owner: 0, kind: 'settlement' };
    s.edges[hexEdge(CENTER_HEX, 0)] = 0; // vertex 0 → 1
    return s;
  };

  it('een weg kost hout + baksteen en moet aansluiten', () => {
    const s = withRoad();
    expectError(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 1) }, 'INSUFFICIENT_RESOURCES');
    give(s, 0, { wood: 2, brick: 2 });
    expectError(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 3) }, 'NOT_CONNECTED');
    expectError(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 0) }, 'OCCUPIED');
    const next = act(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 1) });
    expect(next.players[0]!.hand).toEqual(hand({ wood: 1, brick: 1 }));
    expect(next.players[0]!.pieces.roads).toBe(14);
    expect(next.bank.wood).toBe(18);
  });

  it('een weg kan niet door een gebouw van een tegenstander heen', () => {
    const s = withRoad();
    give(s, 0, { wood: 1, brick: 1 });
    s.vertices[hexVertex(CENTER_HEX, 1)] = { owner: 1, kind: 'settlement' };
    expectError(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 1) }, 'NOT_CONNECTED');
  });

  it('een dorp moet aan een eigen weg liggen en de afstandsregel volgen', () => {
    let s = withRoad();
    give(s, 0, { wood: 3, brick: 3, wool: 2, grain: 2 });
    expectError(s, 0, { type: 'placeSettlement', vertex: hexVertex(CENTER_HEX, 1) }, 'DISTANCE_RULE');
    expectError(s, 0, { type: 'placeSettlement', vertex: hexVertex(CENTER_HEX, 3) }, 'NOT_CONNECTED');
    s = act(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 1) });
    s = act(s, 0, { type: 'placeSettlement', vertex: hexVertex(CENTER_HEX, 2) });
    expect(s.vertices[hexVertex(CENTER_HEX, 2)]).toEqual({ owner: 0, kind: 'settlement' });
    expect(s.players[0]!.hand).toEqual(hand({ wood: 1, brick: 1, wool: 1, grain: 1 }));
  });

  it('een stad vervangt een eigen dorp en geeft het dorp terug aan de voorraad', () => {
    const s = withRoad();
    give(s, 0, { grain: 2, ore: 3 });
    expectError(s, 0, { type: 'buildCity', vertex: hexVertex(CENTER_HEX, 3) }, 'INVALID_LOCATION');
    const before = s.players[0]!.pieces;
    const next = act(s, 0, { type: 'buildCity', vertex: hexVertex(CENTER_HEX, 0) });
    expect(next.vertices[hexVertex(CENTER_HEX, 0)]!.kind).toBe('city');
    expect(next.players[0]!.pieces).toEqual({ ...before, cities: before.cities - 1, settlements: before.settlements + 1 });
    expectError(next, 0, { type: 'buildCity', vertex: hexVertex(CENTER_HEX, 0) }, 'INVALID_LOCATION');
  });

  it('kan niet bouwen zonder stukken in de voorraad', () => {
    const s = withRoad();
    give(s, 0, { wood: 1, brick: 1 });
    s.players[0]!.pieces.roads = 0;
    expectError(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 1) }, 'NO_PIECES_LEFT');
  });

  it('niet bouwen voor het gooien of buiten de beurt', () => {
    const s = beforeRoll();
    give(s, 0, { wood: 1, brick: 1 });
    s.edges[hexEdge(CENTER_HEX, 0)] = 0;
    expectError(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 1) }, 'WRONG_PHASE');
    expectError(midGame(), 1, { type: 'endTurn' }, 'NOT_YOUR_TURN');
  });
});

describe('beurt beëindigen', () => {
  it('geeft de beurt door en reset de beurtstatus', () => {
    const s = midGame();
    s.devCardPlayedThisTurn = true;
    const { state, events } = actWithEvents(s, 0, { type: 'endTurn' });
    expect(state.currentPlayer).toBe(1);
    expect(state.turn).toBe(2);
    expect(state.phase).toBe('roll');
    expect(state.hasRolled).toBe(false);
    expect(state.dice).toBeNull();
    expect(state.devCardPlayedThisTurn).toBe(false);
    expect(events).toEqual([{ type: 'turnEnded', player: 0, next: 1 }]);

    const last = midGame();
    last.currentPlayer = 3;
    expect(act(last, 3, { type: 'endTurn' }).currentPlayer).toBe(0);
  });
});
