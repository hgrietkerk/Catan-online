import { LIVE_GAMES_PATH, type LiveGame } from '@catan-online/protocol';
import { useEffect, useState } from 'react';

/** Zo vaak het overzicht met lopende spellen bijwerken (ms). */
export const LIVE_REFRESH_MS = 30_000;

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

/** De spellen die nu bezig zijn; `null` bij een fout (dan blijft het vorige overzicht staan). */
export async function fetchLiveGames(): Promise<LiveGame[] | null> {
  try {
    const res = await fetch(LIVE_GAMES_PATH, { headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    const data = (await res.json()) as { games?: unknown };
    return Array.isArray(data?.games) ? (data.games as LiveGame[]) : null;
  } catch {
    return null;
  }
}

/** Lopende spellen, bijgewerkt bij het openen, elke 30 seconden en als je terugkomt in dit tabblad. */
export function useLiveGames(): LiveGame[] {
  const [games, setGames] = useState<LiveGame[]>([]);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      const fresh = await fetchLiveGames();
      if (alive && fresh) setGames(fresh);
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
  }, []);
  return games;
}
