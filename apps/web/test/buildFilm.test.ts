import { createGame, type GameEvent, type GameState } from '@catan-online/engine';
import { BUILD_FILM_MS } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import {
  cityScript,
  FILM,
  FilmDirector,
  filmedCues,
  filmTimes,
  NO_FILM,
  pickShot,
  settlementScript,
  type FilmPiece,
} from '../src/game/buildFilm';
import type { FxCue } from '../src/game/fxCues';

const state = createGame({ playerCount: 4, seed: 'filmpje' });
const main = { board: state.board, robber: state.robber, vertices: state.vertices, phase: 'main' as GameState['phase'] };
const setup = { ...main, phase: 'setupSettlement' as GameState['phase'] };

const settle = (vertex: number, player = 0): GameEvent => ({ type: 'settlementPlaced', player, vertex });
const city = (vertex: number, player = 0): GameEvent => ({ type: 'cityBuilt', player, vertex });
const road = (edge: number, player = 0): GameEvent => ({ type: 'roadPlaced', player, edge });
const rolled: GameEvent = { type: 'diceRolled', player: 1, dice: [3, 4] };

/** Een regisseur met een klok die we zelf verzetten. */
function director() {
  let now = 1000;
  const d = new FilmDirector(() => now);
  const changes: number[] = [];
  d.subscribe(() => changes.push(now));
  return {
    d,
    changes,
    at: (ms: number) => {
      now = ms;
    },
  };
}

/** Tien eerdere gebeurtenissen, dan wat er nu bij komt. */
const history: GameEvent[] = Array.from({ length: 10 }, () => rolled);
const after = (...added: GameEvent[]) => [...history, ...added];

describe('bouwfilmpje: het draaiboek', () => {
  it('is binnen de tijd die bots wachten klaar, voor dorp en stad', () => {
    for (const piece of ['settlement', 'city'] as FilmPiece[]) {
      const t = filmTimes(piece);
      expect(t.end * 1000).toBeLessThanOrEqual(BUILD_FILM_MS);
      expect(t.build).toBeLessThan(FILM.zoomIn);
      expect(t.build).toBeLessThan(t.out);
      expect(t.reveal).toBeGreaterThan(t.out);
      expect(t.reveal).toBeLessThan(t.end);
    }
  });

  it('elk onderdeel en elk geluid valt tussen het begin van de bouw en het uitzoomen', () => {
    for (const script of [settlementScript(), cityScript()]) {
      const { build, out } = script.times;
      for (const [part, at] of Object.entries(script.parts)) {
        expect(at, part).toBeGreaterThanOrEqual(build);
        expect(at, part).toBeLessThan(out);
      }
      for (const s of script.sounds) {
        expect(s.at).toBeGreaterThanOrEqual(build);
        expect(s.at).toBeLessThan(out);
        expect(s.vol).toBeGreaterThan(0);
        expect(s.vol).toBeLessThanOrEqual(1);
      }
    }
  });

  it('dorp: paaltjes, fundering, geraamte, muren, dak en deur, in die volgorde', () => {
    const p = settlementScript().parts;
    const order = [p.ground, p.stake0, p.stake3, p.base, p.frame, p.rafters, p.front, p.side, p.roof, p.door];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(p.toolAway).toBeGreaterThan(p.tool);
    expect(settlementScript().sounds.filter((s) => s.sound === 'hammer')).toHaveLength(5);
  });

  it('stad: steigers, stof, de toren laag voor laag, bovenkant, licht en vlag; de steigers gaan weer weg', () => {
    const p = cityScript().parts;
    const order = [p.scaffold, p.dust, p.swap, p.row0, p.row1, p.row2, p.row3, p.top, p.window, p.flag];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(p.unscaffold).toBeGreaterThan(p.row3);
    const sounds = cityScript().sounds.map((s) => s.sound);
    expect(sounds).toContain('saw');
    expect(sounds).toContain('stones');
    expect(sounds).toContain('thudHeavy');
  });
});

