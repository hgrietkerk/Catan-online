/** Kleine helpers rond `localStorage`; alles is optioneel (privévenster, geblokkeerde opslag). */

const SESSION_KEY = 'eiland.online.session';
const NAME_KEY = 'eiland.name';

export interface StoredSession {
  code: string;
  token: string;
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // negeren
  }
}

export const loadSession = () => {
  const s = read<StoredSession>(SESSION_KEY);
  return s && typeof s.code === 'string' && typeof s.token === 'string' ? s : null;
};
export const saveSession = (s: StoredSession | null) => write(SESSION_KEY, s);

export const loadName = () => read<string>(NAME_KEY) ?? '';
export const saveName = (name: string) => write(NAME_KEY, name);

const SEATS_KEY = 'eiland.seatsAroundBoard';
/** De andere spelers (en hun camera) rondom het bord tonen; staat standaard aan. */
export const loadSeatsAround = () => read<boolean>(SEATS_KEY) !== false;
export const saveSeatsAround = (on: boolean) => write(SEATS_KEY, on);

/** Kamercode uit de URL (`?kamer=ABCDE`). */
export function roomFromUrl(): string | null {
  const code = new URLSearchParams(location.search).get('kamer');
  return code ? code.toUpperCase() : null;
}

export function setRoomInUrl(code: string | null) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('kamer', code);
  else url.searchParams.delete('kamer');
  history.replaceState(null, '', url);
}

export function inviteLink(code: string): string {
  const url = new URL(location.origin + location.pathname);
  url.searchParams.set('kamer', code);
  return url.toString();
}
