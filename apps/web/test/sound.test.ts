import { describe, expect, it } from 'vitest';
import { soundsFor } from '../src/game/sound';

describe('soundsFor', () => {
  it('één geluid per soort gebeurtenis', () => {
    expect(
      soundsFor(
        [
          { type: 'diceRolled', player: 0, dice: [2, 3] },
          { type: 'roadPlaced', player: 0, edge: 1 },
          { type: 'roadPlaced', player: 0, edge: 2 },
        ],
        0,
      ),
    ).toEqual(['dice', 'build']);
  });

  it('een stad overstemt gewoon bouwen, winnen overstemt alles', () => {
    expect(
      soundsFor(
        [
          { type: 'roadPlaced', player: 0, edge: 1 },
          { type: 'cityBuilt', player: 0, vertex: 1 },
        ],
        0,
      ),
    ).toEqual(['city']);
    expect(
      soundsFor(
        [
          { type: 'cityBuilt', player: 0, vertex: 1 },
          { type: 'gameWon', player: 0, points: 10 },
        ],
        0,
      ),
    ).toEqual(['win']);
  });

  it('je eigen ruilaanbod geeft geen geluid, dat van een ander wel', () => {
    const offer = {
      id: 1,
      from: 1,
      give: { wood: 1, brick: 0, wool: 0, grain: 0, ore: 0 },
      receive: { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 },
      responses: [null, null, 'pending', 'pending'] as ('pending' | null)[],
    };
    expect(soundsFor([{ type: 'tradeOffered', offer }], 1)).toEqual([]);
    expect(soundsFor([{ type: 'tradeOffered', offer }], 2)).toEqual(['trade']);
  });
});
