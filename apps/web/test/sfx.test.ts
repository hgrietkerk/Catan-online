import { createGame, graphForBoard } from '@catan-online/engine';
import { describe, expect, it } from 'vitest';
import { filmTimes, settlementScript } from '../src/game/buildFilm';
import type { FxCue } from '../src/game/fxCues';
import { buildShots, FX_TIMING as T, pointsShots } from '../src/game/fxTiming';
import { delayNotes, filmSfxPlan, MAX_WHOOSHES, playSfx, renderSfx, sfxPlan, type SfxName, type SfxNote } from '../src/game/sfx';

const state = createGame({ playerCount: 4, seed: 'geluid' });
const graph = graphForBoard(state.board);
const of = (notes: SfxNote[], sound: SfxName) => notes.filter((n) => n.sound === sound);
const close = (a: number, b: number) => Math.abs(a - b) < 0.002;

describe('geluid bij een dorp of stad', () => {
  const settlement: FxCue = { kind: 'build', piece: 'settlement', vertex: 0, player: 0 };
  const city: FxCue = { kind: 'build', piece: 'city', vertex: 0, player: 0 };

  it('dorp: een bons op het moment dat het neerkomt, een klokje bij "+1 punt", dan drie hamerslagen', () => {
    const notes = sfxPlan([settlement], 0, graph);
    expect(of(notes, 'thud').map((n) => n.at)).toEqual([T.impact]);
    expect(of(notes, 'chime')[0]!.at).toBeGreaterThan(T.impact);
    const hammers = of(notes, 'hammer');
    expect(hammers).toHaveLength(3);
    for (const h of hammers) expect(h.at).toBeGreaterThan(T.impact);
    expect(of(notes, 'saw')).toHaveLength(0);
  });

  it('stad: een zwaardere bons, zagen, stenen en hameren', () => {
    const notes = sfxPlan([city], 0, graph);
    expect(of(notes, 'thudHeavy').map((n) => n.at)).toEqual([T.impact]);
    expect(of(notes, 'thud')).toHaveLength(0);
    expect(of(notes, 'saw')).toHaveLength(1);
    expect(of(notes, 'stones')).toHaveLength(1);
    expect(of(notes, 'hammer')).toHaveLength(3);
  });

  it('elke vuurpijl fluit bij vertrek en knalt bij aankomst, net als op het scherm', () => {
    for (const [cue, isCity] of [
      [settlement, false],
      [city, true],
    ] as const) {
      const notes = sfxPlan([cue], 0, graph);
      const whistles = of(notes, 'whistle');
      const pops = of(notes, 'pop');
      expect(whistles).toHaveLength(buildShots(isCity, true));
      expect(pops).toHaveLength(buildShots(isCity, true));
      whistles.forEach((w, i) => {
        expect(close(w.at, T.impact + T.buildShotDelay + i * T.buildShotGap)).toBe(true);
        expect(close(pops[i]!.at, w.at + T.rocketFlight)).toBe(true);
      });
    }
  });

  it('wat een ander bouwt klinkt zachter (en een dorp van een ander zonder vuurwerk)', () => {
    const mine = sfxPlan([settlement], 0, graph);
    const theirs = sfxPlan([settlement], 1, graph);
    expect(of(theirs, 'thud')[0]!.vol).toBeLessThan(of(mine, 'thud')[0]!.vol);
    expect(of(theirs, 'whistle')).toHaveLength(0);
  });

  it('klinkt van links of rechts, naar waar het op het bord staat', () => {
    const xs = graph.vertices.map((v) => v.position.x);
    const left = xs.indexOf(Math.min(...xs));
    const right = xs.indexOf(Math.max(...xs));
    const pan = (v: number) => sfxPlan([{ kind: 'build', piece: 'settlement', vertex: v, player: 0 }], 0, graph)[0]!.pan;
    expect(pan(left)).toBeLessThan(-0.5);
    expect(pan(right)).toBeGreaterThan(0.5);
    // Zonder bord: gewoon in het midden.
    expect(sfxPlan([settlement], 0).every((n) => n.pan === 0)).toBe(true);
  });
});

describe('geluid bij een weg in aanleg', () => {
  it('grind knerpt bij elke stap van de weg, dan zet het houweel hem vast', () => {
    const notes = sfxPlan([{ kind: 'road', edge: 5, player: 0 }], 0, graph);
    const gravel = of(notes, 'gravel');
    expect(gravel).toHaveLength(T.roadSteps);
    gravel.forEach((g, i) => expect(close(g.at, i * T.roadStep)).toBe(true));
    expect(of(notes, 'pick').map((n) => n.at)).toEqual([T.roadBang]);
  });
});

