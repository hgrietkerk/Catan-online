/**
 * Serialiseerbare, cryptografisch veilige random generator (ChaCha20, RFC 8439).
 *
 * De toestand zit in `GameState.rng`, zodat `applyAction` puur blijft:
 * dezelfde status + dezelfde actie geeft altijd hetzelfde resultaat (nodig voor
 * de terugblik, die het spel naspeelt). Onvoorspelbaar is hij toch: de server
 * kiest een geheime sleutel van 256 bits (`crypto.randomBytes(32)`) en stuurt
 * de toestand nooit naar spelers. Zonder die sleutel is uit bord, worpen en
 * gestolen kaarten niets af te leiden over wat er nog komt; ChaCha20 is
 * dezelfde stroomcijfer die browsers en TLS voor versleuteling gebruiken.
 *
 * Spellen die nog met de oude generator (sfc32, 4 getallen) begonnen, spelen
 * daarmee verder: hun toestand is een array en wordt zo herkend.
 */
export interface ChaChaRng {
  /** Sleutel: 8 woorden van 32 bits. */
  k: number[];
  /** Nummer van het volgende blok. */
  c: number;
  /** Nog ongebruikte woorden uit het huidige blok. */
  w: number[];
}

/** Oude generator (sfc32): alleen nog voor spellen die daarmee begonnen. */
export type LegacyRng = [number, number, number, number];

export type RngState = ChaChaRng | LegacyRng;

const SIGMA = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]; // "expand 32-byte k"
const ZERO_NONCE = [0, 0, 0];
const HEX_KEY = /^[0-9a-f]{64}$/i;

/**
 * Eén ChaCha20-blok (RFC 8439 §2.3): 16 woorden sleutelstroom voor `key`
 * (8 woorden), blokteller `counter` en `nonce` (3 woorden).
 */
export function chacha20Block(key: readonly number[], counter: number, nonce: readonly number[] = ZERO_NONCE): number[] {
  const input = new Uint32Array(16);
  input.set(SIGMA, 0);
  for (let i = 0; i < 8; i++) input[4 + i] = key[i]! >>> 0;
  input[12] = counter >>> 0;
  for (let i = 0; i < 3; i++) input[13 + i] = nonce[i]! >>> 0;
  const x = input.slice();
  for (let round = 0; round < 10; round++) {
    quarter(x, 0, 4, 8, 12);
    quarter(x, 1, 5, 9, 13);
    quarter(x, 2, 6, 10, 14);
    quarter(x, 3, 7, 11, 15);
    quarter(x, 0, 5, 10, 15);
    quarter(x, 1, 6, 11, 12);
    quarter(x, 2, 7, 8, 13);
    quarter(x, 3, 4, 9, 14);
  }
  return Array.from(x, (v, i) => (v + input[i]!) >>> 0);
}

function quarter(x: Uint32Array, a: number, b: number, c: number, d: number) {
  x[a] = x[a]! + x[b]!;
  x[d] = rotl(x[d]! ^ x[a]!, 16);
  x[c] = x[c]! + x[d]!;
  x[b] = rotl(x[b]! ^ x[c]!, 12);
  x[a] = x[a]! + x[b]!;
  x[d] = rotl(x[d]! ^ x[a]!, 8);
  x[c] = x[c]! + x[d]!;
  x[b] = rotl(x[b]! ^ x[c]!, 7);
}

function rotl(v: number, n: number): number {
  return (v << n) | (v >>> (32 - n));
}

/**
 * Begintoestand bij een seed. Een seed van 64 hextekens (32 willekeurige bytes,
 * zoals de server en het spel op één apparaat die kiezen) is direct de sleutel.
 * Elke andere seed (een getal, of een zelfgekozen tekst bij "Seed") wordt met
 * ChaCha20 tot een sleutel gemengd: dezelfde seed geeft hetzelfde spel.
 */
export function seedRng(seed: number | string): RngState {
  const text = String(seed);
  return { k: HEX_KEY.test(text) ? hexKey(text) : deriveKey(text), c: 0, w: [] };
}

/** 64 hextekens → 8 woorden, little-endian zoals RFC 8439 de sleutelbytes leest. */
function hexKey(hex: string): number[] {
  const key: number[] = [];
  for (let i = 0; i < 8; i++) {
    let word = 0;
    for (let b = 3; b >= 0; b--) word = (word << 8) | parseInt(hex.slice(i * 8 + b * 2, i * 8 + b * 2 + 2), 16);
    key.push(word >>> 0);
  }
  return key;
}

/** Meng een tekst in stukken van 8 woorden tot een sleutel; de lengte telt mee. */
function deriveKey(text: string): number[] {
  const words: number[] = [];
  for (let i = 0; i < text.length; i += 2) words.push((text.charCodeAt(i) | ((text.charCodeAt(i + 1) || 0) << 16)) >>> 0);
  if (words.length === 0) words.push(0);
  let key = new Array<number>(8).fill(0);
  const blocks = Math.ceil(words.length / 8);
  for (let b = 0; b < blocks; b++) {
    const mixed = key.map((v, i) => (v ^ (words[b * 8 + i] ?? 0)) >>> 0);
    key = chacha20Block(mixed, b, [text.length, b === blocks - 1 ? 1 : 0, 0x45494c44]).slice(0, 8);
  }
  return key;
}

/** Volgend 32-bits getal; past `state` ter plekke aan. */
export function nextUint32(state: RngState): number {
  if (Array.isArray(state)) return nextSfc32(state);
  if (state.w.length === 0) {
    state.w = chacha20Block(state.k, state.c);
    state.c += 1;
  }
  return state.w.shift()!;
}

function nextSfc32(state: LegacyRng): number {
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

const RANGE = 0x1_0000_0000;

/** Geheel getal in [0, n), voor elke uitkomst precies even waarschijnlijk. */
export function randomInt(state: RngState, n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > RANGE) throw new RangeError(`randomInt: ongeldige n ${n}`);
  // Oude spellen houden hun oude rekensom, zodat ze precies zo verder lopen.
  if (Array.isArray(state)) return Math.floor((nextSfc32(state) / RANGE) * n);
  // Afwijzen wat boven het laatste volle veelvoud van n valt: geen voorkeur voor lage uitkomsten.
  const limit = RANGE - (RANGE % n);
  let x = nextUint32(state);
  while (x >= limit) x = nextUint32(state);
  return x % n;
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
