import type { GameEvent } from '@catan-online/engine';
import { RESOURCE_LABEL } from './labels';

/** Een moment om even groot in beeld te zetten. */
export interface Moment {
  emoji: string;
  text: string;
}

/** Grote momenten in een reeks nieuwe events (langste route, riddermacht, monopolie). */
export function momentsFor(events: GameEvent[], names: string[]): Moment[] {
  const n = (p: number) => names[p] ?? `Speler ${p + 1}`;
  const out: Moment[] = [];
  for (const e of events) {
    if (e.type === 'longestRoadChanged' && e.player !== null) {
      out.push({ emoji: '🛤️', text: `${n(e.player)} pakt de langste handelsroute!` });
    } else if (e.type === 'largestArmyChanged' && e.player !== null) {
      out.push({ emoji: '⚔️', text: `${n(e.player)} heeft de grootste riddermacht!` });
    } else if (e.type === 'monopolyResolved') {
      const total = e.taken.reduce((a, b) => a + b, 0);
      if (total > 0) out.push({ emoji: '💰', text: `${n(e.player)} pakt met Monopolie ${total} ${RESOURCE_LABEL[e.resource]}!` });
    }
  }
  return out;
}

/** "Nog 1 punt": voor spelers die (zichtbaar) net op één punt van de winst komen. */
export function closeToWinning(points: number[], target: number, announced: Set<number>, names: string[]): Moment[] {
  const out: Moment[] = [];
  points.forEach((pts, p) => {
    if (pts >= target - 1 && !announced.has(p)) {
      announced.add(p);
      out.push({ emoji: '🔥', text: `${names[p] ?? `Speler ${p + 1}`} heeft nog maar 1 punt nodig!` });
    }
  });
  return out;
}
