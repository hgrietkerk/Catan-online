import type { GameEvent, PlayerView } from '@catan-online/engine';
import { useEffect, useRef, useState } from 'react';
import { closeToWinning, momentsFor, type Moment } from './moments';
import { play } from './sound';

const SHOW_MS = 3200;

/**
 * Houdt bij welk groot moment er nu in beeld staat (langste route, riddermacht,
 * monopolie, "nog 1 punt"). Bij het laden of hervatten van een spel komt er
 * niets in beeld: alleen nieuwe gebeurtenissen tellen.
 */
export function useMoments(events: GameEvent[], view: PlayerView, names: string[]): (Moment & { id: number }) | null {
  const [queue, setQueue] = useState<(Moment & { id: number })[]>([]);
  const seen = useRef(events.length);
  const nextId = useRef(0);
  const target = view.config.victoryPointsToWin;
  const points = view.players.map((p) => p.publicPoints);
  const announced = useRef<Set<number> | null>(null);
  announced.current ??= new Set(points.flatMap((pts, p) => (pts >= target - 1 ? [p] : [])));

  const push = (found: Moment[]) => {
    if (found.length > 0) setQueue((q) => [...q, ...found.map((m) => ({ ...m, id: ++nextId.current }))]);
  };

  useEffect(() => {
    if (events.length < seen.current) announced.current = new Set(); // nieuw spel
    const fresh = events.slice(seen.current);
    seen.current = events.length;
    if (fresh.length === 0 || fresh.length > 30 || view.phase === 'gameOver') return;
    push(momentsFor(fresh, names));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  const pointsKey = points.join(',');
  useEffect(() => {
    if (view.phase === 'gameOver') return;
    push(closeToWinning(points, target, announced.current!, names));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey, target]);

  const current = queue[0] ?? null;
  useEffect(() => {
    if (!current) return;
    play('fanfare');
    const t = setTimeout(() => setQueue((q) => q.slice(1)), SHOW_MS);
    return () => clearTimeout(t);
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return current;
}