describe('bouwfilmpje: welke bouw', () => {
  const s: FxCue = { kind: 'build', piece: 'settlement', vertex: 4, player: 2 };
  const c: FxCue = { kind: 'build', piece: 'city', vertex: 9, player: 1 };
  const r: FxCue = { kind: 'road', edge: 3, player: 2 };

  it('de eerste bouw van de reeks; een weg alleen is geen filmpje', () => {
    expect(pickShot(7, [r, s, c], 'main')).toEqual({ id: 7, piece: 'settlement', vertex: 4, player: 2 });
    expect(pickShot(7, [c], 'main')).toMatchObject({ piece: 'city', vertex: 9, player: 1 });
    expect(pickShot(7, [r], 'main')).toBeNull();
  });

  it('niet in de opbouwronde (daar komen er acht achter elkaar)', () => {
    expect(pickShot(7, [s], 'setupSettlement')).toBeNull();
    expect(pickShot(7, [s], 'setupRoad')).toBeNull();
  });

  it('de gefilmde bouw wordt gemarkeerd, de rest blijft zoals het was', () => {
    const plan = { shot: { id: 1, piece: 'settlement' as const, vertex: 4, player: 2 }, zoom: true, delay: 3 };
    const twice: FxCue = { ...s };
    const marked = filmedCues([r, s, twice, c], plan);
    expect(marked).toEqual([r, { ...s, filmed: true }, twice, c]);
    expect(filmedCues([s], { ...plan, zoom: false })).toEqual([s]);
    expect(filmedCues([s], NO_FILM)).toEqual([s]);
  });
});

