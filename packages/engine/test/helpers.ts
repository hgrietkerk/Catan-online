import { expect } from 'vitest';
import {
  applyAction,
  createGame,
  resources,
  seedRng,
  STANDARD_GRAPH,
  type Action,
  type BoardLayout,
  type ErrorCode,
  type GameEvent,
  type GameState,
  type PlayerId,
  type ResourceCount,
  type Terrain,
} from '../src/index.js';

export const graph = STANDARD_GRAPH;

/** Middelste tegel van het basisbord (alle hoekpunten liggen landinwaarts). */
export const CENTER_HEX = 9;

/**
 * Vast testbord. Rijen (3-4-5-4-3) van boven naar beneden:
 *   0 bos 11    1 weide 12   2 akker 9
 *   3 heuvels 4  4 gebergte 6  5 bos 5  6 weide 10
 *   7 akker 8   8 heuvels 11  9 woestijn  10 gebergte 8  11 akker 3
 *   12 bos 4    13 weide 9    14 heuvels 10  15 gebergte 3
 *   16 bos 2    17 akker 6    18 weide 5
 */
export function fixedBoard(): BoardLayout {
  const tiles: [Terrain, number | null][] = [
    ['forest', 11], ['pasture', 12], ['fields', 9],
    ['hills', 4], ['mountains', 6], ['forest', 5], ['pasture', 10],
    ['fields', 8], ['hills', 11], ['desert', null], ['mountains', 8], ['fields', 3],
    ['forest', 4], ['pasture', 9], ['hills', 10], ['mountains', 3],
    ['forest', 2], ['fields', 6], ['pasture', 5],
  ];
  return {
    hexes: tiles.map(([terrain, number]) => ({ terrain, number })),
    ports: [
      { edge: graph.coastalEdges[0]!, type: 'generic' },
      { edge: graph.coastalEdges[3]!, type: 'wood' },
      { edge: graph.coastalEdges[7]!, type: 'brick' },
      { edge: graph.coastalEdges[10]!, type: 'generic' },
      { edge: graph.coastalEdges[13]!, type: 'wool' },
      { edge: graph.coastalEdges[17]!, type: 'generic' },
      { edge: graph.coastalEdges[20]!, type: 'grain' },
      { edge: graph.coastalEdges[23]!, type: 'ore' },
      { edge: graph.coastalEdges[27]!, type: 'generic' },
    ],
  };
}

export function newGame(playerCount = 4, seed: number | string = 'test'): GameState {
  return createGame({ playerCount, seed, board: fixedBoard() });
}

/**
 * Spel in de hoofdfase van beurt 1 (speler 0, al gegooid), zonder opbouw.
 * Gebouwen en wegen worden in tests rechtstreeks gezet.
 */
export function midGame(playerCount = 4, seed: number | string = 'mid'): GameState {
  const s = newGame(playerCount, seed);
  s.phase = 'main';
  s.turn = 1;
  s.setupIndex = s.setupOrder.length;
  s.hasRolled = true;
  s.dice = [3, 4];
  return s;
}

/** Geef speler `p` grondstoffen (uit de bank, zodat totalen kloppen). */
export function give(s: GameState, p: PlayerId, amount: Partial<ResourceCount>): void {
  for (const [r, n] of Object.entries(amount) as [keyof ResourceCount, number][]) {
    s.bank[r] -= n;
    s.players[p]!.hand[r] += n;
  }
}

export function hand(partial: Partial<ResourceCount>): ResourceCount {
  return resources(partial);
}

export function act(s: GameState, p: PlayerId, action: Action): GameState {
  return actWithEvents(s, p, action).state;
}

export function actWithEvents(s: GameState, p: PlayerId, action: Action): { state: GameState; events: GameEvent[] } {
  const result = applyAction(s, p, action);
  if (!result.ok) throw new Error(`Onverwacht geweigerd: ${JSON.stringify(action)} → ${result.error.code}: ${result.error.message}`);
  return { state: result.state, events: result.events };
}

export function expectError(s: GameState, p: PlayerId, action: Action, code: ErrorCode): void {
  const result = applyAction(s, p, action);
  expect(result.ok, `verwacht ${code} voor ${JSON.stringify(action)}`).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

/** Gooi met de dobbelstenen en zorg dat het totaal `total` is (zoekt een passende RNG-seed). */
export function rollTo(s: GameState, total: number): { state: GameState; events: GameEvent[] } {
  for (let i = 0; i < 10_000; i++) {
    const attempt = structuredClone(s);
    attempt.rng = seedRng(`roll-${i}`);
    const result = applyAction(attempt, attempt.currentPlayer, { type: 'rollDice' });
    if (result.ok && result.state.dice![0] + result.state.dice![1] === total) return result;
  }
  throw new Error(`Geen worp ${total} gevonden`);
}

export const hexVertex = (hex: number, corner: number) => graph.hexes[hex]!.vertices[corner]!;
export const hexEdge = (hex: number, side: number) => graph.hexes[hex]!.edges[side]!;
