/**
 * Geluiden bij de effecten: een zwoesj voor elke kaart die naar een hand vliegt, grind en een houweel
 * bij een weg in aanleg, een klap en hameren bij een huis, zagen en stenen bij een stad, een klokje bij
 * "+1 punt", fluitende vuurpijlen met een knal. Alles gemaakt met de Web Audio API (geen
 * geluidsbestanden) en precies op het draaiboek van de effecten (`fxTiming.ts`).
 *
 * In twee delen: `sfxPlan` zegt puur wat er wanneer klinkt (te testen zonder geluid), `playSfx` speelt
 * dat af. Wat een ander doet klinkt zachter. Geluid hoort niet bij *verminderde beweging* en klinkt dus
 * ook dan; de knop Geluid zet alles uit.
 */
import type { BoardGraph, PlayerId } from '@catan-online/engine';
import { filmScript, type FilmPlan } from './buildFilm';
import type { FxCue } from './fxCues';
import { buildShots, FX_TIMING as T, pointsShots } from './fxTiming';

export type SfxName =
  | 'whoosh'
  | 'flap'
  | 'thud'
  | 'thudHeavy'
  | 'hammer'
  | 'saw'
  | 'stones'
  | 'chime'
  | 'gravel'
  | 'pick'
  | 'shimmer'
  | 'whistle'
  | 'pop';

/** Eén geluid in het schema: wanneer (s), welk, hoe hard (0–1) en waar (links −1, rechts 1). */
export interface SfxNote {
  at: number;
  sound: SfxName;
  vol: number;
  pan: number;
  /** De zwoesj schuift mee met de kaart: van `pan` naar `panTo`. */
  panTo?: number;
}

/** Hooguit zoveel zwoesjes per worp: daarna wordt het een storm. */
export const MAX_WHOOSHES = 10;

/** Wat een ander doet, klinkt zo veel zachter. */
const OTHERS = 0.55;

/**
 * Het geluidsschema bij een reeks effecten. Met het bord erbij klinkt het van links of rechts, naar
 * waar het op het bord gebeurt; jouw kaarten vliegen naar het midden (je hand onderin).
 */
export function sfxPlan(cues: FxCue[], me: PlayerId | null, graph?: BoardGraph): SfxNote[] {
  const notes: SfxNote[] = [];
  const width = graph ? Math.max(1, ...graph.vertices.map((v) => Math.abs(v.position.x))) : 1;
  const panX = (x: number) => Math.round(Math.max(-1, Math.min(1, (x / width) * 0.7)) * 100) / 100;
  const vertexPan = (v: number) => (graph ? panX(graph.vertices[v]!.position.x) : 0);
  const edgePan = (e: number) => {
    if (!graph) return 0;
    const [a, b] = graph.edges[e]!.vertices.map((v) => graph.vertices[v]!.position.x) as [number, number];
    return panX((a + b) / 2);
  };
  const hexPan = (h: number) => (graph ? panX(graph.hexes[h]!.center.x) : 0);
  const add = (at: number, sound: SfxName, vol: number, pan: number, panTo?: number) =>
    notes.push({ at: Math.round(at * 1000) / 1000, sound, vol: Math.round(vol * 100) / 100, pan, ...(panTo === undefined ? {} : { panTo }) });
  const rockets = (start: number, count: number, gap: number, vol: number, pan: number) => {
    for (let i = 0; i < count; i++) {
      add(start + i * gap, 'whistle', vol, pan);
      add(start + i * gap + T.rocketFlight, 'pop', vol, pan);
    }
  };

  for (const cue of cues) {
    const mine = me !== null && 'player' in cue && cue.player === me;
    const k = mine ? 1 : OTHERS;
    if (cue.kind === 'build') {
      const pan = vertexPan(cue.vertex);
      const city = cue.piece === 'city';
      // Het stuk komt neer: klap. Dan "+1 punt" en de bouwvakkers maken het af (na een bouwfilmpje zijn ze al klaar).
      add(T.impact, city ? 'thudHeavy' : 'thud', k, pan);
      add(T.impact + 0.1, 'chime', 0.8 * k, pan);
      if (cue.filmed) {
        // Alleen nog de klap, het klokje en het vuurwerk.
      } else if (city) {
        add(T.impact + 0.3, 'saw', 0.7 * k, pan);
        add(T.impact + 0.72, 'stones', 0.7 * k, pan);
        [0.9, 1.06, 1.22].forEach((d, i) => add(T.impact + d, 'hammer', (0.75 - i * 0.08) * k, pan));
      } else {
        [0.3, 0.46, 0.62].forEach((d, i) => add(T.impact + d, 'hammer', (0.75 - i * 0.08) * k, pan));
      }
      rockets(T.impact + T.buildShotDelay, buildShots(city, mine), T.buildShotGap, 0.8 * k, pan);
    } else if (cue.kind === 'road') {
      // Grind knerpt onder de schop terwijl de weg zich tekent, dan zet het houweel hem vast.
      const pan = edgePan(cue.edge);
      for (let i = 0; i < T.roadSteps; i++) add(i * T.roadStep, 'gravel', (0.5 + (i % 3) * 0.12) * k, pan);
      add(T.roadBang, 'pick', 0.9 * k, pan);
    } else if (cue.kind === 'produce') {
      cue.hexes.slice(0, 3).forEach((h, i) => add(T.produceDelay + i * 0.06, 'shimmer', 0.7, hexPan(h.hex)));
      cue.cards.slice(0, MAX_WHOOSHES).forEach((c, i) => {
        const start = T.produceDelay + T.cardStart + i * T.cardGap;
        const to = c.player === me ? 0 : hexPan(c.hex) * 0.3;
        const kk = c.player === me ? 1 : 0.7;
        add(start, 'whoosh', (0.9 - Math.min(i, 6) * 0.05) * kk, hexPan(c.hex), to);
        add(start + T.cardFlight, 'flap', 0.8 * kk, to);
      });
    } else if (cue.kind === 'points') {
      const pan = cue.edge === null ? 0 : edgePan(cue.edge);
      add(0, 'chime', k, pan);
      rockets(T.pointsShotDelay, pointsShots(mine), T.pointsShotGap, 0.85 * k, pan);
    } else {
      rockets(0, T.winShots, T.winShotGap, 0.9, 0);
    }
  }
  return notes.sort((a, b) => a.at - b.at);
}

