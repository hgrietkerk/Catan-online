import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLANE_PEAK, planeSoundPlan, renderPlane } from '../src/game/planeSound';
import { flightPath, type Flight } from '../src/game/seaLife';

const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length]!;
};

const VIEW = { w: 1000, h: 700 };
const rightward = flightPath(VIEW, 300, 120, seq(0.1, 0.3, 0.5));
const leftward = flightPath(VIEW, 300, 120, seq(0.9, 0.3, 0.5));

/** Waar het vliegtuigje (de neus) op het scherm is op een punt uit het schema. */
const noseAt = (f: Flight, at: number) => f.from.x + ((f.to.x - f.from.x) * at) / (f.ms / 1000) + (f.dir === 1 ? f.length - 30 : 30);

describe('het vliegtuigje komt over', () => {
  it('de vlucht weet hoe lang het geheel is (voor waar het vliegtuigje zelf zit)', () => {
    expect(rightward.length).toBe(300);
    expect(rightward.dir).toBe(1);
    expect(leftward.dir).toBe(-1);
  });

  it('begint en eindigt stil, het hardst als hij boven het midden is', () => {
    const plan = planeSoundPlan(rightward, VIEW.w);
    const { points } = plan;
    expect(plan.duration).toBeCloseTo(rightward.ms / 1000, 2);
    expect(points[0]).toMatchObject({ at: 0, vol: 0 });
    expect(points.at(-1)!.at).toBeCloseTo(plan.duration, 2);
    expect(points.at(-1)!.vol).toBe(0);
    // Om de kwart seconde een punt.
    expect(points[1]!.at).toBe(0.25);
    const loudest = points.reduce((a, b) => (b.vol > a.vol ? b : a));
    expect(loudest.vol).toBeGreaterThan(0.9);
    expect(Math.abs(noseAt(rightward, loudest.at) - VIEW.w / 2)).toBeLessThan(40);
    // Aan de rand van het scherm een stuk zachter dan in het midden, maar al te horen.
    const atEdge = points.find((p) => noseAt(rightward, p.at) >= 0)!;
    expect(atEdge.vol).toBeGreaterThan(0.1);
    expect(atEdge.vol).toBeLessThan(0.4);
    for (const p of points) {
      expect(p.vol).toBeGreaterThanOrEqual(0);
      expect(p.vol).toBeLessThanOrEqual(1);
    }
  });

  it('schuift mee: van links naar rechts (of andersom), nooit helemaal in één oor', () => {
    const right = planeSoundPlan(rightward, VIEW.w).points.map((p) => p.pan);
    expect(right[0]).toBeLessThan(-0.5);
    expect(right.at(-1)).toBeGreaterThan(0.5);
    right.slice(1).forEach((pan, i) => expect(pan).toBeGreaterThanOrEqual(right[i]!));
    const left = planeSoundPlan(leftward, VIEW.w).points.map((p) => p.pan);
    expect(left[0]).toBeGreaterThan(0.5);
    expect(left.at(-1)).toBeLessThan(-0.5);
    for (const pan of [...right, ...left]) expect(Math.abs(pan)).toBeLessThanOrEqual(0.8);
  });

  it('dopplereffect: iets hoger als hij nadert, iets lager als hij weggaat (beide kanten op)', () => {
    for (const f of [rightward, leftward]) {
      const { points } = planeSoundPlan(f, VIEW.w);
      expect(points[0]!.pitch).toBeGreaterThan(1.02);
      expect(points.at(-1)!.pitch).toBeLessThan(0.98);
      points.slice(1).forEach((p, i) => expect(p.pitch).toBeLessThanOrEqual(points[i]!.pitch));
      const loudest = points.reduce((a, b) => (b.vol > a.vol ? b : a));
      expect(Math.abs(loudest.pitch - 1)).toBeLessThan(0.01);
      for (const p of points) expect(Math.abs(p.pitch - 1)).toBeLessThanOrEqual(0.04);
    }
  });

  it('op een telefoon: een korte vlucht, ook stil aan begin en eind', () => {
    const phone = flightPath({ w: 390, h: 844 }, 260, 120, seq(0.2, 0.4, 0.5));
    const { points, duration } = planeSoundPlan(phone, 390);
    expect(duration).toBeLessThan(7);
    expect(points[0]!.vol).toBe(0);
    expect(points.at(-1)!.vol).toBe(0);
    expect(Math.max(...points.map((p) => p.vol))).toBeGreaterThan(0.9);
  });
});