describe('bouwfilmpje: de regisseur', () => {
  it('een dorp in het spel: filmpje begint, de andere effecten wachten tot het eind', () => {
    const { d, changes } = director();
    const events = after(settle(5));
    const plan = d.plan(events, history.length, main);
    expect(plan.shot).toEqual({ id: events.length, piece: 'settlement', vertex: 5, player: 0 });
    expect(plan.zoom).toBe(true);
    expect(plan.delay).toBe(filmTimes('settlement').end);
    expect(d.current()).toMatchObject({ still: false, start: 1000, cutAt: null, revealed: false });
    expect(d.current()!.end).toBe(1000 + filmTimes('settlement').end * 1000);
    expect(changes).toHaveLength(1);
  });

  it('iedereen die het vraagt krijgt hetzelfde antwoord, ook later', () => {
    const { d, at } = director();
    const events = after(city(5));
    const first = d.plan(events, history.length, main);
    at(1500);
    expect(d.plan(events, history.length, main)).toBe(first);
    expect(first.delay).toBe(filmTimes('city').end);
  });

  it('niets bij de opbouwronde, wegen of dobbelstenen', () => {
    const { d } = director();
    expect(d.plan(after(settle(5)), history.length, setup)).toEqual(NO_FILM);
    expect(d.plan(after(settle(5), road(1)), history.length + 1, main)).toEqual(NO_FILM);
    expect(d.plan(after(settle(5), road(1), rolled), history.length + 2, main)).toEqual(NO_FILM);
    expect(d.current()).toBeNull();
  });

  it('niet bij het inhalen van een hele reeks (terugkomen in een spel)', () => {
    const { d } = director();
    expect(d.plan([settle(5)], 0, main).shot).not.toBeNull();
    const other = director();
    const many = [...Array.from({ length: 20 }, () => rolled), settle(5)];
    expect(other.d.plan(many, 0, main)).toEqual(NO_FILM);
  });

  it('uit in het menu of even gepauzeerd: geen filmpje', () => {
    const off = director();
    off.d.enabled = false;
    expect(off.d.plan(after(settle(5)), history.length, main)).toEqual(NO_FILM);
    const paused = director();
    paused.d.paused = true;
    expect(paused.d.plan(after(settle(5)), history.length, main)).toEqual(NO_FILM);
  });

  it('verborgen tabblad: geen filmpje', () => {
    const d = new FilmDirector(
      () => 0,
      () => false,
    );
    expect(d.plan(after(settle(5)), history.length, main)).toEqual(NO_FILM);
  });

  it('verminderde beweging: alleen het huis, het bord staat stil en niets hoeft te wachten', () => {
    const { d } = director();
    d.still = true;
    const plan = d.plan(after(settle(5)), history.length, main);
    expect(plan).toMatchObject({ zoom: false, delay: 0 });
    expect(plan.shot).not.toBeNull();
    expect(d.current()).toMatchObject({ still: true, revealed: true });
    expect(d.current()!.end).toBe(1000 + FILM.still * 1000);
  });

  it('gaat het spel verder tijdens het filmpje: snel uitzoomen, het nieuwe komt daarna', () => {
    const { d, at } = director();
    const first = after(settle(5));
    d.plan(first, history.length, main);
    at(2000);
    const next = [...first, road(2, 1)];
    const plan = d.plan(next, first.length, main);
    expect(plan.shot).toBeNull();
    expect(plan.delay).toBeCloseTo(FILM.cut, 5);
    expect(d.current()).toMatchObject({ cutAt: 2000, revealed: true, end: 2000 + FILM.cut * 1000 });
  });

  it('niet opstapelen: een nieuwe bouw tijdens een filmpje krijgt geen eigen filmpje', () => {
    const { d, at } = director();
    const first = after(settle(5));
    const shot = d.plan(first, history.length, main).shot!;
    at(1200);
    const plan = d.plan([...first, city(5)], first.length, main);
    expect(plan.shot).toBeNull();
    expect(d.current()!.shot).toBe(shot);
  });

  it('niets nieuws op het bord (bijv. de beurt gaat over): het filmpje loopt gewoon door', () => {
    const { d, at } = director();
    const first = after(settle(5));
    d.plan(first, history.length, main);
    at(1500);
    const other: GameEvent = { type: 'turnEnded', player: 0, next: 1 };
    expect(d.plan([...first, other], first.length, main)).toEqual(NO_FILM);
    expect(d.current()!.cutAt).toBeNull();
  });

  it('na afloop begint een volgend filmpje gewoon', () => {
    const { d, at } = director();
    const first = after(settle(5));
    d.plan(first, history.length, main);
    at(1000 + filmTimes('settlement').end * 1000 + 1);
    const plan = d.plan([...first, city(5)], first.length, main);
    expect(plan.shot).toMatchObject({ piece: 'city' });
  });

  it('overslaan, tonen en klaar', () => {
    const { d, at, changes } = director();
    const shot = d.plan(after(settle(5)), history.length, main).shot!;
    d.reveal(shot.id + 1);
    expect(d.current()!.revealed).toBe(false);
    d.reveal(shot.id);
    expect(d.current()!.revealed).toBe(true);
    at(1300);
    d.skip();
    expect(d.current()).toMatchObject({ cutAt: 1300, end: 1300 + FILM.cut * 1000 });
    d.skip();
    expect(d.current()!.cutAt).toBe(1300);
    d.finish(shot.id + 1);
    expect(d.current()).not.toBeNull();
    d.finish(shot.id);
    expect(d.current()).toBeNull();
    expect(changes).toEqual([1000, 1000, 1300, 1300]);
  });

  it('minder gebeurtenissen dan net (een nieuw spel): oude antwoorden tellen niet meer', () => {
    const { d, at } = director();
    const first = after(settle(5));
    d.plan(first, history.length, main);
    at(60_000);
    d.plan([rolled], 0, main);
    const again = d.plan(first, history.length, main);
    expect(again.shot).not.toBeNull();
    expect(d.current()!.start).toBe(60_000);
  });
});
