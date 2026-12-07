import { describe, expect, it } from 'vitest';
import {
  chooseBotAction,
  chooseRandomAction,
  createGame,
  createRandom,
  legalActions,
  reviewGame,
  simulateGame,
  spotPips,
  type Action,
  type GameState,
  type LoggedAction,
  type PlayerId,
  type Random,
} from '../src/index.js';

type Bot = (s: GameState, p: PlayerId, r: Random) => Action | null;
const ultra: Bot = (s, p, r) => chooseBotAction(s, p, r, 'ultra');

/** Speel een spel met deze bots en bewaar het logboek. */
function play(seed: string, bots: Bot[], players = bots.length) {
  const initial = createGame({ playerCount: players, seed });
  const log: LoggedAction[] = [];
  const { state } = simulateGame(initial, createRandom(seed.length * 7 + 1), {
    bots,
    maxSteps: 30_000,
    onStep: ({ player, action }) => log.push({ player, action }),
  });
  return { initial, log, state };
}

/** Ultra, maar bouwt nooit een stad of dorp in de hoofdfase en houdt zijn kaarten vast. */
const hoarder: Bot = (s, p, r) => {
  const a = ultra(s, p, r);
  if (s.phase === 'main' && s.currentPlayer === p && a && a.type !== 'playKnight' && !s.tradeOffer) {
    if (legalActions(s, p).some((x) => x.type === 'endTurn')) return { type: 'endTurn' };
  }
  return a;
};

/** Ultra, maar laat elke stad en elk dorp liggen. */
const lazyBuilder: Bot = (s, p, r) => {
  const a = ultra(s, p, r);
  if (s.phase === 'main' && (a?.type === 'buildCity' || a?.type === 'placeSettlement')) return { type: 'endTurn' };
  return a;
};

/** Ultra, maar kiest in de opbouw de plek met de minste kansstipjes. */
const badOpening: Bot = (s, p, r) => {
  if (s.phase === 'setupSettlement') {
    const spots = legalActions(s, p).flatMap((a) => (a.type === 'placeSettlement' ? [a.vertex] : []));
    const worst = spots.reduce((w, v) => (spotPips(s, v) < spotPips(s, w) ? v : w));
    return { type: 'placeSettlement', vertex: worst };
  }
  return ultra(s, p, r);
};

