/**
 * Het vliegtuigje dat overkomt (leven op zee): een kleine propellermotor die aanzwelt terwijl hij nadert,
 * van de ene kant naar de andere meeschuift en weer wegsterft, met een licht dopplereffect (iets hoger als hij
 * nadert, iets lager als hij weggaat) en wat wind. Gemaakt met de Web Audio API, geen geluidsbestanden.
 *
 * In twee delen, net als `sfx.ts`: `planeSoundPlan` zegt puur hoe het klinkt over de hele vlucht (te testen
 * zonder geluid), `renderPlane` speelt dat af en geeft een functie terug die het zacht laat stoppen.
 */
import type { Flight } from './seaLife';
import { noiseBuffer, type SfxContext } from './sfx';

/** Eén moment in de vlucht: hoe hard (0–1), waar (links −1, rechts 1), toonhoogte (1 = gewoon) en hoe helder (0–1). */
export interface PlanePoint {
  at: number;
  vol: number;
  pan: number;
  pitch: number;
  bright: number;
}

export interface PlaneSound {
  /** Hoe lang de vlucht duurt (s). */
  duration: number;
  points: PlanePoint[];
}

/** Om de zoveel seconden een punt; daartussen glijdt het geluid. */
const STEP = 0.25;
/** Hoe hoog het vliegtuigje vliegt, gemeten in een half scherm: hoe hoger, hoe minder verschil tussen rand en midden. */
const HEIGHT = 0.6;
/** Hoeveel hoger (en lager) de motor klinkt door het dopplereffect. */
const DOPPLER = 0.04;
/** Aan het begin en eind zacht aan en uit (s), ook als hij dan nog buiten beeld is. */
const FADE = 0.8;
/** Hoe ver het geluid naar links of rechts gaat (de rest komt uit het midden). */
const WIDTH = 0.8;
/** Het vliegtuigje zelf zit vooraan het spandoek: zo ver van de voorkant (px). */
const NOSE = 30;

const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * Het geluid over de hele vlucht, voor een scherm van `viewWidth` pixels breed. Je hoort hem al iets voordat
 * hij in beeld komt, het hardst als hij boven het midden is, en nog even nadat hij uit beeld is.
 */
export function planeSoundPlan(flight: Flight, viewWidth: number): PlaneSound {
  const duration = Math.max(0.5, flight.ms / 1000);
  const half = Math.max(1, viewWidth / 2);
  const points: PlanePoint[] = [];
  const steps = Math.max(2, Math.ceil(duration / STEP));
  for (let i = 0; i <= steps; i++) {
    const at = Math.min(duration, i * STEP);
    const left = flight.from.x + ((flight.to.x - flight.from.x) * at) / duration;
    const x = left + (flight.dir === 1 ? flight.length - NOSE : NOSE);
    const u = (x - half) / half;
    const distance = Math.hypot(u, HEIGHT);
    const near = HEIGHT / distance;
    const fade = smooth(Math.max(0, Math.min(1, at / FADE, (duration - at) / FADE)));
    points.push({
      at: round(at),
      vol: round(near * near * fade),
      pan: round(Math.max(-WIDTH, Math.min(WIDTH, u * WIDTH))),
      // Nadert hij (op weg naar het midden), dan iets hoger; gaat hij weg, iets lager.
      pitch: round(1 - (DOPPLER * u * flight.dir) / distance, 4),
      bright: round(near),
    });
  }
  return { duration: round(duration), points };
}

/** Zo hard is de motor op zijn hardst: zachter dan de spelgeluiden, het is versiering. */
export const PLANE_PEAK = 0.06;

/**
 * Speel de vlucht af vanaf tijd `t0` (in de tijd van de context) via `out`. Geeft `stop`: het geluid dooft dan
 * snel uit (bij weggaan, het geluid uitzetten of een verborgen tab).
 */
export function renderPlane(ctx: SfxContext, out: AudioNode, plan: PlaneSound, t0: number): () => void {
  // Elk vliegtuigje klinkt net iets anders.
  const base = 86 * (0.92 + Math.random() * 0.16);
  const end = t0 + plan.duration + 0.1;

  // De motor: een zaagtand met een octaaf erboven, door een filter dat opengaat als hij dichtbij is.
  const engine = ctx.createOscillator();
  engine.type = 'sawtooth';
  const octave = ctx.createOscillator();
  octave.type = 'triangle';
  const octaveLevel = ctx.createGain();
  octaveLevel.gain.value = 0.45;
  // De propeller: het geluid gaat snel op en neer ("brrr").
  const chop = ctx.createGain();
  chop.gain.value = 0.65;
  const prop = ctx.createOscillator();
  prop.type = 'sine';
  const propDepth = ctx.createGain();
  propDepth.gain.value = 0.35;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.8;
  // Wind langs de vleugels.
  const wind = ctx.createBufferSource();
  wind.buffer = noiseBuffer(ctx);
  wind.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 700;
  windFilter.Q.value = 0.6;
  const windLevel = ctx.createGain();
  windLevel.gain.value = 0.5;
  // Hard en zacht over de vlucht, links en rechts, en los daarvan de knop om te stoppen.
  const level = ctx.createGain();
  const panner = ctx.createStereoPanner?.() ?? null;
  const fade = ctx.createGain();
  fade.gain.value = 1;

  prop.connect(propDepth).connect(chop.gain);
  engine.connect(chop);
  octave.connect(octaveLevel).connect(chop);
  chop.connect(filter).connect(level);
  wind.connect(windFilter).connect(windLevel).connect(level);
  (panner ? level.connect(panner) : level).connect(fade).connect(out);

  plan.points.forEach((p, i) => {
    const t = t0 + p.at;
    const set = (param: AudioParam, value: number) => (i === 0 ? param.setValueAtTime(value, t) : param.linearRampToValueAtTime(value, t));
    set(level.gain, PLANE_PEAK * p.vol);
    set(engine.frequency, base * p.pitch);
    set(octave.frequency, base * 2.01 * p.pitch);
    set(prop.frequency, (base / 4) * p.pitch);
    set(filter.frequency, 350 + 1100 * p.bright);
    if (panner) set(panner.pan, p.pan);
  });

  const sources = [engine, octave, prop, wind];
  for (const s of sources) {
    s.start(t0);
    s.stop(end);
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    const now = ctx.currentTime;
    if (now >= end) return;
    fade.gain.setValueAtTime(1, now);
    fade.gain.linearRampToValueAtTime(0.0001, now + 0.35);
    for (const s of sources) {
      try {
        s.stop(now + 0.4);
      } catch {
        // al gestopt
      }
    }
  };
}
