import { describe, expect, it } from 'vitest';
import { eventsFor, viewFor, type GameEvent } from '../src/index.js';
import { give, hand, midGame } from './helpers.js';

describe('gefilterde weergave', () => {
  const setup = () => {
    const s = midGame();
    give(s, 0, { wood: 2, ore: 1 });
    give(s, 1, { brick: 3 });
    s.players[1]!.devCards.push({ type: 'victoryPoint', boughtOnTurn: 0 });
    return s;
  };

  it('toont de eigen hand en kaarten, maar van anderen alleen aantallen', () => {
    const view = viewFor(setup(), 0);
    expect(view.me).toEqual({
      id: 0,
      hand: hand({ wood: 2, ore: 1 }),
      devCards: [],
      totalPoints: 0,
      tradeRatios: hand({ wood: 4, brick: 4, wool: 4, grain: 4, ore: 4 }),
    });
    expect(view.players.every((p) => p.finalPoints === null)).toBe(true);
    expect(view.players[1]).toMatchObject({ resourceCount: 3, devCardCount: 1, publicPoints: 0 });
    expect(view.players[1]).not.toHaveProperty('hand');
    expect(view.players[1]).not.toHaveProperty('devCards');
  });

  it('lekt nooit geheime informatie', () => {
    const s = setup();
    for (const viewer of [0, 2, null]) {
      const json = JSON.stringify(viewFor(s, viewer));
      expect(json).not.toContain('"rng"');
      expect(json).not.toContain('"devDeck"');
      expect(json).not.toContain('"type":"victoryPoint"'); // de VP-kaart van speler 1
      expect(json).not.toContain('"brick":3');
    }
    const own = viewFor(s, 1);
    expect(own.me!.totalPoints).toBe(1);
    expect(own.players[1]!.publicPoints).toBe(0);
  });

  it('onthult alle punten zodra het spel voorbij is', () => {
    const s = setup();
    s.phase = 'gameOver';
    expect(viewFor(s, 0).players[1]!.finalPoints).toBe(1);
  });

  it('toeschouwers krijgen geen eigen hand', () => {
    expect(viewFor(setup(), null).me).toBeNull();
  });

  it('de weergave is een kopie (aanpassen raakt de status niet)', () => {
    const s = setup();
    const view = viewFor(s, 0);
    view.me!.hand.wood = 99;
    view.vertices[0] = { owner: 3, kind: 'city' };
    expect(s.players[0]!.hand.wood).toBe(2);
    expect(s.vertices[0]).toBeNull();
  });

  it('filtert gestolen kaarten voor wie er niet bij betrokken is', () => {
    const events: GameEvent[] = [{ type: 'stolen', thief: 0, victim: 1, resource: 'ore' }];
    expect(eventsFor(events, 0)[0]).toMatchObject({ resource: 'ore' });
    expect(eventsFor(events, 1)[0]).toMatchObject({ resource: 'ore' });
    expect(eventsFor(events, 2)[0]).toMatchObject({ resource: null });
    expect(eventsFor(events, null)[0]).toMatchObject({ resource: null });
  });
});
