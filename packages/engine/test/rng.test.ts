import { createCipheriv, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { chacha20Block, nextUint32, randomInt, rollDie, seedRng, shuffle, type LegacyRng } from '../src/index.js';

/** Sleutelstroom van OpenSSL (via Node) als 32-bits woorden: de referentie. */
function opensslWords(keyHex: string, count: number): number[] {
  const iv = Buffer.alloc(16); // teller 0, nonce 0
  const stream = createCipheriv('chacha20', Buffer.from(keyHex, 'hex'), iv).update(Buffer.alloc(count * 4));
  return Array.from({ length: count }, (_, i) => stream.readUInt32LE(i * 4));
}

describe('ChaCha20', () => {
  it('klopt met de testvector uit RFC 8439 §2.3.2', () => {
    const key = [0x03020100, 0x07060504, 0x0b0a0908, 0x0f0e0d0c, 0x13121110, 0x17161514, 0x1b1a1918, 0x1f1e1d1c];
    const block = chacha20Block(key, 1, [0x09000000, 0x4a000000, 0x00000000]);
    expect(block.map((w) => w.toString(16).padStart(8, '0')).join(' ')).toBe(
      'e4e7f110 15593bd1 1fdd0f50 c47120a3 c7f4d1c7 0368c033 9aaa2204 4e6cd4c3 ' +
        '466482d2 09aa9f07 05d7c214 a2028bd9 d19c12b5 b94e16de e883d0cb 4e3c50a2',
    );
  });

  it('een seed van 32 willekeurige bytes geeft precies de ChaCha20-sleutelstroom van OpenSSL', () => {
    for (let i = 0; i < 5; i++) {
      const hex = randomBytes(32).toString('hex');
      const rng = seedRng(hex);
      const ours = Array.from({ length: 100 }, () => nextUint32(rng));
      expect(ours).toEqual(opensslWords(hex, 100));
    }
  });
});

describe('seedRng', () => {
  it('dezelfde seed geeft hetzelfde verloop, een andere seed een ander', () => {
    const draw = (seed: number | string) => {
      const rng = seedRng(seed);
      return Array.from({ length: 20 }, () => nextUint32(rng));
    };
    expect(draw('eiland')).toEqual(draw('eiland'));
    expect(draw('eiland')).not.toEqual(draw('Eiland'));
    expect(draw(1)).toEqual(draw('1'));
    expect(draw('')).not.toEqual(draw('\0'));
    expect(draw('a'.repeat(16))).not.toEqual(draw('a'.repeat(17)));
  });

  it('de toestand is gewone JSON: opslaan en verder gaan geeft dezelfde getallen', () => {
    const rng = seedRng(randomBytes(32).toString('hex'));
    for (let i = 0; i < 7; i++) nextUint32(rng);
    const copy = JSON.parse(JSON.stringify(rng));
    const a = Array.from({ length: 40 }, () => nextUint32(rng));
    const b = Array.from({ length: 40 }, () => nextUint32(copy));
    expect(a).toEqual(b);
  });

  it('elke seed krijgt een eigen sleutel (geen botsingen in 20.000 seeds)', () => {
    const keys = new Set<string>();
    for (let i = 0; i < 20_000; i++) {
      const rng = seedRng(`seed-${i}`);
      keys.add(Array.isArray(rng) ? '' : rng.k.join(','));
    }
    expect(keys.size).toBe(20_000);
  });
});

describe('randomInt en dobbelstenen', () => {
  it('blijft binnen het bereik en weigert onzin', () => {
    const rng = seedRng('bereik');
    for (const n of [1, 2, 3, 6, 7, 1000, 2 ** 31 + 1]) {
      for (let i = 0; i < 200; i++) {
        const x = randomInt(rng, n);
        expect(Number.isInteger(x) && x >= 0 && x < n).toBe(true);
      }
    }
    expect(() => randomInt(rng, 0)).toThrow(RangeError);
    expect(() => randomInt(rng, 2.5)).toThrow(RangeError);
  });

  it('elke worp is even vaak (chi-kwadraat over 600.000 worpen)', () => {
    const rng = seedRng(randomBytes(32).toString('hex'));
    const counts = new Array<number>(7).fill(0);
    const rolls = 600_000;
    for (let i = 0; i < rolls; i++) counts[rollDie(rng)]! += 1;
    const expected = rolls / 6;
    const chi = counts.slice(1).reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
    // 5 vrijheidsgraden: boven 25,7 komt bij een eerlijke dobbelsteen minder dan 1 op 10.000 keer voor.
    expect(chi).toBeLessThan(25.7);
  });

  it('twee dobbelstenen geven de bekende verdeling (7 het vaakst, 2 en 12 het zeldzaamst)', () => {
    const rng = seedRng(randomBytes(32).toString('hex'));
    const counts = new Array<number>(13).fill(0);
    const rolls = 360_000;
    for (let i = 0; i < rolls; i++) counts[rollDie(rng) + rollDie(rng)]! += 1;
    for (let total = 2; total <= 12; total++) {
      const ways = 6 - Math.abs(total - 7);
      const expected = (rolls * ways) / 36;
      // Ruim binnen 5 standaardafwijkingen.
      expect(Math.abs(counts[total]! - expected)).toBeLessThan(5 * Math.sqrt(expected));
    }
  });

  it('opeenvolgende worpen hangen niet van elkaar af', () => {
    const rng = seedRng(randomBytes(32).toString('hex'));
    const pairs = new Array<number>(36).fill(0);
    let prev = rollDie(rng);
    const rolls = 360_000;
    for (let i = 0; i < rolls; i++) {
      const next = rollDie(rng);
      pairs[(prev - 1) * 6 + next - 1]! += 1;
      prev = next;
    }
    const expected = rolls / 36;
    const chi = pairs.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
    // 35 vrijheidsgraden: boven 75 komt bij onafhankelijke worpen minder dan 1 op 10.000 keer voor.
    expect(chi).toBeLessThan(75);
  });

  it('schudden zet elke kaart op elke plek even vaak', () => {
    const rng = seedRng(randomBytes(32).toString('hex'));
    const n = 5;
    const runs = 60_000;
    const at = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    for (let r = 0; r < runs; r++) shuffle(rng, [0, 1, 2, 3, 4]).forEach((card, place) => (at[card]![place]! += 1));
    const expected = runs / n;
    for (const row of at) for (const c of row) expect(Math.abs(c - expected)).toBeLessThan(5 * Math.sqrt(expected));
  });
});

describe('oude spellen', () => {
  it('een opgeslagen sfc32-toestand loopt precies zoals vroeger verder', () => {
    // Vastgelegd met de oude generator: seedRng('oud') gaf deze toestand, deze worpen en deze getallen.
    const state: LegacyRng = [4211697502, 2285719884, 2826760407, 485303319];
    const dice = structuredClone(state);
    expect(Array.from({ length: 12 }, () => rollDie(dice))).toEqual([4, 4, 4, 5, 3, 4, 1, 5, 4, 6, 5, 1]);
    const picks = structuredClone(state);
    expect(Array.from({ length: 6 }, () => randomInt(picks, 19))).toEqual([11, 10, 11, 14, 8, 12]);
    expect(picks).toEqual([1095240383, 3259011426, 4275125235, 485303325]);
  });
});
