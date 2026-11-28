/**
 * Geluidjes, gemaakt met de Web Audio API (geen geluidsbestanden nodig).
 * Browsers staan geluid pas toe na een klik of toets; daarom wordt de
 * AudioContext pas bij het eerste geluid aangemaakt.
 */
import type { GameEvent, PlayerId } from '@catan-online/engine';

const KEY = 'eiland.sound';
let ctx: AudioContext | null = null;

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
  osc.connect(gain).connect(a.destination);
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
    src.connect(gain).connect(a.destination);
    src.start(t);
  }
}

export const sounds = {
  dice: () => clicks(7, 0.07),
  build: () => {
    tone(330, 0, 0.12, 'triangle');
    tone(495, 0.06, 0.16, 'triangle');
  },
  city: () => {
    tone(392, 0, 0.14, 'triangle');
    tone(523, 0.08, 0.14, 'triangle');
    tone(659, 0.16, 0.22, 'triangle');
  },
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

/** Welk geluid hoort bij een reeks nieuwe events? Hooguit één per categorie. */
export function soundsFor(events: GameEvent[], me: PlayerId | null): (keyof typeof sounds)[] {
  const result = new Set<keyof typeof sounds>();
  for (const e of events) {
    if (e.type === 'diceRolled') result.add('dice');
    else if (e.type === 'cityBuilt') result.add('city');
    else if (e.type === 'settlementPlaced' || e.type === 'roadPlaced') result.add('build');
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
  if (result.has('city')) result.delete('build');
  return [...result];
}
