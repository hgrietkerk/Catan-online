import { createGame, graphForBoard, type GameEvent, type GameState, type Resource } from '@catan-online/engine';
import { describe, expect, it } from 'vitest';
import { shouldPlay } from '../src/components/FxLayer';
import { FxWorld, PARTICLE_LIMIT, type Pt } from '../src/game/fx';
import { fxCues, MAX_FLYING_CARDS } from '../src/game/fxCues';

/** Voorspelbaar toeval, zodat de tests elke keer hetzelfde zien. */
function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const world = () => new FxWorld(seeded());
const at: Pt = { x: 400, y: 300 };

/** Laat de tijd lopen in beelden van 1/60 s. */
function run(w: FxWorld, seconds: number, each?: () => void) {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    w.step(1 / 60);
    each?.();
  }
}

/** Tot alles uitgespeeld is (of hooguit tien seconden). */
function settle(w: FxWorld): number {
  let n = 0;
  while (w.busy && n < 600) {
    w.step(1 / 60);
    n++;
  }
  return n / 60;
}

/** Een canvas zonder scherm: onthoudt welke tekenopdrachten er kwamen. */
function recorder() {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) =>
      key in target
        ? target[key]
        : (..._args: unknown[]) => {
            calls.push(key);
            return key === 'createLinearGradient' ? { addColorStop: () => {} } : undefined;
          },
    set: (target, key: string, value) => {
      target[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('effectenmotor: bouwen', () => {
  it('een eigen stad: ring, en bij het neerkomen schudden, flits, schokgolven, confetti, bundel, "+1 punt" en vuurwerk', () => {
    const w = world();
    w.build('city', at, '#c0392b', { mine: true });
    expect(w.rings).toHaveLength(1);
    expect(w.busy).toBe(true);
    run(w, 0.3);
    expect(w.shake).toBeGreaterThan(3);
    expect(w.flash).toBeGreaterThan(0.1);
    expect(w.rings.length).toBeGreaterThanOrEqual(2);
    expect(w.beams).toHaveLength(1);
    expect(w.labels.map((l) => l.text)).toEqual(['+1 punt']);
    expect(w.rockets).toHaveLength(3);
    expect(w.particles.some((p) => p.kind === 'confetti')).toBe(true);
    expect(w.particles.some((p) => p.kind === 'dust')).toBe(true);
    // Na het vuurwerk: vonken van de knallen.
    run(w, 1.2);
    expect(w.rockets).toHaveLength(0);
    expect(w.particles.some((p) => p.kind === 'spark')).toBe(true);
  });

  it('een dorp van een ander is kleiner: geen vuurwerk, geen flits, minder schudden', () => {
    const mine = world();
    const other = world();
    mine.build('settlement', at, '#2f6fb3', { mine: true });
    other.build('settlement', at, '#2f6fb3', { mine: false });
    run(mine, 0.3);
    run(other, 0.3);
    expect(other.rockets).toHaveLength(0);
    expect(other.flash).toBe(0);
    expect(other.shake).toBeLessThan(mine.shake);
    expect(other.particles.length).toBeLessThan(mine.particles.length);
    expect(mine.rockets).toHaveLength(2);
  });

  it('loopt vanzelf af: daarna niets meer te doen, het bord staat weer stil', () => {
    const w = world();
    w.build('city', at, '#c0392b', { mine: true });
    w.road({ x: 100, y: 100 }, { x: 160, y: 100 }, '#c0392b', { mine: true });
    w.points(at, '+2 punten', '#c0392b', { mine: true });
    const took = settle(w);
    expect(took).toBeGreaterThan(1);
    expect(took).toBeLessThan(6);
    expect(w.busy).toBe(false);
    expect(w.particles.length + w.rings.length + w.beams.length + w.labels.length + w.rockets.length).toBe(0);
    expect(w.shakeOffset()).toEqual({ x: 0, y: 0 });
  });
});

describe('effectenmotor: weg, oogst en feest', () => {
  it('een weg: stof langs de weg, dan een ring in het midden', () => {
    const w = world();
    w.road({ x: 100, y: 100 }, { x: 200, y: 140 }, '#e67e22', { mine: true });
    run(w, 0.2);
    expect(w.particles.length).toBeGreaterThan(0);
    expect(w.rings).toHaveLength(0);
    run(w, 0.35);
    expect(w.rings).toHaveLength(1);
    expect(w.rings[0]).toMatchObject({ x: 150, y: 120 });
    expect(w.shake).toBeGreaterThan(0);
  });

  it('oogst: na de dobbelstenen een bundel per tegel, en de kaarten vliegen één voor één', () => {
    const w = world();
    const hexes = [
      { at: { x: 300, y: 300 }, resource: 'wood' as Resource },
      { at: { x: 500, y: 260 }, resource: 'ore' as Resource },
    ];
    const to = { x: 400, y: 700 };
    const cards = [hexes[0]!, hexes[0]!, hexes[1]!].map((h) => ({ from: h.at, to, resource: h.resource }));
    w.produce(hexes, cards, 0.55);
    expect(w.flights).toHaveLength(3);
    expect(w.beams).toHaveLength(0);
    const starts = w.flights.map((f) => f.start);
    expect(starts[1]! - starts[0]!).toBeCloseTo(0.13);
    expect(starts[0]).toBeCloseTo(0.9);
    run(w, 0.6);
    expect(w.beams).toHaveLength(2);
    run(w, 2.5);
    expect(w.flights).toHaveLength(0);
  });

  it('elke kaart meldt zijn landing, op het moment dat hij aankomt (dan gaat de teller omhoog)', () => {
    const w = world();
    const at = { x: 300, y: 300 };
    const landed: [number, number][] = [];
    const cards = [0, 1].map((i) => ({ from: at, to: { x: 400, y: 700 }, resource: 'wood' as Resource, onLand: () => landed.push([i, w.t]) }));
    w.produce([{ at, resource: 'wood' }], cards, 0.55);
    run(w, 1.8);
    expect(landed).toEqual([]);
    run(w, 0.4);
    expect(landed.map(([i]) => i)).toEqual([0, 1]);
    // Op het geplande moment (in stappen van 1/60 s): vertrek + vlucht.
    expect(landed[0]![1]).toBeCloseTo(0.55 + 0.35 + 0.95, 1);
    expect(landed[1]![1]).toBeCloseTo(0.55 + 0.35 + 0.13 + 0.95, 1);
  });

  it('een kaart vliegt in een boog: van de tegel naar de hand, hoog erboven langs', () => {
    const w = world();
    const from = { x: 300, y: 300 };
    const to = { x: 600, y: 650 };
    w.flight(from, to, 'grain');
    const q = w.flights[0]!;
    expect(w.flightAt(q, 0)).toEqual(from);
    const end = w.flightAt(q, 1);
    expect(end.x).toBeCloseTo(to.x);
    expect(end.y).toBeCloseTo(to.y);
    // Eerst omhoog, boven de tegel uit, dan omlaag naar de hand.
    const top = Math.min(...Array.from({ length: 21 }, (_, i) => w.flightAt(q, i / 20).y));
    expect(top).toBeLessThan(from.y - 20);
  });

  it('gewonnen: tien pijlen vuurwerk', () => {
    const w = world();
    w.celebrate(at, ['#c0392b', '#ffd23f']);
    expect(w.rockets).toHaveLength(10);
    expect(w.flash).toBeGreaterThan(0);
  });
});

describe('effectenmotor: grenzen', () => {
  it('nooit meer deeltjes dan de grens, hoe druk het ook wordt', () => {
    const w = world();
    let most = 0;
    for (let i = 0; i < 8; i++) {
      w.celebrate(at, ['#fff']);
      w.build('city', at, '#c0392b', { mine: true });
    }
    run(w, 3, () => (most = Math.max(most, w.particles.length)));
    expect(most).toBe(PARTICLE_LIMIT);
  });

  it('op een kleine telefoon minder deeltjes', () => {
    const full = world();
    const light = world();
    light.density = 0.5;
    full.spark(at, 40, ['#fff'], 100);
    light.spark(at, 40, ['#fff'], 100);
    expect(light.particles).toHaveLength(20);
    expect(full.particles).toHaveLength(40);
  });

  it('een hapering (tab even weg) springt niet vooruit', () => {
    const w = world();
    w.step(5);
    expect(w.t).toBeCloseTo(0.05);
  });

  it('tekent alles op het canvas', () => {
    const w = world();
    w.build('city', at, '#c0392b', { mine: true });
    w.flight({ x: 0, y: 0 }, { x: 100, y: 100 }, 'wool');
    run(w, 0.4);
    const { ctx, calls } = recorder();
    w.draw(ctx, 800, 600);
    for (const call of ['clearRect', 'createLinearGradient', 'ellipse', 'fillRect', 'arc', 'fillText', 'strokeText']) {
      expect(calls).toContain(call);
    }
  });
});

/** Een bord met een dorp en een stad aan een tegel die opbrengt. */
function scene() {
  const s = createGame({ playerCount: 4, seed: 'feest' });
  const graph = graphForBoard(s.board);
  const hex = s.board.hexes.findIndex((h, i) => h.number === 8 && h.terrain !== 'desert' && i !== s.robber);
  const [v1, , , v4] = graph.hexes[hex]!.vertices;
  const vertices = [...s.vertices];
  vertices[v1!] = { kind: 'settlement', owner: 0 };
  vertices[v4!] = { kind: 'city', owner: 2 };
  const state: GameState = { ...s, vertices };
  return { state, hex, v1: v1!, v4: v4!, graph };
}

const gains = (rows: Partial<Record<Resource, number>>[]) =>
  rows.map((r) => ({ wood: 0, brick: 0, wool: 0, grain: 0, ore: 0, ...r }));

describe('welk effect bij welke gebeurtenis', () => {
  it('bouwen en wegen', () => {
    const { state, v1 } = scene();
    const events: GameEvent[] = [
      { type: 'settlementPlaced', player: 1, vertex: v1 },
      { type: 'roadPlaced', player: 1, edge: 5 },
      { type: 'cityBuilt', player: 1, vertex: v1 },
      { type: 'diceRolled', player: 1, dice: [3, 4] } as GameEvent,
    ];
    expect(fxCues(events, state)).toEqual([
      { kind: 'build', piece: 'settlement', vertex: v1, player: 1 },
      { kind: 'road', edge: 5, player: 1 },
      { kind: 'build', piece: 'city', vertex: v1, player: 1 },
    ]);
  });

  it('oogst: kaarten per huis aan de tegel (een stad twee), elk naar wie ze kreeg', () => {
    const { state, hex } = scene();
    const resource = (({ forest: 'wood', hills: 'brick', pasture: 'wool', fields: 'grain', mountains: 'ore' }) as Record<string, Resource>)[
      state.board.hexes[hex]!.terrain
    ]!;
    const rows = [{ [resource]: 1 }, {}, { [resource]: 2 }, {}];
    const [cue] = fxCues([{ type: 'resourcesProduced', roll: 8, gains: gains(rows) }], state);
    expect(cue?.kind).toBe('produce');
    if (cue?.kind !== 'produce') return;
    expect(cue.hexes.map((h) => h.hex)).toContain(hex);
    const here = cue.cards.filter((c) => c.hex === hex);
    expect(here.filter((c) => c.player === 0)).toHaveLength(1);
    expect(here.filter((c) => c.player === 2)).toHaveLength(2);
    expect(here.every((c) => c.resource === resource)).toBe(true);
  });

  it('kreeg iemand minder (de bank was op), dan vliegen er ook minder kaarten', () => {
    const { state, hex } = scene();
    const [cue] = fxCues([{ type: 'resourcesProduced', roll: 8, gains: gains([{}, {}, {}, {}]) }], state);
    expect(cue?.kind === 'produce' && cue.cards.filter((c) => c.hex === hex)).toEqual([]);
  });

  it('de rover houdt een tegel stil', () => {
    const { state, hex } = scene();
    const [cue] = fxCues([{ type: 'resourcesProduced', roll: 8, gains: gains([{ wood: 9 }, {}, {}, {}]) }], { ...state, robber: hex });
    expect(cue === undefined || (cue.kind === 'produce' && !cue.hexes.some((h) => h.hex === hex))).toBe(true);
  });

  it('nooit meer dan een handvol vliegende kaarten per worp', () => {
    const s = createGame({ playerCount: 4, seed: 'feest' });
    // Overal een stad: elke tegel met een 6 brengt veel op.
    const vertices = s.vertices.map(() => ({ kind: 'city' as const, owner: 0 }));
    const lots = { wood: 99, brick: 99, wool: 99, grain: 99, ore: 99 };
    const [cue] = fxCues([{ type: 'resourcesProduced', roll: 6, gains: [lots, lots, lots, lots] }], { ...s, vertices });
    expect(cue?.kind === 'produce' && cue.cards.length).toBe(MAX_FLYING_CARDS);
  });

  it('extra punten bij de laatste weg, en gewonnen', () => {
    const { state } = scene();
    const cues = fxCues(
      [
        { type: 'roadPlaced', player: 3, edge: 12 },
        { type: 'longestRoadChanged', player: 3, length: 5 },
        { type: 'largestArmyChanged', player: 1, knights: 3 },
        { type: 'longestRoadChanged', player: null, length: 0 },
        { type: 'gameWon', player: 3, points: 10 },
      ],
      state,
    );
    expect(cues.slice(1)).toEqual([
      { kind: 'points', player: 3, text: '+2 punten', edge: 12 },
      { kind: 'points', player: 1, text: '+2 punten', edge: null },
      { kind: 'won', player: 3 },
    ]);
  });

  it('alleen nieuwe zetten krijgen een effect, geen inhaalslag na het verbinden', () => {
    expect(shouldPlay(10, 11)).toBe(true);
    expect(shouldPlay(10, 13)).toBe(true);
    expect(shouldPlay(0, 1)).toBe(true);
    expect(shouldPlay(10, 10)).toBe(false);
    expect(shouldPlay(10, 4)).toBe(false);
    expect(shouldPlay(0, 9)).toBe(false);
    expect(shouldPlay(10, 60)).toBe(false);
  });
});
