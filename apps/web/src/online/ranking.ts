import { RANKING_PATH, type LiveGamesProblem, type RankingResult } from '@catan-online/protocol';
import { useEffect, useState } from 'react';
import { loadLiveKey } from './liveGames';

/** Zo vaak de ranglijst opnieuw ophalen terwijl het startscherm open is (ms); hij verandert alleen na een potje. */
export const RANKING_REFRESH_MS = 120_000;

/** Of het blok open staat (alleen voor dit apparaat). */
const OPEN_KEY = 'eiland.rankingOpen';

export function loadRankingOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveRankingOpen(open: boolean) {
  try {
    if (open) localStorage.setItem(OPEN_KEY, '1');
    else localStorage.removeItem(OPEN_KEY);
  } catch {
    // negeren (privévenster)
  }
}

/** De ranglijst, met het wachtwoord van *Nu bezig* als de server er een vraagt; `null` bij een andere fout. */
export async function fetchRanking(key = ''): Promise<RankingResult | { problem: LiveGamesProblem } | null> {
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (key) headers.authorization = `Bearer ${key}`;
    const res = await fetch(RANKING_PATH, { headers });
    if (res.status === 401 || res.status === 404 || res.status === 429) {
      const reason = ((await res.json().catch(() => null)) as { reason?: unknown } | null)?.reason;
      return reason === 'needed' || reason === 'wrong' || reason === 'locked' || reason === 'off' ? { problem: reason } : null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<RankingResult>;
    return Array.isArray(data?.players) && typeof data.games === 'number' ? { players: data.players, games: data.games } : null;
  } catch {
    return null;
  }
}

/**
 * De ranglijst voor het startscherm: opgehaald bij het openen, af en toe opnieuw en als je terugkomt in dit
 * tabblad. Alleen als *Nu bezig* open is (`enabled`): hetzelfde wachtwoord geldt voor allebei, en na het
 * invullen (`unlocked` verandert) komt hij meteen. `null` zolang er (nog) niets is.
 */
export function useRanking(enabled: boolean, unlocked: boolean): RankingResult | null {
  const [ranking, setRanking] = useState<RankingResult | null>(null);
  useEffect(() => {
    if (!enabled) {
      setRanking(null);
      return;
    }
    let alive = true;
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      const result = await fetchRanking(loadLiveKey());
      if (!alive || !result) return;
      // Te veel foute pogingen (van wie dan ook): de vorige lijst blijft staan.
      if ('problem' in result) {
        if (result.problem !== 'locked') setRanking(null);
        return;
      }
      setRanking(result);
    };
    void refresh();
    const timer = setInterval(() => void refresh(), RANKING_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, unlocked]);
  return ranking;
}
