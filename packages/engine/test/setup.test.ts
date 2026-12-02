import { describe, expect, it } from 'vitest';
import { createGame, legalActions, totalResources, type GameState } from '../src/index.js';
import { act, actWithEvents, CENTER_HEX, expectError, graph, hexEdge, hexVertex, newGame } from './helpers.js';

/** Speel de opbouw met de eerste legale plek voor iedereen. */
function autoSetup(s: GameState): GameState {
  while (s.phase === 'setupSettlement' || s.phase === 'setupRoad') {
    s = act(s, s.currentPlayer, legalActions(s, s.currentPlayer)[0]!);
  }
  return s;
}

describe('nieuw spel', () => {
  it('start in de opbouw met volle bank, 25 ontwikkelingskaarten en rover op de woestijn', () => {
    const s = newGame();
    expect(s.phase).toBe('setupSettlement');
    expect(s.currentPlayer).toBe(0);
    expect(totalResources(s.bank)).toBe(95);
    expect(s.devDeck).toHaveLength(25);
    expect(s.robber).toBe(CENTER_HEX);
    expect(s.players).toHaveLength(4);
    expect(s.players[0]!.pieces).toEqual({ roads: 15, settlements: 5, cities: 4 });
  });

  it('weigert een ongeldig aantal spelers', () => {
    expect(() => createGame({ playerCount: 7, seed: 1 })).toThrow();
    expect(() => createGame({ playerCount: 1, seed: 1 })).toThrow();
  });
});

describe('opbouwronde', () => {
  it('volgt de slangvolgorde 0-1-2-3-3-2-1-0 en begint daarna bij speler 0', () => {
    let s = newGame();
    const order: number[] = [];
    while (s.phase === 'setupSettlement' || s.phase === 'setupRoad') {
      if (s.phase === 'setupSettlement') order.push(s.currentPlayer);
      s = act(s, s.currentPlayer, legalActions(s, s.currentPlayer)[0]!);
    }
    expect(order).toEqual([0, 1, 2, 3, 3, 2, 1, 0]);
    expect(s.phase).toBe('roll');
    expect(s.currentPlayer).toBe(0);
    expect(s.turn).toBe(1);
    for (const p of s.players) expect(p.pieces).toEqual({ roads: 13, settlements: 3, cities: 4 });
  });

  it('alleen het tweede dorp levert grondstoffen op', () => {
    // Tegel 10 (gebergte), 11 (akker), 15 (gebergte) delen een hoekpunt.
    const shared = graph.hexes[10]!.vertices.find(
      (v) => graph.vertices[v]!.hexes.includes(11) && graph.vertices[v]!.hexes.includes(15),
    )!;
    let s = newGame(3);
    const first = actWithEvents(s, 0, { type: 'placeSettlement', vertex: shared });
    expect(first.events.some((e) => e.type === 'setupResources')).toBe(false);
    expect(totalResources(first.state.players[0]!.hand)).toBe(0);
    s = act(first.state, 0, legalActions(first.state, 0)[0]!);

    // Spelers 1, 2, 2, 1 automatisch, daarna speler 0 opnieuw op hetzelfde type plek.
    while (!(s.phase === 'setupSettlement' && s.currentPlayer === 0)) s = act(s, s.currentPlayer, legalActions(s, s.currentPlayer)[0]!);
    const target = hexVertex(18, 3); // onderste punt, alleen aan tegel 18 (weide)
    expect(graph.vertices[target]!.hexes).toEqual([18]);
    const second = actWithEvents(s, 0, { type: 'placeSettlement', vertex: target });
    expect(second.state.players[0]!.hand.wool).toBe(1);
    expect(totalResources(second.state.players[0]!.hand)).toBe(1);
    const woolInHands = second.state.players.reduce((n, pl) => n + pl.hand.wool, 0);
    expect(second.state.bank.wool + woolInHands).toBe(19);
  });

  it('dwingt afstandsregel, beurt en aansluiting van de weg af', () => {
    let s = newGame();
    const v = hexVertex(CENTER_HEX, 0);
    expectError(s, 1, { type: 'placeSettlement', vertex: v }, 'NOT_YOUR_TURN');
    expectError(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 0) }, 'WRONG_PHASE');
    expectError(s, 0, { type: 'rollDice' }, 'WRONG_PHASE');
    expectError(s, 0, { type: 'placeSettlement', vertex: 999 }, 'INVALID_LOCATION');
    s = act(s, 0, { type: 'placeSettlement', vertex: v });
    expect(s.phase).toBe('setupRoad');
    expectError(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 2) }, 'NOT_CONNECTED');
    s = act(s, 0, { type: 'placeRoad', edge: hexEdge(CENTER_HEX, 0) });
    expect(s.currentPlayer).toBe(1);
    expectError(s, 1, { type: 'placeSettlement', vertex: v }, 'OCCUPIED');
    expectError(s, 1, { type: 'placeSettlement', vertex: hexVertex(CENTER_HEX, 1) }, 'DISTANCE_RULE');
  });

  it('is volledig afspeelbaar met de eerste legale actie', () => {
    const s = autoSetup(newGame());
    expect(s.vertices.filter(Boolean)).toHaveLength(8);
    expect(s.edges.filter((e) => e !== null)).toHaveLength(8);
  });

  it('weigert onbekende acties, ook namen van het object-prototype', () => {
    const s = newGame();
    for (const type of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'bestaatNiet']) {
      expectError(s, 0, { type } as never, 'INVALID_ACTION');
    }
    expectError(s, 0, null as never, 'INVALID_ACTION');
  });

  it('wijzigt de invoerstatus nooit (puur)', () => {
    const s = newGame();
    const snapshot = structuredClone(s);
    act(s, 0, { type: 'placeSettlement', vertex: hexVertex(CENTER_HEX, 0) });
    expect(s).toEqual(snapshot);
  });
});
