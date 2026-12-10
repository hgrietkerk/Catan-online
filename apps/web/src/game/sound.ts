/**
 * Geluidjes, gemaakt met de Web Audio API (geen geluidsbestanden nodig).
 * Browsers staan geluid pas toe na een klik of toets; daarom wordt de
 * AudioContext pas bij het eerste geluid aangemaakt. Alles gaat via één
 * uitgang met een begrenzer, zodat veel geluid tegelijk niet gaat kraken.
 * De geluiden bij de effecten (bouwen, wegen, oogst, vuurwerk) staan in `sfx.ts`.
 */
import type { GameEvent, PlayerId } from '@catan-online/engine';
import { planeSoundPlan, renderPlane } from './planeSound';
import type { Flight } from './seaLife';
import { playSfx, type SfxNote } from './sfx';

const KEY = 'eiland.sound';
let ctx: AudioContext | null = null;
let master: AudioNode | null = null;

export function soundEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // alleen een gemak
  }
}

function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** De uitgang: iets zachter en een begrenzer ervoor. */
function output(a: AudioContext): AudioNode {
  if (!master) {
    const limiter = a.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 8;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    const gain = a.createGain();
    gain.gain.value = 0.9;
    gain.connect(limiter).connect(a.destination);
    master = gain;
  }
  return master;
}

function tone(freq: number, at: number, duration: number, type: OscillatorType = 'sine', volume = 0.12) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(output(a));
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

function clicks(count: number, spacing: number, volume = 0.18) {
  const a = audio();
  if (!a) return;
  for (let i = 0; i < count; i++) {
    const t = a.currentTime + i * spacing * (0.8 + Math.random() * 0.4);
    const buffer = a.createBuffer(1, Math.floor(a.sampleRate * 0.03), a.sampleRate);
    const data = buffer.getChannelData(0);
    for (let j = 0; j < data.length; j++) data[j] = (Math.random() * 2 - 1) * (1 - j / data.length) ** 3;
    const src = a.createBufferSource();
    const gain = a.createGain();
    gain.gain.value = volume * (1 - i / (count + 2));
    src.buffer = buffer;
    src.connect(gain).connect(output(a));
    src.start(t);
  }
}

export const sounds = {
  dice: () => clicks(7, 0.07),
  card: () => tone(880, 0, 0.08, 'square', 0.05),
  trade: () => {
    tone(660, 0, 0.08);
    tone(880, 0.09, 0.1);
  },
  steal: () => {
    tone(220, 0, 0.18, 'sawtooth', 0.05);
    tone(165, 0.1, 0.22, 'sawtooth', 0.05);
  },
  turn: () => {
    tone(587, 0, 0.18);
    tone(784, 0.15, 0.3);
  },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.35, 'triangle', 0.14)),
  /** Emoji-reactie van een ander. */
  pop: () => tone(1180, 0, 0.07, 'sine', 0.08),
  /** Chatbericht van een ander. */
  message: () => {
    tone(740, 0, 0.06, 'sine', 0.06);
    tone(990, 0.05, 0.08, 'sine', 0.06);
  },
  /** Iemand port jou. */
  poke: () => {
    tone(880, 0, 0.09, 'square', 0.06);
    tone(880, 0.16, 0.09, 'square', 0.06);
    tone(1175, 0.32, 0.16, 'square', 0.06);
  },
  /** Groot moment (langste route, riddermacht, ...). */
  fanfare: () => [392, 523, 659].forEach((f, i) => tone(f, i * 0.09, 0.22, 'triangle', 0.1)),
};

/** Speel een geluid als het geluid aan staat. */
export function play(name: keyof typeof sounds) {
  if (soundEnabled()) sounds[name]();
}

/** Speel het geluidsschema bij de effecten af (zie `sfx.ts`). */
export function playEffects(notes: SfxNote[]) {
  if (notes.length === 0) return;
  const a = audio();
  if (a) playSfx(a, output(a), notes);
}

/**
 * Het vliegtuigje komt over (leven op zee): zijn motor, van de ene kant van het scherm naar de andere (zie
 * `planeSound.ts`). Geeft een functie om het geluid te stoppen. Alleen als het geluid aan staat en de browser
 * al geluid toestaat (na een klik); anders zou de motor later klinken, als het vliegtuigje al weg is.
 */
export function playPlane(flight: Flight, viewWidth: number): () => void {
  if (!soundEnabled()) return () => {};
  const a = audio();
  if (!a || a.state !== 'running') return () => {};
  return renderPlane(a, output(a), planeSoundPlan(flight, viewWidth), a.currentTime + 0.05);
}

/**
 * Welk los geluid hoort bij een reeks nieuwe events? Hooguit één per categorie. Bouwen, wegen, oogst en
 * vuurwerk klinken via de effecten (`sfx.ts`).
 */
export function soundsFor(events: GameEvent[], me: PlayerId | null): (keyof typeof sounds)[] {
  const result = new Set<keyof typeof sounds>();
  for (const e of events) {
    if (e.type === 'diceRolled') result.add('dice');
    else if (e.type === 'devCardBought' || e.type === 'devCardPlayed') result.add('card');
    else if (
      e.type === 'tradeCompleted' ||
      e.type === 'bankTraded' ||
      (e.type === 'tradeOffered' && e.offer.from !== me) ||
      (e.type === 'tradeCountered' && e.player !== me)
    )
      result.add('trade');
    else if (e.type === 'stolen' || e.type === 'monopolyResolved') result.add('steal');
    else if (e.type === 'gameWon') result.add('win');
  }
  if (result.has('win')) return ['win'];
  return [...result];
}
