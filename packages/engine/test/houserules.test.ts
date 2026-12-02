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

function robberPhase(friendly: boolean) {
  const s = midGame();
  s.config.friendlyRobber = friendly;
  s.phase = 'moveRobber';
  s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' }; // speler 1: 1 punt
  give(s, 1, { wood: 1 });
  return s;
}

describe('vriendelijke rover', () => {
  it('zonder huisregel mag de rover overal heen behalve waar hij staat', () => {
    const s = robberPhase(false);
    expect(canMoveRobberTo(s, 10, 0)).toBe(true);
    expect(canMoveRobberTo(s, CENTER_HEX, 0)).toBe(false);
  });

  it('met huisregel niet naast een tegenstander met minder dan 3 punten', () => {
    const s = robberPhase(true);
    expect(canMoveRobberTo(s, 10, 0)).toBe(false);
    expectError(s, 0, { type: 'moveRobber', hex: 10 }, 'INVALID_ROBBER_MOVE');
    expect(legalActions(s, 0).some((a) => a.type === 'moveRobber' && a.hex === 10)).toBe(false);
    expect(canMoveRobberTo(s, 0, 0)).toBe(true); // lege tegel
  });

  it('eigen gebouwen en spelers met 3+ punten zijn niet beschermd', () => {
    const s = robberPhase(true);
    s.vertices[hexVertex(4, 0)] = { owner: 0, kind: 'settlement' };
    expect(canMoveRobberTo(s, 4, 0)).toBe(true);
    s.vertices[hexVertex(0, 0)] = { owner: 1, kind: 'city' }; // speler 1: 3 punten
    expect(canMoveRobberTo(s, 10, 0)).toBe(true);
  });

  it('de woestijn mag altijd', () => {
    const s = robberPhase(true);
    s.robber = 0;
    s.vertices[hexVertex(CENTER_HEX, 1)] = { owner: 2, kind: 'settlement' };
    expect(canMoveRobberTo(s, CENTER_HEX, 0)).toBe(true);
  });
});

describe('puntendoel en kaartlimiet', () => {
  it('createGame neemt de huisregels over', () => {
    const s = createGame({ playerCount: 3, seed: 1, victoryPointsToWin: 12, discardLimit: 9, friendlyRobber: true });
    expect(s.config).toEqual({
      playerCount: 3,
      victoryPointsToWin: 12,
      discardLimit: 9,
      friendlyRobber: true,
      buildPhase: false,
      cardsPerResource: 19,
    });
    expect(createGame({ playerCount: 3, seed: 1 }).config.friendlyRobber).toBe(false);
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
        friendlyRobber: true,
      });
      const { state } = simulateGame(initial, createRandom(game), { bots: chooseBotAction });
      expect(state.phase).toBe('gameOver');
      expect(totalPoints(state, state.winner!)).toBeGreaterThanOrEqual(12);
    }
  });
});
