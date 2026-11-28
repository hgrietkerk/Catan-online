import { chooseBotAction, createGame, createRandom, eventsFor, RESOURCES, simulateGame, type GameEvent } from '@catan-online/engine';
import { describe, expect, it } from 'vitest';
import { computeStats } from '../src/game/stats';

describe('computeStats', () => {
  it('telt opbrengst, stelen, afleggen, ruilen en worpen', () => {
    const events: GameEvent[] = [
      { type: 'setupResources', player: 0, resources: { wood: 1, brick: 1, wool: 0, grain: 0, ore: 0 } },
      { type: 'diceRolled', player: 0, dice: [3, 5] },
      {
        type: 'resourcesProduced',
        roll: 8,
        gains: [
          { wood: 0, brick: 0, wool: 0, grain: 0, ore: 2 },
          { wood: 1, brick: 0, wool: 0, grain: 0, ore: 0 },
        ],
      },
      { type: 'diceRolled', player: 1, dice: [3, 4] },
      { type: 'discarded', player: 0, resources: { wood: 0, brick: 0, wool: 0, grain: 0, ore: 2 } },
      { type: 'robberMoved', player: 1, hex: 3 },
      { type: 'stolen', thief: 1, victim: 0, resource: null },
      { type: 'monopolyResolved', player: 0, resource: 'wood', taken: [0, 3] },
      { type: 'yearOfPlentyResolved', player: 1, resources: ['ore', 'ore'] },
      { type: 'bankTraded', player: 0, give: 'wood', giveCount: 4, receive: 'ore' },
      {
        type: 'tradeCompleted',
        offerId: 1,
        from: 1,
        partner: 0,
        give: { wood: 1, brick: 0, wool: 0, grain: 0, ore: 0 },
        receive: { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 },
      },
    ];
    const stats = computeStats(events, 2);
    expect(stats.rolls).toEqual([8, 7]);
    expect(stats.totals).toEqual([4, 1]);
    expect(stats.players[0]).toMatchObject({
      produced: { wood: 1, brick: 1, wool: 0, grain: 0, ore: 2 },
      discarded: 2,
      lostToRobber: 1,
      fromDevCards: 3,
      bankTrades: 1,
      playerTrades: 1,
      rolls: 1,
      sevens: 0,
    });
    expect(stats.players[1]).toMatchObject({ stole: 1, lostToMonopoly: 3, fromDevCards: 2, sevens: 1, robberMoves: 1 });
  });

  it('klopt met een volledig botspel, ook gezien door een tegenstander', () => {
    const events: GameEvent[] = [];
    const { state } = simulateGame(createGame({ playerCount: 4, seed: 'stats' }), createRandom(5), {
      bots: chooseBotAction,
      onStep: ({ events: e }) => events.push(...e),
    });
    const full = computeStats(events, 4);
    const seenByOne = computeStats(eventsFor(events, 1), 4);
    expect(seenByOne).toEqual(full); // alleen aantallen, dus gefilterde events geven hetzelfde

    // Totale opbrengst = alles wat via dobbelstenen en opbouw uit de bank kwam.
    const produced = events.reduce((n, e) => {
      if (e.type === 'resourcesProduced') return n + e.gains.reduce((m, g) => m + RESOURCES.reduce((k, r) => k + g[r], 0), 0);
      if (e.type === 'setupResources') return n + RESOURCES.reduce((k, r) => k + e.resources[r], 0);
      return n;
    }, 0);
    expect(full.totals.reduce((a, b) => a + b, 0)).toBe(produced);
    expect(full.rolls).toHaveLength(full.players.reduce((n, p) => n + p.rolls, 0));
    expect(state.phase).toBe('gameOver');
  });
});
