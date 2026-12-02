import { chooseBotAction, createGame, createRandom, simulateGame, type GameEvent, type ResourceCount } from '@catan-online/engine';
import { describe, expect, it } from 'vitest';
import { buildRecaps, recapsSince } from '../src/game/recap';

const names = ['Anna', 'Bot Ada', 'Cem'];
const board = createGame({ playerCount: 3, seed: 'recap' }).board;
const res = (r: Partial<ResourceCount>): ResourceCount => ({ wood: 0, brick: 0, wool: 0, grain: 0, ore: 0, ...r });
const none = res({});

const events: GameEvent[] = [
  // opbouw: telt niet mee
  { type: 'settlementPlaced', player: 0, vertex: 1 },
  { type: 'roadPlaced', player: 0, edge: 1 },
  { type: 'setupResources', player: 0, resources: res({ wood: 1 }) },
  // beurt 1: Anna
  { type: 'diceRolled', player: 0, dice: [2, 3] },
  { type: 'resourcesProduced', roll: 5, gains: [none, none, none] },
  { type: 'turnEnded', player: 0, next: 1 },
  // beurt 2: Bot Ada
  { type: 'diceRolled', player: 1, dice: [4, 4] },
  { type: 'resourcesProduced', roll: 8, gains: [res({ ore: 1 }), res({ wood: 2 }), none] },
  { type: 'roadPlaced', player: 1, edge: 10 },
  { type: 'roadPlaced', player: 1, edge: 11 },
  { type: 'settlementPlaced', player: 1, vertex: 20 },
  { type: 'bankTraded', player: 1, give: 'ore', giveCount: 4, receive: 'grain' },
  { type: 'longestRoadChanged', player: 1, length: 5 },
  { type: 'turnEnded', player: 1, next: 2 },
  // beurt 3: Cem (nog bezig): 7, rover, stelen van Anna
  { type: 'diceRolled', player: 2, dice: [3, 4] },
  { type: 'discarded', player: 0, resources: res({ wood: 2, ore: 2 }) },
  { type: 'robberMoved', player: 2, hex: 0 },
  { type: 'stolen', thief: 2, victim: 0, resource: 'wool' },
];

describe('buildRecaps', () => {
  const recaps = buildRecaps(events, names, 0, board);

  it('slaat de opbouw over en vat elke beurt samen', () => {
    expect(recaps.map((r) => [r.player, r.ongoing])).toEqual([
      [0, false],
      [1, false],
      [2, true],
    ]);
    expect(recaps[0]!.items.map((i) => i.text)).toEqual(['gooide 5', 'niemand kreeg grondstoffen', 'deed verder niets']);
    expect(recaps[1]!.items.map((i) => i.text)).toEqual([
      'gooide 8',
      'kreeg 2 hout; jij kreeg 1 erts',
      'bouwde 2 wegen en een dorp',
      'ruilde 4 erts met de bank voor 1 graan',
      'pakte de langste handelsroute (5)',
    ]);
    expect(recaps[1]!.vertices).toEqual([20]);
    expect(recaps[1]!.edges).toEqual([10, 11]);
  });

  it('spreekt jou aan bij afleggen en stelen', () => {
    const tile = board.hexes[0]!;
    expect(recaps[2]!.items.map((i) => i.text)).toEqual([
      'gooide 7',
      'jij legde 2 hout, 2 erts af',
      expect.stringMatching(new RegExp(`^zette de rover op .*${tile.number ?? ''}$`)),
      'stal 1 wol van jou',
    ]);
  });

  it('recapsSince: alleen de anderen sinds jouw vorige beurt', () => {
    expect(recapsSince(recaps, 0).map((r) => r.player)).toEqual([1, 2]);
    expect(recapsSince(recaps, 1).map((r) => r.player)).toEqual([2]);
    expect(recapsSince(recaps, 2).map((r) => r.player)).toEqual([0, 1]); // Cem is zelf nog bezig
    expect(recapsSince(recaps, null)).toHaveLength(2);
  });

  it('bouwronde: wat anderen na jouw beurt bouwden, staat er apart bij', () => {
    const evs: GameEvent[] = [
      { type: 'diceRolled', player: 1, dice: [3, 3] },
      { type: 'resourcesProduced', roll: 6, gains: [none, none, none] },
      { type: 'buildPhase', player: 1, builders: [2, 0] },
      { type: 'roadPlaced', player: 2, edge: 5 },
      { type: 'cityBuilt', player: 0, vertex: 7 },
      { type: 'turnEnded', player: 1, next: 2 },
    ];
    const [r] = buildRecaps(evs, names, 0, board);
    expect(r!.items.map((i) => i.text)).toEqual([
      'gooide 6',
      'niemand kreeg grondstoffen',
      'bouwronde: Cem bouwde een weg',
      'bouwronde: jij bouwde een stad',
      'deed verder niets',
    ]);
    // Wat jij zelf bouwde, licht niet op.
    expect(r!.edges).toEqual([5]);
    expect(r!.vertices).toEqual([]);
  });

  it('werkt op een volledig (gesimuleerd) spel', () => {
    const all: GameEvent[] = [];
    simulateGame(createGame({ playerCount: 3, seed: 'recap-sim' }), createRandom(9), {
      bots: chooseBotAction,
      onStep: (s) => all.push(...s.events),
    });
    const full = buildRecaps(all, names, 0, board);
    expect(full.length).toBeGreaterThan(20);
    for (const r of full) {
      expect(r.items.length).toBeGreaterThan(0);
      for (const item of r.items) expect(item.text).not.toBe('');
    }
    expect(full.at(-1)!.items.at(-1)!.text).toMatch(/^won het spel met \d+ punten!$/);
  });
});