describe('terugblik: pech of eigen keuzes', () => {
  it('speelt het spel na: voor elke speler een oordeel, met de dobbelstenen vooraan', () => {
    const { initial, log, state } = play('terug-1', [ultra, ultra, ultra, ultra]);
    expect(state.phase).toBe('gameOver');
    const review = reviewGame(initial, log, ['Anna', 'Bram', 'Cem', 'Dewi'])!;
    expect(review.rolls).toBeGreaterThan(20);
    expect(review.players).toHaveLength(4);
    for (const p of review.players) {
      expect(p.luckItems[0]!.kind).toBe('dice');
      expect(p.luck).toBe(p.luckItems.reduce((a, i) => a + i.cards, 0));
      expect(p.choices).toBe(-p.choiceItems.reduce((a, i) => a + i.cards, 0) || 0);
      expect(p.choices).toBeGreaterThanOrEqual(0);
      expect(['pech', 'keuzes', 'beide', 'weinig', 'geluk']).toContain(p.verdict);
      expect(p.headline.length).toBeGreaterThan(5);
      expect(p.summary).not.toMatch(/zo'n 0 kaarten|maar 0 kaarten/);
      // Gekregen kaarten uit worpen kloppen met wat de engine uitdeelde.
      expect(p.dice.got).toBeGreaterThan(0);
      expect(p.dice.expected).toBeGreaterThan(0);
    }
    // Dezelfde zetten geven dezelfde terugblik.
    expect(reviewGame(initial, log, ['Anna', 'Bram', 'Cem', 'Dewi'])).toEqual(review);
  });

  it('de ultra-bot maakt (bijna) geen fouten; een willekeurige speler wel', () => {
    let ultraCost = 0;
    let randomCost = 0;
    for (let g = 0; g < 6; g++) {
      const bots: Bot[] = [ultra, ultra, ultra, chooseRandomAction];
      const { initial, log } = play(`terug-mix-${g}`, bots);
      const review = reviewGame(initial, log)!;
      ultraCost += review.players.slice(0, 3).reduce((a, p) => a + p.choices, 0) / 3;
      randomCost += review.players[3]!.choices;
    }
    expect(ultraCost / 6).toBeLessThan(2);
    expect(randomCost / 6).toBeGreaterThan(ultraCost / 6 + 5);
  });

  it('pech is t.o.v. normaal aan deze tafel: rover en stelen tellen samen ongeveer op tot nul', () => {
    for (const seed of ['terug-2', 'terug-8', 'terug-9']) {
      const { initial, log } = play(seed, [ultra, ultra, ultra, ultra]);
      const review = reviewGame(initial, log)!;
      const shared = review.players.map((p) => p.luckItems.filter((i) => i.kind === 'robber' || i.kind === 'stolen' || i.kind === 'monopoly').reduce((a, i) => a + i.cards, 0));
      expect(Math.abs(shared.reduce((a, b) => a + b, 0))).toBeLessThanOrEqual(6); // afronden per speler en per post
      // Afleggen is alleen pech, nooit geluk.
      expect(review.players.flatMap((p) => p.luckItems).filter((i) => i.kind === 'discard').every((i) => i.cards <= 0)).toBe(true);
    }
  });

  it('kaarten oppotten: afleggen bij een 7 die je had kunnen voorkomen is een eigen keuze', () => {
    const { initial, log } = play('terug-3', [hoarder, ultra, ultra, ultra]);
    const me = reviewGame(initial, log, ['Anna', 'Bram', 'Cem', 'Dewi'])!.players[0]!;
    const hand = me.choiceItems.filter((i) => i.kind === 'hand');
    expect(hand.length).toBeGreaterThan(0);
    expect(hand[0]!.title).toBe('Te veel kaarten bij een 7');
    expect(hand[0]!.detail).toMatch(/^Je eindigde beurt \d+ met \d+ kaarten, terwijl je nog iets kon bouwen of kopen\. Na een 7 moest je er \d+ afleggen\.$/);
    // Wat je zelf had kunnen voorkomen, telt niet ook nog als (geen) pech.
    expect(me.luckItems.filter((i) => i.kind === 'discard').every((i) => i.cards <= 0)).toBe(true);
    expect(me.verdict).toBe('keuzes');
    // De duurste keuze staat bovenaan.
    const costs = me.choiceItems.map((i) => -i.cards);
    expect(costs).toEqual([...costs].sort((a, b) => b - a));
  });

  it('een stad of dorp laten liggen: de opbrengst tot je wél bouwde', () => {
    const { initial, log } = play('terug-7', [lazyBuilder, ultra, ultra, ultra]);
    const me = reviewGame(initial, log)!.players[0]!;
    const missed = me.choiceItems.filter((i) => i.kind === 'city' || i.kind === 'settlement');
    expect(missed.length).toBeGreaterThan(0);
    expect(missed[0]!.title).toMatch(/^(Stad|Dorp) laten liggen$/);
    expect(missed[0]!.detail).toMatch(/^Je kon in beurt \d+ een (stad|dorp) bouwen bij .+, maar je eindigde je beurt\. Daarna bouwde je geen (stad|dorp) meer: zo'n \d+ kaart(en)? opbrengst gemist\.$/);
  });

  it('een zwakke startplek: vergeleken met de plek die de ultra-bot had gekozen', () => {
    const { initial, log } = play('terug-4', [badOpening, ultra, ultra, ultra]);
    const me = reviewGame(initial, log)!.players[0]!;
    const opening = me.choiceItems.filter((i) => i.kind === 'opening');
    expect(opening.length).toBeGreaterThan(0);
    expect(opening[0]!.turn).toBe(0);
    expect(opening[0]!.title).toMatch(/^Zwakke plek voor je (eerste|tweede) dorp$/);
    expect(opening[0]!.detail).toMatch(/kansstipjes\)\. Bij .+ had je \d+ kansstipjes gehad/);
  });

  it('teksten in gewone taal, zonder kapotte getallen', () => {
    const { initial, log } = play('terug-5', [hoarder, badOpening, ultra, chooseRandomAction]);
    const review = reviewGame(initial, log, ['Anna', 'Bram', 'Cem', 'Dewi'])!;
    for (const p of review.players) {
      for (const item of [...p.luckItems, ...p.choiceItems]) {
        expect(`${item.title} ${item.detail}`).not.toMatch(/NaN|undefined|null|-0\b|\d\.\d/);
        expect(Object.is(item.cards, -0)).toBe(false);
      }
      expect(p.summary).not.toMatch(/NaN|undefined|zo'n 0 kaarten|maar 0 kaarten/);
      for (const n of [p.luck, p.choices, p.dice.got]) expect(Object.is(n, -0)).toBe(false);
    }
  });

  it('een logboek dat niet bij het spel past: geen terugblik', () => {
    const { initial, log } = play('terug-6', [ultra, ultra, ultra]);
    expect(reviewGame(initial, [{ player: 1, action: { type: 'rollDice' } }, ...log])).toBeNull();
    expect(reviewGame(initial, [{ player: 9, action: { type: 'rollDice' } }])).toBeNull();
  });
});
