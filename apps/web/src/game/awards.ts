import type { PlayerId } from '@catan-online/engine';
import type { GameStats, PlayerStats } from './stats';

export interface Award {
  emoji: string;
  title: string;
  /** Winnaar(s) van deze prijs; bij gelijkspel meerdere. */
  players: PlayerId[];
  detail: string;
}

const meervoud = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

/**
 * Prijzen voor na het spel, uit de statistieken. Een prijs waar niemand iets
 * voor deed (bijv. niemand werd beroofd) valt weg.
 */
export function computeAwards(stats: GameStats): Award[] {
  const ids = stats.players.map((_, p) => p);
  const best = (value: (p: PlayerId) => number, lowest = false) => {
    const values = ids.map(value);
    const target = lowest ? Math.min(...values) : Math.max(...values);
    return { value: target, players: ids.filter((p) => values[p] === target) };
  };
  const per = (fn: (s: PlayerStats) => number) => (p: PlayerId) => fn(stats.players[p]!);
  const awards: Award[] = [];
  const add = (emoji: string, title: string, pick: { value: number; players: PlayerId[] }, detail: (v: number) => string) => {
    // Alleen als het iets zegt: niet als iedereen gelijk staat.
    if (pick.players.length < ids.length) awards.push({ emoji, title, players: pick.players, detail: detail(pick.value) });
  };

  add('🌾', 'Rijkste oogst', best((p) => stats.totals[p]!), (v) => `${meervoud(v, 'grondstof', 'grondstoffen')} opgebracht`);
  add('🌧️', 'Pechvogel', best((p) => stats.totals[p]!, true), (v) => `maar ${meervoud(v, 'grondstof', 'grondstoffen')} opgebracht`);
  const robbed = best(per((s) => s.lostToRobber + s.lostToMonopoly));
  if (robbed.value > 0) add('🎯', 'Rovermagneet', robbed, (v) => `${meervoud(v, 'kaart', 'kaarten')} kwijtgeraakt`);
  const thief = best(per((s) => s.stole));
  if (thief.value > 0) add('🦝', 'Zakkenroller', thief, (v) => `${meervoud(v, 'kaart', 'kaarten')} gestolen`);
  const trader = best(per((s) => s.playerTrades + s.bankTrades));
  if (trader.value > 0) add('🤝', 'Handelaar van de avond', trader, (v) => `${meervoud(v, 'keer', 'keer')} geruild`);
  const sevens = best(per((s) => s.sevens));
  if (sevens.value > 0) add('🎲', 'Zevenkoning', sevens, (v) => `${meervoud(v, 'keer', 'keer')} een 7 gegooid`);
  return awards;
}
