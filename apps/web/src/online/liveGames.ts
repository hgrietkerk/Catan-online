import { LIVE_GAMES_PATH, type LiveGame, type LiveGamesProblem } from '@catan-online/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Zo vaak het overzicht met lopende spellen bijwerken (ms). */
export const LIVE_REFRESH_MS = 30_000;

/** Het wachtwoord van Nu bezig (als de server er een heeft), bewaard op dit apparaat. */
const LIVE_KEY = 'eiland.liveKey';

export function loadLiveKey(): string {
  try {
    return localStorage.getItem(LIVE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveLiveKey(key: string | null) {
  try {
    if (key) localStorage.setItem(LIVE_KEY, key);
    else localStorage.removeItem(LIVE_KEY);
  } catch {
    // negeren (privévenster): dan moet je het de volgende keer opnieuw invullen
  }
}

/** Wat er mis is bij het openen met een wachtwoord (`offline`: server niet bereikbaar). */
export type LiveProblem = Exclude<LiveGamesProblem, 'needed' | 'off'> | 'offline';

export const LIVE_PROBLEMS: Record<LiveProblem, string> = {
  wrong: 'Dat wachtwoord klopt niet.',
  locked: 'Te veel foute pogingen. Probeer het over een minuut opnieuw.',
  offline: 'De server is niet bereikbaar. Probeer het zo opnieuw.',
};

const DAY = 24 * 60 * 60 * 1000;

/** Middernacht (lokale tijd) van de dag waarin `at` valt. */
const dayStart = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/**
 * Wanneer er voor het laatst iets gebeurde, met datum en tijd: "vandaag 14:32", "gisteren 09:05",
 * "8 dec 14:32", en met het jaartal erbij als het een ander jaar was ("8 dec 2025 14:32").
 */
export function activityTime(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((dayStart(now) - dayStart(at)) / DAY);
  if (days <= 0) return `vandaag ${time}`;
  if (days === 1) return `gisteren ${time}`;
  const year = d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' as const };
  return `${d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', ...year }).replace('.', '')} ${time}`;
}

/** Voluit, voor bij het aanwijzen: "woensdag 10 december 2026 om 14:32". */
export const activityTitle = (at: number): string =>
  new Date(at).toLocaleString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** "Beurt 12 · Hermen is aan zet · op je gemak · 2 kijkers" (getal en woord blijven bij elkaar op één regel). */
export function liveSummary(game: LiveGame): string {
  const stage = game.turn === 0 ? 'Opbouwronde' : `Beurt\u00a0${game.turn}`;
  const current = game.players[game.current];
  const watchers = game.watchers > 0 ? `${game.watchers}\u00a0${game.watchers === 1 ? 'kijker' : 'kijkers'}` : null;
  return [stage, current && `${current.name} is aan zet`, game.async ? 'op je gemak' : 'samen online', watchers]
    .filter(Boolean)
    .join(' · ');
}

/**
 * De spellen die nu bezig zijn, met het wachtwoord als de server er een vraagt. `problem` als de server nee zegt
 * (wachtwoord nodig of fout, te veel pogingen, uit); `null` bij een andere fout (dan blijft het vorige overzicht staan).
 */
export async function fetchLiveGames(key = ''): Promise<{ games: LiveGame[] } | { problem: LiveGamesProblem } | null> {
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (key) headers.authorization = `Bearer ${key}`;
    const res = await fetch(LIVE_GAMES_PATH, { headers });
    if (res.status === 401 || res.status === 404 || res.status === 429) {
      const data = (await res.json().catch(() => null)) as { reason?: unknown } | null;
      const reason = data?.reason;
      return reason === 'needed' || reason === 'wrong' || reason === 'locked' || reason === 'off' ? { problem: reason } : null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as { games?: unknown };
    return Array.isArray(data?.games) ? { games: data.games as LiveGame[] } : null;
  } catch {
    return null;
  }
}

/**
 * Hoe Nu bezig ervoor staat: `open` (de lijst, eventueel met het wachtwoord van dit apparaat), `locked` (de server
 * vraagt een wachtwoord; het blok is ingeklapt) of `off` (niets te zien).
 */
export type LiveAccess = 'open' | 'locked' | 'off';

export interface LiveGamesState {
  games: LiveGame[];
  access: LiveAccess;
  /** Geopend met een wachtwoord (dan kun je het blok weer op slot doen). */
  unlocked: boolean;
  /** Probeer een wachtwoord; bij succes blijft het op dit apparaat bewaard. Geeft wat er mis is, of `null`. */
  unlock: (key: string) => Promise<LiveProblem | null>;
  /** Weer op slot: het wachtwoord gaat van dit apparaat. */
  lock: () => void;
}

/**
 * Lopende spellen, bijgewerkt bij het openen, elke 30 seconden en als je terugkomt in dit tabblad. Vraagt de server
 * een wachtwoord (`LIVE_GAMES_KEY`), dan gaat het bewaarde mee; klopt dat niet meer (veranderd in Railway), dan
 * wordt het vergeten en gaat het blok weer op slot.
 */
export function useLiveGames(): LiveGamesState {
  const [games, setGames] = useState<LiveGame[]>([]);
  const [access, setAccess] = useState<LiveAccess>('open');
  const [key, setKey] = useState(loadLiveKey);
  const keyRef = useRef(key);
  keyRef.current = key;

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchLiveGames>>) => {
    if (!result) return;
    if ('games' in result) {
      setGames(result.games);
      setAccess('open');
      return;
    }
    // Te veel foute pogingen (van wie dan ook): het vorige overzicht blijft staan.
    if (result.problem === 'locked') return;
    setGames([]);
    setAccess(result.problem === 'off' ? 'off' : 'locked');
    if (result.problem === 'wrong') {
      saveLiveKey(null);
      setKey('');
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      const result = await fetchLiveGames(keyRef.current);
      if (alive) apply(result);
    };
    void refresh();
    const timer = setInterval(() => void refresh(), LIVE_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [apply]);

  const unlock = useCallback(
    async (draft: string): Promise<LiveProblem | null> => {
      const result = await fetchLiveGames(draft);
      if (!result) return 'offline';
      if ('games' in result) {
        saveLiveKey(draft);
        setKey(draft);
        apply(result);
        return null;
      }
      if (result.problem === 'off') apply(result);
      return result.problem === 'locked' ? 'locked' : 'wrong';
    },
    [apply],
  );

  const lock = useCallback(() => {
    saveLiveKey(null);
    setKey('');
    setGames([]);
    setAccess('locked');
  }, []);

  return { games, access, unlocked: key !== '' && access === 'open', unlock, lock };
}
