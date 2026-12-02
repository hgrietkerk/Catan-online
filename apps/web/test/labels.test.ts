import {
  applyAction,
  createGame,
  createRandom,
  resources,
  simulateGame,
  type GameEvent,
} from '@catan-online/engine';
import { describe, expect, it } from 'vitest';
import { describeEvent, formatResources } from '../src/game/labels';

const names = ['Anna', 'Bram', 'Cem', 'Dewi'];

describe('formatResources', () => {
  it('somt alleen aanwezige grondstoffen op', () => {
    expect(formatResources({ wood: 2, ore: 1 })).toBe('2 hout, 1 erts');
    expect(formatResources(resources())).toBe('niets');
  });
});

describe('describeEvent', () => {
  it('beschrijft events in het Nederlands', () => {
    expect(describeEvent({ type: 'diceRolled', player: 1, dice: [3, 4] }, names)).toBe('Bram gooide 3 + 4 = 7.');
    expect(describeEvent({ type: 'stolen', thief: 0, victim: 2, resource: null }, names)).toBe(
      'Anna stal een kaart van Cem.',
    );
    expect(describeEvent({ type: 'stolen', thief: 0, victim: 2, resource: 'wool' }, names)).toBe(
      'Anna stal 1 wol van Cem.',
    );
    expect(describeEvent({ type: 'tradeCancelled', offerId: 1 }, names)).toBeNull();
    expect(describeEvent({ type: 'buildPhase', player: 0, builders: [2, 3] }, names)).toBe('Bouwronde: Cem, Dewi mogen nog bouwen.');
  });

  it('heeft een tekst voor elk event dat in een heel spel voorkomt', () => {
    const seen = new Set<GameEvent['type']>();
    simulateGame(createGame({ playerCount: 4, seed: 'labels' }), createRandom(3), {
      onStep: ({ events }) => {
        for (const e of events) {
          seen.add(e.type);
          const text = describeEvent(e, names);
          if (e.type !== 'tradeCancelled') expect(text, e.type).toMatch(/\S/);
        }
      },
    });
    expect(seen.size).toBeGreaterThan(15);
  });

  it('gebruikt de engine via de alias', () => {
    const s = createGame({ playerCount: 3, seed: 1 });
    expect(applyAction(s, 1, { type: 'rollDice' }).ok).toBe(false);
  });
});
