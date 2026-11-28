/**
 * Deterministische, serialiseerbare pseudo-random generator (sfc32).
 *
 * De toestand zit in `GameState.rng`, zodat `applyAction` puur blijft:
 * dezelfde status + dezelfde actie geeft altijd hetzelfde resultaat.
 * De server kiest de seed met een cryptografisch veilige bron
 * (bijv. `crypto.randomBytes`) en houdt hem geheim tot het spel voorbij is.
 */
export type RngState = [number, number, number, number];

/** Zet een getal of tekst om naar een begintoestand. */
export function seedRng(seed: number | string): RngState {
  let h = 0x811c9dc5; // FNV-1a over de seed-tekst
  const text = String(seed);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // splitmix32 om de 4 statuswoorden te vullen
  const next = () => {
    h = (h + 0x9e3779b9) >>> 0;
    let z = h;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
  const state: RngState = [next(), next(), next(), next()];
  // Even opwarmen zodat zwakke seeds geen zichtbaar patroon geven.
  for (let i = 0; i < 12; i++) nextUint32(state);
  return state;
}

/** Volgend 32-bits getal; past `state` ter plekke aan. */
export function nextUint32(state: RngState): number {
  let [a, b, c, d] = state;
  const t = (((a + b) >>> 0) + d) >>> 0;
  d = (d + 1) >>> 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) >>> 0;
  c = ((c << 21) | (c >>> 11)) >>> 0;
  c = (c + t) >>> 0;
  state[0] = a >>> 0;
  state[1] = b;
  state[2] = c;
  state[3] = d;
  return t;
}

/** Geheel getal in [0, n). */
export function randomInt(state: RngState, n: number): number {
  if (!Number.isInteger(n) || n <= 0) throw new RangeError(`randomInt: ongeldige n ${n}`);
  return Math.floor((nextUint32(state) / 0x1_0000_0000) * n);
}

/** Fisher-Yates; schudt `items` ter plekke en geeft het terug. */
export function shuffle<T>(state: RngState, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(state, i + 1);
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

export function rollDie(state: RngState): number {
  return randomInt(state, 6) + 1;
}
