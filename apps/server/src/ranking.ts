import { BOT_LEVEL_LABEL, RANKING_START, type BotLevelSetting, type RankingEntry, type RankingResult } from '@catan-online/protocol';

/**
 * De uitslag van één afgelopen potje, zoals hij bewaard wordt voor de ranglijst. Een kamer heeft hooguit één
 * spel, dus de kamercode is de sleutel.
 */
export interface GameResult {
  code: string;
  /** Wanneer het spel afliep (ms sinds 1970). */
  at: number;
  /** Elke plek aan tafel. */
  players: {
    /** Naam van de speler; bij een bot de naam aan tafel (die telt niet mee, het niveau wel). */
    name: string;
    /** Een bot van dit niveau (geen mens). */
    bot?: BotLevelSetting;
    /** Overwinningspunten aan het eind (inclusief verborgen punten). */
    points: number;
    won: boolean;
    /** De speler stapte tussentijds uit (een bot speelde verder): telt als laatste. */
    quit?: boolean;
  }[];
}

/** Hoeveel een score per potje hooguit kan bewegen (Elo-factor). */
export const RANKING_K = 32;

/** Wie met wie vergeleken wordt: bots per niveau, mensen op naam (hoofdletters maken niet uit). */
export function rankingKey(player: GameResult['players'][number]): string {
  return player.bot ? `bot:${player.bot}` : `naam:${player.name.toLocaleLowerCase('nl')}`;
}

/**
 * Plek aan tafel (1 = beste): de winnaar bovenaan, dan op punten (gelijke punten = gelijke plek), uitgestapte
 * spelers onderaan.
 */
export function places(players: GameResult['players']): number[] {
  const order = (p: GameResult['players'][number]) => (p.quit ? -2 : p.won ? Infinity : p.points);
  return players.map((p) => 1 + players.filter((q) => order(q) > order(p)).length);
}

/**
 * De ranglijst uit alle uitslagen (Elo voor meer spelers). Iedereen begint op `RANKING_START`. Na elk potje wordt
 * je vergeleken met elke tegenstander aan tafel: eindig je boven iemand, dan win je punten van die persoon, eronder
 * verlies je ze, en hoeveel hangt af van het verschil in score vooraf (een sterke tegenstander verslaan levert veel
 * op, een zwakke weinig). Per potje beweegt je score hooguit `RANKING_K`, ook aan een volle tafel.
 *
 * Wat erin gaat, gaat er bij de tegenstanders weer uit: wie veel speelt, stijgt alleen als hij vaker boven anderen
 * eindigt dan zijn score verwacht. Het aantal potjes telt dus niet mee, alleen hoe goed je ze speelt.
 *
 * Bots tellen mee als tegenstander, met een eigen score per niveau: zo levert winnen van makkelijke bots weinig op.
 */
export function buildRanking(results: readonly GameResult[]): RankingResult {
  const table = new Map<string, RankingEntry>();
  let counted = 0;
  for (const result of [...results].sort((a, b) => a.at - b.at || a.code.localeCompare(b.code))) {
    const place = places(result.players);
    const seats = result.players.map((p, i) => ({ p, key: rankingKey(p), place: place[i]! }));
    const keys = new Set(seats.map((s) => s.key));
    if (keys.size < 2) continue;
    counted++;
    const rating = (key: string) => table.get(key)?.rating ?? RANKING_START;
    // Per plek: verschil tussen uitslag en verwachting tegen elke andere plek (niet tegen jezelf, zoals twee
    // bots van hetzelfde niveau), daarna per speler het gemiddelde van zijn plekken.
    const change = new Map<string, { sum: number; seats: number }>();
    for (const seat of seats) {
      const rivals = seats.filter((s) => s.key !== seat.key);
      let diff = 0;
      for (const rival of rivals) {
        const score = seat.place < rival.place ? 1 : seat.place === rival.place ? 0.5 : 0;
        const expected = 1 / (1 + 10 ** ((rating(rival.key) - rating(seat.key)) / 400));
        diff += score - expected;
      }
      const c = change.get(seat.key) ?? { sum: 0, seats: 0 };
      c.sum += (RANKING_K * diff) / rivals.length;
      c.seats++;
      change.set(seat.key, c);
    }
    for (const [key, c] of change) {
      const mine = seats.filter((s) => s.key === key);
      const human = mine[0]!.p;
      const entry = table.get(key) ?? {
        name: '',
        ...(human.bot ? { bot: human.bot } : {}),
        rating: RANKING_START,
        games: 0,
        wins: 0,
        at: 0,
      };
      entry.name = human.bot ? BOT_LEVEL_LABEL[human.bot] : human.name;
      entry.rating += c.sum / c.seats;
      entry.games++;
      // Een uitgestapte speler wint nooit, ook niet als de bot op zijn plek het potje won.
      if (mine.some((s) => s.p.won && !s.p.quit)) entry.wins++;
      entry.at = result.at;
      table.set(key, entry);
    }
  }
  const players = [...table.values()]
    .map((e) => ({ ...e, rating: Math.round(e.rating) }))
    .sort((a, b) => b.rating - a.rating || b.games - a.games || a.name.localeCompare(b.name, 'nl'));
  return { players, games: counted };
}