/**
 * Het geluid van een bouwfilmpje: paaltjes, fundering, hameren, zagen en stenen, op het moment dat het in
 * beeld gebeurt. De klap, het klokje en het vuurwerk komen daarna met de gefilmde bouw (`filmed`).
 */
export function filmSfxPlan(plan: FilmPlan, me: PlayerId | null, graph?: BoardGraph): SfxNote[] {
  if (!plan.shot || !plan.zoom) return [];
  const k = me !== null && plan.shot.player === me ? 1 : OTHERS;
  const width = graph ? Math.max(1, ...graph.vertices.map((v) => Math.abs(v.position.x))) : 1;
  const x = graph?.vertices[plan.shot.vertex]?.position.x ?? 0;
  const pan = Math.round(Math.max(-1, Math.min(1, (x / width) * 0.7)) * 100) / 100;
  return filmScript(plan.shot.piece).sounds.map((c) => ({ at: c.at, sound: c.sound, vol: Math.round(c.vol * k * 100) / 100, pan }));
}

/** Een schema later laten beginnen (de effecten na een bouwfilmpje). */
export function delayNotes(notes: SfxNote[], delay: number): SfxNote[] {
  if (delay <= 0) return notes;
  return notes.map((n) => ({ ...n, at: Math.round((n.at + delay) * 1000) / 1000 }));
}

// ---------- Afspelen ----------

/** De bouwstenen die de geluiden nodig hebben (een echte of een nep-AudioContext in de tests). */
export type SfxContext = Pick<
  BaseAudioContext,
  'currentTime' | 'sampleRate' | 'createOscillator' | 'createGain' | 'createBiquadFilter' | 'createBufferSource' | 'createBuffer'
> &
  Partial<Pick<BaseAudioContext, 'createStereoPanner'>>;
type Ctx = SfxContext;

const noiseBuffers = new WeakMap<object, AudioBuffer>();