function fakeAudio() {
  const made: Record<string, number> = {};
  const starts: number[] = [];
  const stops: number[] = [];
  const params: { values: number[] }[] = [];
  const param = () => {
    const values: number[] = [];
    const set = (v: number) => {
      if (!Number.isFinite(v)) throw new Error(`geen getal: ${v}`);
      values.push(v);
    };
    const p = { value: 0, values, setValueAtTime: set, linearRampToValueAtTime: set };
    params.push(p);
    return p;
  };
  const node = (kind: string, extra: object = {}) => {
    made[kind] = (made[kind] ?? 0) + 1;
    return { ...extra, connect: (next: unknown) => next, start: (t: number) => starts.push(t), stop: (t: number) => stops.push(t) };
  };
  const ctx = {
    currentTime: 10,
    sampleRate: 8000,
    createOscillator: () => node('oscillator', { type: 'sine', frequency: param() }),
    createGain: () => node('gain', { gain: param() }),
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: param(), Q: param() }),
    createBufferSource: () => node('noise', { buffer: null, loop: false }),
    createStereoPanner: () => node('panner', { pan: param() }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    },
  };
  return {
    ctx: ctx as unknown as Parameters<typeof renderPlane>[0],
    made,
    starts,
    stops,
    params,
    out: node('out') as unknown as AudioNode,
  };
}

describe('het geluid van de motor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('motor, propeller en wind starten op tijd en stoppen na de vlucht; nooit harder dan de top', () => {
    const { ctx, out, made, starts, stops, params } = fakeAudio();
    const plan = planeSoundPlan(rightward, VIEW.w);
    renderPlane(ctx, out, plan, 12);
    expect(made.oscillator).toBe(3);
    expect(made.noise).toBe(1);
    expect(made.panner).toBe(1);
    expect(starts).toEqual([12, 12, 12, 12]);
    for (const t of stops) expect(t).toBeCloseTo(12 + plan.duration + 0.1, 3);
    // Het hardst-zachtschema van de motor: het enige dat bij elk punt een waarde krijgt en tot de top gaat.
    const level = params.find(
      (p) => p.values.length === plan.points.length && Math.max(...p.values) <= PLANE_PEAK && Math.max(...p.values) > 0,
    )!;
    expect(level).toBeDefined();
    expect(level.values[0]).toBe(0);
    expect(Math.max(...level.values)).toBeGreaterThan(PLANE_PEAK * 0.9);
  });

  it('stoppen dooft snel uit, mag vaker, en doet niets meer als de vlucht al voorbij is', () => {
    const { ctx, out, stops } = fakeAudio();
    const stop = renderPlane(ctx, out, planeSoundPlan(rightward, VIEW.w), 10);
    stop();
    expect(stops.filter((t) => t === 10.4)).toHaveLength(4);
    stop();
    expect(stops).toHaveLength(8);
    const late = fakeAudio();
    const stopLate = renderPlane(late.ctx, late.out, planeSoundPlan(rightward, VIEW.w), -100);
    stopLate();
    expect(late.stops).toHaveLength(4);
  });

  it('zonder geluid, of voordat de browser geluid toestaat: niets', async () => {
    const { playPlane } = await import('../src/game/sound');
    let made = 0;
    class Suspended {
      state = 'suspended';
      currentTime = 0;
      resume = async () => undefined;
      createOscillator() {
        made++;
        throw new Error('niet verwacht');
      }
    }
    vi.stubGlobal('AudioContext', Suspended);
    const store = new Map<string, string>([['eiland.sound', 'off']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(() => playPlane(rightward, VIEW.w)()).not.toThrow();
    store.set('eiland.sound', 'on');
    expect(() => playPlane(rightward, VIEW.w)()).not.toThrow();
    expect(made).toBe(0);
  });
});
