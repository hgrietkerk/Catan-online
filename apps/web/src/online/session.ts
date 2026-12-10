/** Kleine helpers rond `localStorage`; alles is optioneel (privévenster, geblokkeerde opslag). */
import { cleanPin, TURN_PARAM } from '@catan-online/protocol';

const SESSION_KEY = 'eiland.online.session';
const SESSIONS_KEY = 'eiland.online.sessions';
const NAME_KEY = 'eiland.name';
/** Zoveel kamers onthouden (op je gemak speel je er misschien een paar tegelijk). */
const MAX_SESSIONS = 8;

export interface StoredSession {
  code: string;
  token: string;
  /** Laatst gebruikt (ms), om de lijst te sorteren. */
  at?: number;
  /** Eigen naam van het spel, als de host er een koos (zodat "Verder spelen" die kan tonen). */
  title?: string;
  /** Naam van de host: zonder eigen naam heet het spel "Spel van <host>". */
  host?: string;
}

/** Naam en host van een spel, zoals "Verder spelen" ze toont. */
type GameInfo = Pick<StoredSession, 'title' | 'host'>;

/** Alleen de velden die er zijn (geen lege `title: undefined` in de opslag). */
const infoOf = ({ title, host }: GameInfo): GameInfo => ({ ...(title ? { title } : {}), ...(host ? { host } : {}) });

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

const valid = (s: unknown): s is StoredSession =>
  typeof s === 'object' && s !== null && typeof (s as StoredSession).code === 'string' && typeof (s as StoredSession).token === 'string';

/** Alle kamers waar je in zit, de laatst gebruikte eerst. */
export function loadSessions(): StoredSession[] {
  const list = (read<unknown[]>(SESSIONS_KEY) ?? []).filter(valid);
  // Oude opslag (één kamer) meenemen.
  const legacy = read<unknown>(SESSION_KEY);
  if (valid(legacy) && !list.some((s) => s.code === legacy.code)) list.push({ ...legacy, at: 0 });
  return list.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}

/** De laatst gebruikte kamer. */
export const loadSession = (): StoredSession | null => loadSessions()[0] ?? null;

/** Je plek in deze kamer (om te hervatten via een link of een seintje). */
export const sessionFor = (code: string): StoredSession | null => loadSessions().find((s) => s.code === code) ?? null;

export function saveSession(s: StoredSession) {
  const all = loadSessions();
  const known = all.find((x) => x.code === s.code && x.token === s.token);
  const info = infoOf({ title: s.title ?? known?.title, host: s.host ?? known?.host });
  const others = all.filter((x) => x.code !== s.code);
  write(SESSIONS_KEY, [{ code: s.code, token: s.token, at: Date.now(), ...info }, ...others].slice(0, MAX_SESSIONS));
  write(SESSION_KEY, null);
}

/** Naam en host van een spel bijwerken (een lege naam haalt hem weg), zonder de volgorde te veranderen. */
export function setSessionInfo(code: string, info: GameInfo) {
  const all = loadSessions();
  const s = all.find((x) => x.code === code);
  if (!s || (s.title === info.title && s.host === info.host)) return;
  delete s.title;
  delete s.host;
  Object.assign(s, infoOf(info));
  write(SESSIONS_KEY, all);
}

/**
 * Spellen die je met naam en pincode hebt opgehaald (zie `MY_GAMES_PATH`) bij je bewaarde kamers
 * zetten, bovenaan en in de volgorde van de server (laatst actief eerst). Andere kamers blijven staan.
 */
export function rememberSessions(found: { code: string; token: string; title?: string; host?: string }[]) {
  const others = loadSessions().filter((s) => !found.some((f) => f.code === s.code));
  // Altijd later dan wat er al stond, ook binnen dezelfde milliseconde.
  const top = Math.max(Date.now(), ...others.map((s) => (s.at ?? 0) + found.length));
  const fresh = found.map(({ code, token, title, host }, i) => ({ code, token, at: top - i, ...infoOf({ title, host }) }));
  write(SESSIONS_KEY, [...fresh, ...others].slice(0, MAX_SESSIONS));
  write(SESSION_KEY, null);
}

/** Plekken vergeten die niet meer bestaan (alleen met precies deze code en dit token). */
export function forgetSeats(seats: { code: string; token: string }[]) {
  if (seats.length === 0) return;
  write(SESSIONS_KEY, loadSessions().filter((s) => !seats.some((x) => x.code === s.code && x.token === s.token)));
  write(SESSION_KEY, null);
}

export function forgetSession(code: string | null) {
  if (!code) return;
  write(SESSIONS_KEY, loadSessions().filter((s) => s.code !== code));
  write(SESSION_KEY, null);
}

export const loadName = () => read<string>(NAME_KEY) ?? '';
export const saveName = (name: string) => write(NAME_KEY, name);

const PIN_KEY = 'eiland.pin';
/** Je pincode van de vorige keer (voor de volgende kamer al ingevuld, zodat je er één onthoudt). */
export const loadPin = () => cleanPin(read<unknown>(PIN_KEY)) ?? '';
export const savePin = (pin: string) => write(PIN_KEY, pin);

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

/**
 * Persoonlijke link om op een ander apparaat (bijv. je telefoon) verder te spelen op jouw plek.
 * Het token staat achter `#`, zodat het niet naar de server of in voorbeelden van links gaat.
 * Wie deze link heeft, kan voor jou spelen: niet delen met anderen.
 */
export function seatLink(code: string, token: string): string {
  return `${inviteLink(code)}#plek=${encodeURIComponent(token)}`;
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** Plek uit een persoonlijke link (`?kamer=ABCDE#plek=TOKEN`), of `null`. */
export function seatFromUrl(): { code: string; token: string } | null {
  const code = roomFromUrl();
  const token = new URLSearchParams(location.hash.slice(1)).get('plek');
  return code && token && TOKEN_PATTERN.test(token) ? { code, token } : null;
}

/** De sleutel meteen uit de adresbalk (en de geschiedenis van dit tabblad) halen. */
export function clearSeatFromUrl() {
  const url = new URL(location.href);
  url.hash = '';
  history.replaceState(null, '', url);
}

export function inviteLink(code: string): string {
  const url = new URL(location.origin + location.pathname);
  url.searchParams.set('kamer', code);
  return url.toString();
}

/**
 * Link voor een seintje aan wie aan zet is (`?kamer=ABCDE&beurt=2`). Opent als de gewone kamerlink,
 * maar WhatsApp toont dan "Hermen, je bent aan zet in Eiland" in plaats van de uitnodiging.
 */
export function turnLink(code: string, player: number): string {
  const url = new URL(inviteLink(code));
  url.searchParams.set(TURN_PARAM, String(player));
  return url.toString();
}

/** De plek uit een seintje (`&beurt=2`), of `null`: wie het seintje kreeg, staat op het welkomstscherm al klaar. */
export function turnFromUrl(): number | null {
  const seat = new URLSearchParams(location.search).get(TURN_PARAM);
  return seat && /^[0-9]$/.test(seat) ? Number(seat) : null;
}

/** `&beurt=…` is alleen voor het linkvoorbeeld: na het openen uit de adresbalk halen, zodat hij niet verder gedeeld wordt. */
export function clearTurnFromUrl() {
  const url = new URL(location.href);
  if (!url.searchParams.has(TURN_PARAM)) return;
  url.searchParams.delete(TURN_PARAM);
  history.replaceState(null, '', url);
}
