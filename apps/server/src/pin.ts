import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Pincodes worden niet leesbaar bewaard: alleen een hash met een eigen zout per speler.
 * (Bij 4 cijfers houdt een hash een vastberaden aanvaller niet lang tegen; de echte
 * bescherming is de wachttijd na te veel foute pogingen. Maar zo staat er nergens een
 * pincode die iemand misschien ook ergens anders gebruikt.)
 */
const COST = { N: 4096, r: 8, p: 1 };
const PREFIX = 's1';

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 32, COST);
  return `${PREFIX}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPin(pin: string, stored: string | undefined | null): boolean {
  if (!stored) return false;
  const [prefix, salt, hash] = stored.split('$');
  if (prefix !== PREFIX || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = scryptSync(pin, Buffer.from(salt, 'base64url'), expected.length, COST);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Een willekeurige pincode van 4 cijfers (voor de host die er een voor een ander maakt). */
export function randomPin(): string {
  return String(randomInt(10_000)).padStart(4, '0');
}
