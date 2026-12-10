import { LIVE_GAMES_PATH, type LiveGame } from '@catan-online/protocol';
import { useEffect, useState } from 'react';

/** Zo vaak het overzicht met lopende spellen bijwerken (ms). */
export const LIVE_REFRESH_MS = 30_000;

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