/** Twee seconden witte ruis, één keer gemaakt per context. */
export function noiseBuffer(ctx: Ctx): AudioBuffer {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

/** Een omhullende: van stil naar `peak` in `attack`, dan uitsterven tot stil in `release`. */
function envelope(g: AudioParam, t: number, peak: number, attack: number, release: number) {
  g.setValueAtTime(0.0001, t);
  g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.exponentialRampToValueAtTime(0.0001, t + attack + release);
}

interface Voice {
  ctx: Ctx;
  out: AudioNode;
  t: number;
  vol: number;
}

/** Ruis door een filter, met een omhullende. */
function noise(
  { ctx, out, t, vol }: Voice,
  o: { type: BiquadFilterType; freq: number; freqTo?: number; q?: number; peak: number; attack: number; release: number },
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = o.type;
  filter.frequency.setValueAtTime(o.freq, t);
  if (o.freqTo) filter.frequency.exponentialRampToValueAtTime(o.freqTo, t + o.attack + o.release);
  filter.Q.value = o.q ?? 1;
  const gain = ctx.createGain();
  envelope(gain.gain, t, o.peak * vol, o.attack, o.release);
  src.connect(filter).connect(gain).connect(out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + o.attack + o.release + 0.05);
}

/** Een toon die van `freq` naar `freqTo` glijdt, met een omhullende. */
function tone(
  { ctx, out, t, vol }: Voice,
  o: { type?: OscillatorType; freq: number; freqTo?: number; peak: number; attack: number; release: number },
) {
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.freqTo) osc.frequency.exponentialRampToValueAtTime(o.freqTo, t + o.attack + o.release);
  const gain = ctx.createGain();
  envelope(gain.gain, t, o.peak * vol, o.attack, o.release);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + o.attack + o.release + 0.05);
}

const jitter = (n: number, spread = 0.08) => n * (1 - spread + Math.random() * spread * 2);