describe('geluid bij de oogst', () => {
  const cards = Array.from({ length: 14 }, (_, i) => ({ hex: i % 3, resource: 'wood' as const, player: i % 2 }));
  const cue: FxCue = {
    kind: 'produce',
    hexes: [
      { hex: 0, resource: 'wood' },
      { hex: 1, resource: 'wood' },
    ],
    cards,
  };

  it('elke tegel die opbrengt glinstert als de dobbelstenen uitgerold zijn', () => {
    const shimmer = of(sfxPlan([cue], 0, graph), 'shimmer');
    expect(shimmer).toHaveLength(2);
    expect(shimmer[0]!.at).toBe(T.produceDelay);
  });

  it('elke kaart: een zwoesj als hij opstijgt en een tikje als hij landt (hooguit tien)', () => {
    const notes = sfxPlan([cue], 0, graph);
    const whooshes = of(notes, 'whoosh');
    const flaps = of(notes, 'flap');
    expect(whooshes).toHaveLength(MAX_WHOOSHES);
    expect(flaps).toHaveLength(MAX_WHOOSHES);
    whooshes.forEach((w, i) => {
      expect(close(w.at, T.produceDelay + T.cardStart + i * T.cardGap)).toBe(true);
    });
    flaps.forEach((f, i) => expect(close(f.at, whooshes[i]!.at + T.cardFlight)).toBe(true));
  });

  it('jouw kaarten vliegen naar je hand: de zwoesj schuift naar het midden', () => {
    const notes = sfxPlan([cue], 0, graph);
    const toMe = of(notes, 'whoosh').filter((_, i) => cards[i]!.player === 0);
    for (const w of toMe) expect(w.panTo).toBe(0);
    const toOther = of(notes, 'whoosh').filter((_, i) => cards[i]!.player !== 0);
    expect(toOther[0]!.vol).toBeLessThan(toMe[0]!.vol);
  });
});

describe('geluid bij punten en winst', () => {
  it('extra punten: een klokje en vuurpijlen', () => {
    const notes = sfxPlan([{ kind: 'points', player: 0, text: '+2 punten', edge: null }], 0, graph);
    expect(of(notes, 'chime')).toHaveLength(1);
    expect(of(notes, 'whistle')).toHaveLength(pointsShots(true));
    expect(of(notes, 'pop')).toHaveLength(pointsShots(true));
  });

  it('winst: de hele vuurwerkshow', () => {
    const notes = sfxPlan([{ kind: 'won', player: 2 }], 0, graph);
    expect(of(notes, 'pop')).toHaveLength(T.winShots);
  });

  it('het schema staat op volgorde van tijd', () => {
    const notes = sfxPlan(
      [
        { kind: 'road', edge: 5, player: 0 },
        { kind: 'build', piece: 'city', vertex: 3, player: 0 },
      ],
      0,
      graph,
    );
    expect(notes.map((n) => n.at)).toEqual([...notes.map((n) => n.at)].sort((a, b) => a - b));
  });
});

/** Een nep-geluidskaart: telt wat er gemaakt wordt en controleert dat het klopt. */
function fakeAudio() {
  const made: Record<string, number> = {};
  const starts: number[] = [];
  const param = () => {
    const values: number[] = [];
    const set = (v: number) => {
      if (!Number.isFinite(v)) throw new Error(`geen getal: ${v}`);
      values.push(v);
    };
    return {
      value: 0,
      values,
      setValueAtTime: set,
      linearRampToValueAtTime: set,
      exponentialRampToValueAtTime: (v: number) => {
        if (v <= 0) throw new Error('exponentieel naar 0 of lager kan niet');
        set(v);
      },
    };
  };
  const node = (kind: string, extra: object = {}) => {
    made[kind] = (made[kind] ?? 0) + 1;
    const n = {
      ...extra,
      connect: (next: unknown) => next,
      start: (t: number) => starts.push(t),
      stop: () => undefined,
    };
    return n;
  };
  const ctx = {
    currentTime: 10,
    sampleRate: 8000,
    createOscillator: () => node('oscillator', { type: 'sine', frequency: param() }),
    createGain: () => node('gain', { gain: param() }),
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: param(), Q: param() }),
    createBufferSource: () => node('noise', { buffer: null }),
    createStereoPanner: () => node('panner', { pan: param() }),
    createBuffer: (_channels: number, length: number) => {
      made.buffer = (made.buffer ?? 0) + 1;
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    },
  };
  return { ctx: ctx as unknown as Parameters<typeof renderSfx>[0], made, starts, out: node('out') as unknown as AudioNode };
}

