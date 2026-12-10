import { createHash, timingSafeEqual } from 'node:crypto';
import { ADMIN_KEY_MIN_LENGTH } from '@catan-online/protocol';

export type AdminCheck = 'ok' | 'wrong' | 'locked';

/**
 * Toegang tot beheer: de sleutel uit `ADMIN_KEY` (minstens `ADMIN_KEY_MIN_LENGTH` tekens), meegestuurd als
 * `Authorization: Bearer <sleutel>`. Vergelijken gaat tijdveilig (via een hash, dus ook bij een andere lengte).
 * Foute pogingen tellen voor de hele server (niet per IP-adres, dat is te vervalsen): na `burst` fouten
 * nog één per `refillMs`; zolang dat op is, wordt ook de goede sleutel even geweigerd (`locked`).
 * Zonder (lange genoeg) sleutel: `null`, en beheer staat uit.
 */
export function createAdminGate(key: string | null | undefined, { burst = 20, refillMs = 30_000, now = Date.now } = {}) {
  const secret = key?.trim();
  if (!secret || secret.length < ADMIN_KEY_MIN_LENGTH) return null;
  const want = createHash('sha256').update(secret).digest();
  let tokens = burst;
  let at = now();
  return function check(authorization: string | undefined): AdminCheck {
    const t = now();
    tokens = Math.min(burst, tokens + (t - at) / refillMs);
    at = t;
    if (tokens < 1) return 'locked';
    const given = /^Bearer\s+(.+)$/i.exec(authorization ?? '')?.[1]?.trim() ?? '';
    if (given && timingSafeEqual(createHash('sha256').update(given).digest(), want)) return 'ok';
    tokens -= 1;
    return 'wrong';
  };
}
