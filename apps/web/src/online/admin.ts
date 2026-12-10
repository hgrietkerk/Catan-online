/**
 * Beheer: wie de beheersleutel van de server heeft (`ADMIN_KEY`), ziet op het startscherm alle kamers
 * en kan ze hard stoppen. Openen met `/?beheer`; de sleutel blijft daarna op dit apparaat bewaard.
 */
import { ADMIN_ROOMS_PATH, type AdminRoom } from '@catan-online/protocol';

const ADMIN_KEY = 'eiland.adminKey';
/** In de link: `/?beheer` laat het inlogvak zien. */
export const ADMIN_PARAM = 'beheer';

export function loadAdminKey(): string {
  try {
    return localStorage.getItem(ADMIN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveAdminKey(key: string | null) {
  try {
    if (key) localStorage.setItem(ADMIN_KEY, key);
    else localStorage.removeItem(ADMIN_KEY);
  } catch {
    // negeren (privévenster): dan moet je de volgende keer opnieuw inloggen
  }
}

/** Staat `?beheer` in de link? */
export function wantsAdmin(search = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).has(ADMIN_PARAM);
}

/** `?beheer` uit de adresbalk halen (na inloggen), zonder de pagina te herladen. */
export function dropAdminParam() {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has(ADMIN_PARAM)) return;
    url.searchParams.delete(ADMIN_PARAM);
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  } catch {
    // negeren
  }
}

export type AdminProblem = 'wrong' | 'locked' | 'off' | 'offline';

export const ADMIN_PROBLEMS: Record<AdminProblem, string> = {
  wrong: 'Die beheersleutel klopt niet.',
  locked: 'Te veel foute pogingen. Probeer het over een minuut opnieuw.',
  off: 'Beheer staat uit op de server. Zet ADMIN_KEY (minstens 16 tekens) bij de variabelen van de server in Railway.',
  offline: 'De server is niet bereikbaar. Probeer het zo opnieuw.',
};

const problemOf = (status: number): AdminProblem =>
  status === 401 ? 'wrong' : status === 429 ? 'locked' : status === 404 ? 'off' : 'offline';

const auth = (key: string) => ({
  authorization: `Bearer ${key}`,
  accept: 'application/json',
});

/** Alle kamers, of wat er mis is. */
export async function fetchAdminRooms(key: string): Promise<{ rooms: AdminRoom[] } | { problem: AdminProblem }> {
  try {
    const res = await fetch(ADMIN_ROOMS_PATH, { headers: auth(key) });
    if (!res.ok) return { problem: problemOf(res.status) };
    const data = (await res.json()) as { rooms?: unknown };
    return Array.isArray(data?.rooms) ? { rooms: data.rooms as AdminRoom[] } : { problem: 'offline' };
  } catch {
    return { problem: 'offline' };
  }
}

/** Een kamer hard stoppen. `gone`: hij bestond al niet meer (ook goed). */
export async function stopAdminRoom(key: string, code: string): Promise<'stopped' | 'gone' | AdminProblem> {
  try {
    const res = await fetch(`${ADMIN_ROOMS_PATH}/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      headers: auth(key),
    });
    if (res.ok) return 'stopped';
    // 404 met een geldige sleutel: de kamer is al weg (beheer staat aan, anders had de lijst niet geladen).
    if (res.status === 404) {
      const data = (await res.json().catch(() => null)) as {
        reason?: string;
      } | null;
      return data?.reason === 'off' ? 'off' : 'gone';
    }
    return problemOf(res.status);
  } catch {
    return 'offline';
  }
}

/** "net", "5 min geleden", "3 uur geleden", "2 dagen geleden". */
export function ago(at: number, now = Date.now()): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return 'net';
  if (minutes < 60) return `${minutes} min geleden`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} uur geleden`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'dag' : 'dagen'} geleden`;
}

/** Eén regel over de kamer: waar het spel staat, wanneer er iets gebeurde en wat opvalt. */
export function adminSummary(room: AdminRoom, now = Date.now()): string {
  const stage =
    room.status === 'lobby'
      ? 'Wachtkamer'
      : room.status === 'finished'
        ? 'Afgelopen'
        : room.turn === 0
          ? 'Opbouwronde'
          : `Beurt ${room.turn ?? '?'}`;
  const humans = room.players.filter((p) => !p.bot);
  const online = humans.filter((p) => p.online).length;
  return [
    stage,
    room.async ? 'op je gemak' : 'samen online',
    `actief ${ago(room.at, now)}`,
    online === 0 ? 'niemand online' : `${online} online`,
    humans.length > 0 && humans.every((p) => !p.pin) ? 'zonder pincodes' : null,
    room.watchers > 0 ? `${room.watchers} ${room.watchers === 1 ? 'kijker' : 'kijkers'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