/** Hoe elk geluid gemaakt wordt. */
const RECIPES: Record<SfxName, (v: Voice) => void> = {
  // Lucht die langs een kaart scheert: smalle ruis die snel omhoog en weer omlaag glijdt (elke kaart net anders).
  whoosh: (v) => {
    const { ctx, out, t, vol } = v;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(jitter(520), t);
    filter.frequency.exponentialRampToValueAtTime(jitter(2900, 0.12), t + 0.09);
    filter.frequency.exponentialRampToValueAtTime(jitter(800), t + 0.24);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.5 * vol, t + 0.08);
    gain.gain.linearRampToValueAtTime(0.0001, t + 0.24);
    src.connect(filter).connect(gain).connect(out);
    src.start(t, Math.random() * 1.6);
    src.stop(t + 0.27);
  },
  // Een kaart die in je hand landt: een droog tikje.
  flap: (v) => {
    noise(v, { type: 'highpass', freq: 2400, peak: 0.22, attack: 0.003, release: 0.05 });
    tone(v, { freq: jitter(1500), freqTo: 900, peak: 0.05, attack: 0.002, release: 0.04 });
  },
  // Het huis komt neer: een doffe bons.
  thud: (v) => {
    tone(v, { freq: 150, freqTo: 48, peak: 0.55, attack: 0.005, release: 0.26 });
    noise(v, { type: 'lowpass', freq: 600, freqTo: 150, peak: 0.35, attack: 0.004, release: 0.12 });
  },
  // De stad komt neer: zwaarder, met wat rommel van stenen erachteraan.
  thudHeavy: (v) => {
    tone(v, { freq: 120, freqTo: 36, peak: 0.7, attack: 0.006, release: 0.4 });
    noise(v, { type: 'lowpass', freq: 500, freqTo: 120, peak: 0.45, attack: 0.005, release: 0.22 });
    noise({ ...v, t: v.t + 0.07 }, { type: 'bandpass', freq: 1400, q: 2, peak: 0.12, attack: 0.01, release: 0.16 });
  },
  // Een hamer op hout: een tik, een klop en een spijker die even zingt.
  hammer: (v) => {
    noise(v, { type: 'bandpass', freq: jitter(2600), q: 3, peak: 0.35, attack: 0.002, release: 0.035 });
    tone(v, { type: 'triangle', freq: jitter(820), freqTo: 520, peak: 0.28, attack: 0.002, release: 0.08 });
    tone(v, { freq: 210, freqTo: 110, peak: 0.25, attack: 0.003, release: 0.09 });
    tone({ ...v, t: v.t + 0.004 }, { freq: jitter(3100, 0.04), peak: 0.03, attack: 0.002, release: 0.18 });
  },
  // Twee halen met de zaag: heen en terug.
  saw: (v) => {
    for (let s = 0; s < 2; s++) {
      const t0 = v.t + s * 0.2;
      const src = v.ctx.createBufferSource();
      src.buffer = noiseBuffer(v.ctx);
      const filter = v.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 3;
      filter.frequency.setValueAtTime(s ? 2400 : 1600, t0);
      filter.frequency.linearRampToValueAtTime(s ? 1600 : 2400, t0 + 0.17);
      const gain = v.ctx.createGain();
      // Tandjes: snel aan en uit.
      gain.gain.setValueAtTime(0.0001, t0);
      for (let i = 0; i < 9; i++) {
        const ti = t0 + i * 0.019;
        gain.gain.linearRampToValueAtTime(0.22 * v.vol, ti + 0.006);
        gain.gain.linearRampToValueAtTime(0.03 * v.vol, ti + 0.017);
      }
      gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.19);
      src.connect(filter).connect(gain).connect(v.out);
      src.start(t0, Math.random() * 1.5);
      src.stop(t0 + 0.22);
    }
  },
  // Stenen die op elkaar worden gelegd: drie heldere tikken.
  stones: (v) => {
    [0, 0.07, 0.15].forEach((d) => {
      const w = { ...v, t: v.t + d };
      tone(w, { type: 'triangle', freq: jitter(2300, 0.15), freqTo: 1900, peak: 0.12, attack: 0.002, release: 0.07 });
      noise(w, { type: 'bandpass', freq: 3200, q: 4, peak: 0.12, attack: 0.002, release: 0.03 });
    });
  },
  // "+1 punt": een klokje.
  chime: (v) => {
    tone(v, { freq: 1318.5, peak: 0.09, attack: 0.005, release: 0.7 });
    tone(v, { freq: 1975.5, peak: 0.05, attack: 0.005, release: 0.5 });
    tone({ ...v, t: v.t + 0.08 }, { freq: 2637, peak: 0.04, attack: 0.005, release: 0.45 });
  },
  // Grind onder de schop: een kort knerpje, elke keer net anders.
  gravel: (v) => {
    noise(v, { type: 'bandpass', freq: 900 + Math.random() * 1800, q: 3.5, peak: 0.3, attack: 0.003, release: 0.045 });
    noise({ ...v, t: v.t + 0.02 }, { type: 'bandpass', freq: 600 + Math.random() * 900, q: 2, peak: 0.16, attack: 0.003, release: 0.05 });
  },
  // Het houweel zet de weg vast: een klink op steen en een bons.
  pick: (v) => {
    tone(v, { type: 'triangle', freq: 2100, freqTo: 1750, peak: 0.13, attack: 0.002, release: 0.16 });
    noise(v, { type: 'bandpass', freq: 3000, q: 2, peak: 0.25, attack: 0.002, release: 0.04 });
    tone(v, { freq: 170, freqTo: 60, peak: 0.4, attack: 0.004, release: 0.16 });
    noise(v, { type: 'lowpass', freq: 700, peak: 0.25, attack: 0.003, release: 0.1 });
  },
  // Een tegel brengt op: een glinstering omhoog.
  shimmer: (v) => {
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone({ ...v, t: v.t + i * 0.045 }, { freq: f, peak: 0.05, attack: 0.006, release: 0.35 }));
  },
  // Een vuurpijl stijgt op: een fluitje dat hoger wordt.
  whistle: (v) => {
    tone(v, { freq: jitter(650), freqTo: jitter(1900), peak: 0.035, attack: 0.05, release: T.rocketFlight - 0.05 });
    noise(v, { type: 'highpass', freq: 4000, peak: 0.04, attack: 0.05, release: T.rocketFlight - 0.08 });
  },
  // De knal, met wat geknetter.
  pop: (v) => {
    noise(v, { type: 'lowpass', freq: 1600, freqTo: 200, peak: 0.55, attack: 0.003, release: 0.3 });
    tone(v, { freq: 90, freqTo: 40, peak: 0.3, attack: 0.003, release: 0.2 });
    for (let i = 0; i < 6; i++) {
      noise({ ...v, t: v.t + 0.08 + Math.random() * 0.45 }, { type: 'highpass', freq: 3500, peak: 0.09, attack: 0.001, release: 0.02 });
    }
  },
};

/** Speel één geluid op tijd `t` (in de tijd van de context) via `out`. */
export function renderSfx(ctx: Ctx, out: AudioNode, note: SfxNote, t: number) {
  let target = out;
  if (ctx.createStereoPanner && (note.pan !== 0 || (note.panTo ?? 0) !== 0)) {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(note.pan, t);
    if (note.panTo !== undefined) panner.pan.linearRampToValueAtTime(note.panTo, t + T.cardFlight);
    panner.connect(out);
    target = panner;
  }
  RECIPES[note.sound]({ ctx, out: target, t, vol: note.vol });
}

/** Speel een heel schema af, vanaf nu. */
export function playSfx(ctx: Ctx, out: AudioNode, notes: SfxNote[]) {
  const start = ctx.currentTime + 0.03;
  for (const n of notes) renderSfx(ctx, out, n, start + n.at);
}
