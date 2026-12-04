import { MAX_SEAT_LOOKUP, MY_GAMES_PATH, type MyGame } from '@catan-online/protocol';
import { useEffect, useState } from 'react';
import { loadSessions, type StoredSession } from './session';

/** Zo vaak bijwerken hoe het ervoor staat in je andere kamers (ms). */
export const ROOMS_REFRESH_MS = 30_000;

/** Een andere kamer waar je in zit, met hoe het er nu voor staat. */
export interface OtherRoom {
  code: string;
  token: string;
  game: MyGame;
}

/** "Jij bent aan zet · beurt 12 · met Anna en Bram" */
export function gameSummary(game: MyGame): string {
  const stage = game.status === 'lobby' ? 'wachtkamer' : game.turn === 0 ? 'opbouwronde' : `beurt ${game.turn}`;
  const names = game.others.length > 1 ? `${game.others.slice(0, -1).join(', ')} en ${game.others.at(-1)}` : game.others[0];
  return [game.yourTurn && 'Jij bent aan zet', stage, names && `met ${names}`].filter(Boolean).join(' · ');
}

/** Hoe het ervoor staat in deze kamers (met het token als sleutel, zonder pincode); `null` bij een fout. */
export async function fetchSeatGames(seats: StoredSession[]): Promise<MyGame[] | null> {
  try {
    const res = await fetch(MY_GAMES_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ seats: seats.slice(0, MAX_SEAT_LOOKUP).map(({ code, token }) => ({ code, token })) }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { games?: unknown };
    return Array.isArray(data?.games) ? (data.games as MyGame[]) : null;
  } catch {
    return null;
  }
}

/**
 * De kamers naast deze die nog lopen, op volgorde van de code: zo verspringen de knoppen niet als je
 * wisselt. Kamers die de server niet (meer) kent of die afgelopen zijn, vallen weg.
 */
export function otherRooms(seats: StoredSession[], games: MyGame[], current: string | null): OtherRoom[] {
  const byCode = new Map(games.map((g) => [g.code, g]));
  return seats
    .flatMap((s) => {
      const game = byCode.get(s.code);
      return s.code !== current && game && game.token === s.token ? [{ code: s.code, token: s.token, game }] : [];
    })
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** Je andere kamers, bijgewerkt bij het openen, elke 30 seconden en als je terugkomt in dit tabblad. */
export function useOtherRooms(current: string | null): OtherRoom[] {
  const [rooms, setRooms] = useState<OtherRoom[]>([]);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      const seats = loadSessions().filter((s) => s.code !== current);
      if (seats.length === 0) {
        setRooms([]);
        return;
      }
      const games = await fetchSeatGames(seats);
      if (alive && games) setRooms(otherRooms(seats, games, current));
    };
    void refresh();
    const timer = setInterval(() => void refresh(), ROOMS_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [current]);
  return rooms;
}
