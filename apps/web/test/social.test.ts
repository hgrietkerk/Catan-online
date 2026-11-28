import { chooseBotAction, createGame, createRandom, simulateGame, type GameEvent } from '@catan-online/engine';
import { describe, expect, it } from 'vitest';
import { computeAwards } from '../src/game/awards';
import { closeToWinning, momentsFor } from '../src/game/moments';
import { computeStats } from '../src/game/stats';

const names = ['Anna', 'Bram', 'Cem'];

describe('momentsFor', () => {
  it('maakt grote momenten van langste route, riddermacht en monopolie', () => {
    const events: GameEvent[] = [
      { type: 'longestRoadChanged', player: 1, length: 5 },
      { type: 'longestRoadChanged', player: null, length: 0 },
      { type: 'largestArmyChanged', player: 2, knights: 3 },
      { type: 'monopolyResolved', player: 0, resource: 'wool', taken: [0, 2, 3] },
      { type: 'monopolyResolved', player: 0, resource: 'ore', taken: [0, 0, 0] },
      { type: 'turnEnded', next: 1 } as GameEvent,
    ];
    expect(momentsFor(events, names).map((m) => m.text)).toEqual([
      'Bram pakt de langste handelsroute!',
      'Cem heeft de grootste riddermacht!',
      'Anna pakt met Monopolie 5 wol!',
    ]);
  });

  it('"nog 1 punt" komt één keer per speler', () => {
    const announced = new Set<number>();
    expect(closeToWinning([5, 9, 3], 10, announced, names).map((m) => m.text)).toEqual(['Bram heeft nog maar 1 punt nodig!']);
    expect(closeToWinning([9, 9, 3], 10, announced, names).map((m) => m.text)).toEqual(['Anna heeft nog maar 1 punt nodig!']);
    expect(closeToWinning([9, 9, 3], 10, announced, names)).toEqual([]);
  });
});

describe('computeAwards', () => {
  it('geeft prijzen uit de statistieken van een echt (gesimuleerd) spel', () => {
    const events: GameEvent[] = [];
    simulateGame(createGame({ playerCount: 3, seed: 'prijzen' }), createRandom(5), {
      bots: chooseBotAction,
      onStep: (step) => events.push(...step.events),
    });
    const stats = computeStats(events, 3);
    const awards = computeAwards(stats);
    const harvest = awards.find((a) => a.title === 'Rijkste oogst')!;
    expect(harvest.players).toContain(stats.totals.indexOf(Math.max(...stats.totals)));
    expect(awards.find((a) => a.title === 'Pechvogel')!.players).toContain(stats.totals.indexOf(Math.min(...stats.totals)));
    for (const a of awards) {
      expect(a.players.length).toBeGreaterThan(0);
      expect(a.detail).toMatch(/\d/);
    }
  });

  it('laat prijzen weg waar niemand iets voor deed of iedereen gelijk staat', () => {
    const stats = computeStats([], 2);
    expect(computeAwards(stats)).toEqual([]);
  });
});
