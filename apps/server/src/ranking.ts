import { RANKING_START, type BotLevelSetting, type RankingEntry, type RankingResult } from '@catan-online/protocol';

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
    /** Naam van de speler (bij een bot de naam aan tafel). */
    name: string;
    /** Een bot van dit niveau (geen mens): telt niet mee op de ranglijst. */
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

/** Wie wie is op de ranglijst: de naam, hoofdletters maken niet uit. */
export function rankingKey(player: GameResult['players'][number]): string {
  return `naam:${player.name.toLocaleLowerCase('nl')}`;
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
 * je vergeleken met elke andere speler aan tafel: eindig je boven iemand, dan win je punten van die persoon, eronder
 * verlies je ze, en hoeveel hangt af van het verschil in score vooraf (een sterke tegenstander verslaan levert veel
 * op, een zwakke weinig). Per potje beweegt je score hooguit `RANKING_K`, ook aan een volle tafel.
 *
 * Wat erin gaat, gaat er bij de tegenstanders weer uit: wie veel speelt, stijgt alleen als hij vaker boven anderen
 * eindigt dan zijn score verwacht. Het aantal potjes telt dus niet mee, alleen hoe goed je ze speelt.
 *
 * Alleen mensen tegen mensen: bots staan niet op de lijst en wie je boven of onder een bot eindigt, telt niet. Een
 * potje met maar één mens (de rest bots) telt dus helemaal niet; zo kun je de lijst niet opkrikken door steeds van
 * makkelijke bots te winnen. Zit er naast twee of meer mensen ook een bot aan tafel, dan telt alleen hoe de mensen
 * onderling eindigden.
 */
export function buildRanking(results: readonly GameResult[]): RankingResult {
  const table = new Map<string, RankingEntry>();
  let counted = 0;
  for (const result of [...results].sort((a, b) => a.at - b.at || a.code.localeCompare(b.code))) {
    const place = places(result.players);
    const seats: { p: GameResult['players'][number]; key: string; place: number }[] = [];
    result.players.forEach((p, i) => {
      const key = rankingKey(p);
      // Dezelfde naam twee keer aan tafel kan niet (de server nummert dan door); voor de zekerheid telt de eerste.
      if (!p.bot && !seats.some((s) => s.key === key)) seats.push({ p, key, place: place[i]! });
    });
    if (seats.length < 2) continue;
    counted++;
    const rating = (key: string) => table.get(key)?.rating ?? RANKING_START;
    // Eerst alle veranderingen uitrekenen met de scores van vóór dit potje, dan pas toepassen.
    const change = seats.map((seat) => {
      const rivals = seats.filter((s) => s !== seat);
      let diff = 0;
      for (const rival of rivals) {
        const score = seat.place < rival.place ? 1 : seat.place === rival.place ? 0.5 : 0;
        const expected = 1 / (1 + 10 ** ((rating(rival.key) - rating(seat.key)) / 400));
        diff += score - expected;
      }
      return (RANKING_K * diff) / rivals.length;
    });
    seats.forEach((seat, i) => {
      const entry = table.get(seat.key) ?? { name: seat.p.name, rating: RANKING_START, games: 0, wins: 0, at: 0 };
      entry.name = seat.p.name;
      entry.rating += change[i]!;
      entry.games++;
      // Een uitgestapte speler wint nooit, ook niet als de bot op zijn plek het potje won.
      if (seat.p.won && !seat.p.quit) entry.wins++;
      entry.at = result.at;
      table.set(seat.key, entry);
    });
  }
  const players = [...table.values()]
    .map((e) => ({ ...e, rating: Math.round(e.rating) }))
    .sort((a, b) => b.rating - a.rating || b.games - a.games || a.name.localeCompare(b.name, 'nl'));
  return { players, games: counted };
}
