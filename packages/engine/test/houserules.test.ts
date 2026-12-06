import { describe, expect, it } from 'vitest';
import {
  canMoveRobberTo,
  chooseBotAction,
  createGame,
  createRandom,
  legalActions,
  simulateGame,
  totalPoints,
  totalResources,
} from '../src/index.js';
import { CENTER_HEX, expectError, give, hexVertex, midGame, rollTo } from './helpers.js';

function robberPhase() {
  const s = midGame();
  s.phase = 'moveRobber';
  s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' }; // speler 1: 1 punt
  give(s, 1, { wood: 1 });
  return s;
}

describe('de rover', () => {
  it('mag naar elke andere tegel, ook naast spelers met weinig punten', () => {
    const s = robberPhase();
    expect(canMoveRobberTo(s, 10)).toBe(true);
    expect(canMoveRobberTo(s, CENTER_HEX)).toBe(false);
    expectError(s, 0, { type: 'moveRobber', hex: CENTER_HEX }, 'INVALID_ROBBER_MOVE');
    const hexes = legalActions(s, 0).flatMap((a) => (a.type === 'moveRobber' ? [a.hex] : []));
    expect(hexes).toHaveLength(s.board.hexes.length - 1);
    expect(hexes).not.toContain(s.robber);
  });

  it('ook in een oud opgeslagen spel met de vroegere vriendelijke rover', () => {
    const s = robberPhase();
    (s.config as unknown as Record<string, unknown>).friendlyRobber = true;
    expect(canMoveRobberTo(s, 10)).toBe(true);
    expect(legalActions(s, 0).some((a) => a.type === 'moveRobber' && a.hex === 10)).toBe(true);
  });
});

describe('puntendoel en kaartlimiet', () => {
  it('createGame neemt de huisregels over', () => {
    const s = createGame({ playerCount: 3, seed: 1, victoryPointsToWin: 12, discardLimit: 9 });
    expect(s.config).toEqual({
      playerCount: 3,
      victoryPointsToWin: 12,
      discardLimit: 9,
      buildPhase: false,
      cardsPerResource: 19,
    });
  });

  it('kaartlimiet 9: met 9 kaarten hoef je bij een 7 niet af te leggen', () => {
    const s = midGame();
    s.config.discardLimit = 9;
    s.phase = 'roll';
    s.hasRolled = false;
    give(s, 1, { wood: 9 });
    give(s, 2, { ore: 10 });
    const { state } = rollTo(s, 7);
    expect(state.pendingDiscards).toEqual([0, 0, 5, 0]);
    expect(totalResources(state.players[1]!.hand)).toBe(9);
  });

  it('bots spelen volledige spellen met alle huisregels tegelijk', () => {
    for (let game = 0; game < 10; game++) {
      const initial = createGame({
        playerCount: 4,
        seed: `huis-${game}`,
        victoryPointsToWin: 12,
        discardLimit: 9,
      });
      const { state } = simulateGame(initial, createRandom(game), { bots: chooseBotAction });
      expect(state.phase).toBe('gameOver');
      expect(totalPoints(state, state.winner!)).toBeGreaterThanOrEqual(12);
    }
  });
});