describe('de geluiden zelf', () => {
  const ALL: SfxName[] = ['whoosh', 'flap', 'thud', 'thudHeavy', 'hammer', 'saw', 'stones', 'chime', 'gravel', 'pick', 'shimmer', 'whistle', 'pop'];

  it('elk geluid laat zich opbouwen, zonder onmogelijke waarden', () => {
    for (const sound of ALL) {
      const { ctx, out, made, starts } = fakeAudio();
      renderSfx(ctx, out, { at: 0, sound, vol: 1, pan: 0.4, panTo: 0 }, 11);
      expect(starts.length, sound).toBeGreaterThan(0);
      expect(Math.min(...starts), sound).toBeGreaterThanOrEqual(11);
      expect(made.panner, sound).toBe(1);
    }
  });

  it('de ruis wordt één keer gemaakt en daarna hergebruikt', () => {
    const { ctx, out, made } = fakeAudio();
    renderSfx(ctx, out, { at: 0, sound: 'whoosh', vol: 1, pan: 0 }, 11);
    renderSfx(ctx, out, { at: 0, sound: 'gravel', vol: 1, pan: 0 }, 11);
    expect(made.buffer).toBe(1);
    // In het midden is geen panner nodig.
    expect(made.panner).toBeUndefined();
  });

  it('een schema speelt vanaf nu, op de tijden uit het schema', () => {
    const { ctx, out, starts } = fakeAudio();
    playSfx(ctx, out, sfxPlan([{ kind: 'road', edge: 5, player: 0 }], 0));
    expect(Math.min(...starts)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...starts)).toBeGreaterThanOrEqual(10 + T.roadBang);
  });
});

describe('geluid bij een bouwfilmpje', () => {
  const shot = (player: number, piece: 'settlement' | 'city' = 'settlement') => ({
    shot: { id: 1, piece, vertex: 0, player },
    zoom: true,
    delay: filmTimes(piece).end,
  });

  it('de bouwvakkers klinken tijdens het filmpje, op het moment dat het in beeld gebeurt', () => {
    const notes = filmSfxPlan(shot(0), 0, graph);
    expect(notes.map((n) => ({ at: n.at, sound: n.sound, vol: n.vol }))).toEqual(settlementScript().sounds);
    const city = filmSfxPlan(shot(0, 'city'), 0, graph).map((n) => n.sound);
    expect(city).toContain('saw');
    expect(city).toContain('stones');
  });

  it('wat een ander bouwt klinkt zachter; zonder zoom (of zonder filmpje) geen bouwgeluid', () => {
    const mine = filmSfxPlan(shot(0), 0, graph);
    const theirs = filmSfxPlan(shot(1), 0, graph);
    theirs.forEach((n, i) => expect(n.vol).toBeLessThan(mine[i]!.vol));
    expect(filmSfxPlan({ ...shot(0), zoom: false }, 0, graph)).toEqual([]);
    expect(filmSfxPlan({ shot: null, zoom: false, delay: 0 }, 0, graph)).toEqual([]);
  });

  it('na het filmpje alleen nog de klap, het klokje en het vuurwerk', () => {
    for (const piece of ['settlement', 'city'] as const) {
      const notes = sfxPlan([{ kind: 'build', piece, vertex: 0, player: 0, filmed: true }], 0, graph);
      for (const sound of ['hammer', 'saw', 'stones'] as const) expect(of(notes, sound)).toHaveLength(0);
      expect(of(notes, piece === 'city' ? 'thudHeavy' : 'thud')).toHaveLength(1);
      expect(of(notes, 'chime')).toHaveLength(1);
      expect(of(notes, 'whistle').length).toBeGreaterThan(0);
    }
  });

  it('de andere geluiden schuiven op tot het bord is uitgezoomd', () => {
    const notes = sfxPlan([{ kind: 'road', edge: 5, player: 0 }], 0, graph);
    const later = delayNotes(notes, 3.15);
    later.forEach((n, i) => expect(close(n.at, notes[i]!.at + 3.15)).toBe(true));
    expect(delayNotes(notes, 0)).toBe(notes);
  });
});
