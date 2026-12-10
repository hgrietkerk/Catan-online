import { createHash, timingSafeEqual } from 'node:crypto';
import { ADMIN_KEY_MIN_LENGTH } from '@catan-online/protocol';

/** `missing`: er ging geen sleutel mee (telt niet als foute poging). */
export type KeyCheck = 'ok' | 'missing' | 'wrong' | 'locked';

/**
 * Toegang met een geheime sleutel: voor beheer (`ADMIN_KEY`) en voor *Nu bezig* (`LIVE_GAMES_KEY`), elk met een
 * eigen poort. Minstens `ADMIN_KEY_MIN_LENGTH` tekens, meegestuurd als `Authorization: Bearer <sleutel>`.
 * Vergelijken gaat tijdveilig (via een hash, dus ook bij een andere lengte). Foute pogingen tellen voor de hele
 * server (niet per IP-adres, dat is te vervalsen): na `burst` fouten nog één per `refillMs`; zolang dat op is,
 * wordt ook de goede sleutel even geweigerd (`locked`). Zonder sleutel in het verzoek: `missing`, en dat telt
 * niet als fout (het startscherm vraagt *Nu bezig* op zonder wachtwoord). Zonder (lange genoeg) sleutel op de
 * server: `null`.
 */
export function createKeyGate(key: string | null | undefined, { burst = 20, refillMs = 30_000, now = Date.now } = {}) {
  const secret = key?.trim();
  if (!secret || secret.length < ADMIN_KEY_MIN_LENGTH) return null;
  const want = createHash('sha256').update(secret).digest();
  let tokens = burst;
  let at = now();
  return function check(authorization: string | undefined): KeyCheck {
    if (!authorization?.trim()) return 'missing';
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
